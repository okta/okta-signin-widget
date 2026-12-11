/*
 * Copyright (c) 2026-present, Okta, Inc. and/or its affiliates. All rights reserved.
 * The Okta software accompanied by this notice is provided pursuant to the Apache License, Version 2.0 (the "License.")
 *
 * You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0.
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *
 * See the License for the specific language governing permissions and limitations under the License.
 */

/**
 * Auth-flow tracing for gen3: sign-in latency per authenticator in Sentry.
 *
 * Design:
 * - One trace per sign-in flow. Every IDX step of a flow shares one random
 *   `traceId`, generated when the flow starts (`/introspect`, or the first request
 *   after a `/cancel`) and never derived from the user, session or stateHandle.
 *   A cancel ("Back to sign in") ends the flow and is not timed itself.
 * - One Sentry transaction per step, sent as soon as the step's request completes:
 *   the flow's first step is the trace root (`op: auth.flow`), later steps are its
 *   children (`op: auth.step`). Abandoned flows still report the steps they reached.
 *   A request that fails without a new view (network error, non-IDX 5xx) ends the
 *   flow as a final step with `outcome: error`: the widget's error view has no way on.
 * - Polls sent from one view become one `auth.poll` span with `pollCount`, e.g. the
 *   wait for an Okta Verify push. Requests still in flight when the view changes
 *   are dropped, since they no longer belong to the view on screen.
 * - On the flow's final step, one `auth.flow.total` transaction from the first
 *   request's start to the last request's end. It includes the user's think-time.
 *   `outcome` is `success` (signed in), `error` (error terminal) or `terminal`
 *   (other end views, e.g. "check your email" or "continued in another tab").
 * - Sampling is decided once per flow, at flow start, so a sampled flow keeps all
 *   of its steps. The transactions are sent with an explicit `sampled: true`, which
 *   bypasses the wrapper's `tracesSampleRate`. At a rate of 0 nothing is set up.
 * - Only these fields are sent: the tags from {@link getTags}, data `idxStatus`,
 *   `pollCount`, `stepCount`, and the HTTP status (Sentry's `setHttpStatus`: an
 *   `http.status_code` tag, data and the span status). No request or response
 *   bodies, URLs, credentials, tokens, stateHandle, identifier or message text.
 *   Tag names stay clear of the okta-prod `auth*` scrubber (`factor`, not
 *   `authenticatorKey`).
 *
 * Request timing comes from wrapping the auth client's `httpRequestClient`, so only
 * auth-js requests are seen and the page's `window.fetch` is left alone. Like
 * `sentryFeedback.ts`, this uses the global `window.Sentry` from
 * `@okta/sentry-wrapper` (Sentry v7 `startTransaction`) and bundles no SDK.
 */

import {
  HttpRequestClient, IdxStatus, IdxTransaction, OktaAuthIdxInterface,
} from '@okta/okta-auth-js';
import { isUndefined, omitBy } from 'lodash';

import BrowserFeatures from '../../../util/BrowserFeatures';
import { IDX_STEP } from '../constants';
import { MessageType, WidgetProps } from '../types';
import { getEventContext } from './getEventContext';
import { isTerminalTransaction } from './idxUtils';
import { resolveSentry } from './sentryFeedback';

type SentryNS = typeof import('@sentry/browser');

type AuthTraceOutcome = 'success' | 'error' | 'terminal' | 'pending';

const IDX_URL_REGEX = /\/idp\/idx\//;
const INTROSPECT_URL_REGEX = /\/idp\/idx\/introspect(?:[?#]|$)/;
// "Back to sign in". Anchored so `/authenticators/poll/cancel` (leaving a push) isn't one.
const CANCEL_URL_REGEX = /\/idp\/idx\/cancel(?:[?#]|$)/;
const POLL_URL_REGEX = /\/poll(?:[?#]|$)/;

// The tracer the instrumented `httpRequestClient` reports to. A slot rather than a
// closure, so a later widget mount on the same auth client takes it over.
type InstrumentedClient = HttpRequestClient & { authFlowTracer?: AuthFlowTracer };

interface RequestTiming {
  start: number;
  end: number;
  httpStatus?: number;
  // number of requests merged into this one (polls, or multi-request steps)
  count: number;
}

interface StepMeta {
  step?: string;
  factor?: string;
  methodType?: string;
}

interface FlowState {
  traceId: string;
  rootSpanId: string;
  sampled: boolean;
  // first request's start, for auth.flow.total
  startTs: number;
  // the flow's authenticator, for auth.flow.total: the last step that had one
  factor?: string;
  stepCount: number;
}

type StepResult = { isFinal: boolean; outcome: AuthTraceOutcome; idxStatus?: string };

export interface AuthFlowTracer {
  /** Record an IDX request that just completed. */
  onRequest: (url: string, timing: { start: number; end: number; httpStatus?: number }) => void;
  /** Record a transaction as it becomes the widget's current one. */
  onTransaction: (transaction: IdxTransaction) => void;
  /** A request failed without producing a new transaction (the widget's error view). */
  onError: () => void;
  /** Stop receiving the auth client's requests (widget unmount). */
  dispose: () => void;
}

/**
 * Whether tracing can run in this browser. Never in IE11, like the feedback UI
 * (see isFeedbackAvailable). Also needs WebCrypto for the random trace ids.
 */
export const hasAuthTraceBrowserSupport = (): boolean => (
  typeof window !== 'undefined'
  && !BrowserFeatures.isIE()
  && typeof window.crypto?.getRandomValues === 'function'
);

/**
 * The wrapper's `window.Sentry`, if tracing can run on this page: the `tracing`
 * option is on, the browser is supported, the page runs Okta's Sentry wrapper
 * (`window.okta.sentry`, so an embedding page's own Sentry never receives these),
 * and the SDK has v7's `startTransaction`.
 */
export const resolveAuthTraceSentry = (
  tracing?: WidgetProps['tracing'],
): SentryNS | undefined => {
  if (!tracing?.enabled || !hasAuthTraceBrowserSupport()) {
    return undefined;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (!(window as any).okta?.sentry) {
    return undefined;
  }
  const Sentry = resolveSentry();
  return typeof Sentry?.startTransaction === 'function' ? Sentry : undefined;
};

/**
 * The one place the sample rate is validated (okta-core and loginpage-render pass
 * it through): a rate in [0, 1]; anything else is 0, i.e. tracing off.
 */
export const getAuthTraceSampleRate = (sampleRate?: unknown): number => {
  const rate = Number(sampleRate);
  return Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0;
};

const randomHex = (bytes: number): string => Array.from(
  window.crypto.getRandomValues(new Uint8Array(bytes)),
  (b) => b.toString(16).padStart(2, '0'),
).join('');

const toSeconds = (ms: number): number => ms / 1000;

const mergeTiming = (prev: RequestTiming | undefined, next: RequestTiming): RequestTiming => (
  prev
    ? {
      start: prev.start, end: next.end, httpStatus: next.httpStatus, count: prev.count + 1,
    }
    : next
);

// Signed in (`success`), or an end view with an error (`error`) or without one
// (`terminal`, e.g. "check your email"); anything else is a step mid-flow.
const getOutcome = (transaction: IdxTransaction, formName?: string): StepResult => {
  const idxStatus = transaction.status;
  if (idxStatus === IdxStatus.SUCCESS || formName === IDX_STEP.SUCCESS_REDIRECT) {
    return { isFinal: true, outcome: 'success', idxStatus };
  }
  if (!isTerminalTransaction(transaction)) {
    return { isFinal: false, outcome: 'pending', idxStatus };
  }
  const hasError = transaction.messages?.some((msg) => msg.class === MessageType.ERROR) ?? false;
  return { isFinal: true, outcome: hasError ? 'error' : 'terminal', idxStatus };
};

/** The tags sent with each transaction, part of the field list the privacy review covers. */
export const getTags = (
  meta: StepMeta,
  flow: string | undefined,
  result: StepResult,
): Record<string, string | boolean> => omitBy({
  factor: meta.factor,
  methodType: meta.methodType,
  step: meta.step,
  flow,
  outcome: result.outcome,
  isFinal: result.isFinal,
}, isUndefined) as Record<string, string | boolean>;

export const createAuthFlowTracer = (
  Sentry: SentryNS,
  options: { sampleRate: number; flow?: string; random?: () => number; now?: () => number },
): Omit<AuthFlowTracer, 'dispose'> => {
  const {
    sampleRate, flow, random = Math.random, now = Date.now,
  } = options;
  let flowState: FlowState | undefined;
  // Non-poll requests since the last recorded step (a step can take several, e.g.
  // introspect + select-enroll-profile on a signup bootstrap).
  let pending: RequestTiming | undefined;
  let pendingPoll: RequestTiming | undefined;
  // The step the user is on, i.e. the step the next request is sent from, and since when.
  let currentStep: StepMeta = {};
  let currentStepSince = 0;

  const startFlow = (startStep: StepMeta, startTs: number) => {
    flowState = {
      traceId: randomHex(16),
      rootSpanId: randomHex(8),
      sampled: random() < sampleRate,
      startTs,
      stepCount: 0,
    };
    pending = undefined;
    pendingPoll = undefined;
    currentStep = startStep;
  };

  const send = (
    state: FlowState,
    context: { name: string; op: string; asRoot?: boolean },
    timing: { start: number; end: number; httpStatus?: number },
    tags: Record<string, string | boolean>,
    data: Record<string, unknown>,
  ) => {
    const transaction = Sentry.startTransaction({
      name: context.name,
      op: context.op,
      traceId: state.traceId,
      ...(context.asRoot ? { spanId: state.rootSpanId } : { parentSpanId: state.rootSpanId }),
      sampled: true,
      startTimestamp: toSeconds(timing.start),
      tags,
      data: omitBy(data, isUndefined),
    });
    // `sampled: true` alone records a rate of 1; report the real per-flow rate so
    // Sentry's extrapolated counts are right
    transaction.setMetadata({ sampleRate });
    if (typeof timing.httpStatus === 'number') {
      transaction.setHttpStatus(timing.httpStatus);
    }
    // a zero-length window (same-millisecond mock response) still gets a duration
    transaction.finish(toSeconds(Math.max(timing.end, timing.start + 1)));
  };

  const emitStep = (timing: RequestTiming, meta: StepMeta, result: StepResult, isPoll: boolean) => {
    const state = flowState;
    if (!state) {
      return;
    }
    const asRoot = state.stepCount === 0;
    state.factor = meta.factor ?? state.factor;
    state.stepCount += 1;

    if (state.sampled) {
      let op = 'auth.step';
      if (asRoot) {
        op = 'auth.flow';
      } else if (isPoll) {
        op = 'auth.poll';
      }
      send(
        state,
        { name: meta.step ?? 'unknown', op, asRoot },
        timing,
        getTags(meta, flow, result),
        { idxStatus: result.idxStatus, pollCount: isPoll ? timing.count : undefined },
      );
      if (result.isFinal) {
        send(
          state,
          { name: 'siw.auth_flow.total', op: 'auth.flow.total' },
          { start: state.startTs, end: timing.end },
          getTags({ factor: state.factor, methodType: meta.methodType }, flow, result),
          { stepCount: state.stepCount },
        );
      }
    }
    if (result.isFinal) {
      // the next request (if any) starts the next flow
      flowState = undefined;
    }
  };

  // A poll group the user left without a new transaction (e.g. resend, or cancel
  // while waiting for a push) is sent as its own step.
  const flushPoll = () => {
    if (pendingPoll) {
      const timing = pendingPoll;
      pendingPoll = undefined;
      emitStep(timing, currentStep, { isFinal: false, outcome: 'pending' }, true);
    }
  };

  const onRequest: AuthFlowTracer['onRequest'] = (url, { start, end, httpStatus }) => {
    // Sent from an earlier view and resolved after it changed, e.g. a poll in
    // flight when the user picked another authenticator: not this view's latency.
    if (!IDX_URL_REGEX.test(url) || start < currentStepSince) {
      return;
    }
    const timing: RequestTiming = {
      start, end, httpStatus, count: 1,
    };
    if (POLL_URL_REGEX.test(url)) {
      pendingPoll = mergeTiming(pendingPoll, timing);
      return;
    }
    flushPoll();
    if (CANCEL_URL_REGEX.test(url)) {
      // the flow ends here; the next request (a re-introspect, or the restarted
      // flow's first step) starts the next one
      flowState = undefined;
      pending = undefined;
      return;
    }
    if (INTROSPECT_URL_REGEX.test(url)) {
      startFlow({ step: 'introspect' }, start);
    } else if (!flowState) {
      // e.g. a resumed flow that didn't introspect, or a step after a final one
      startFlow(currentStep, start);
    }
    pending = mergeTiming(pending, timing);
  };

  const onTransaction = (transaction: IdxTransaction) => {
    const isPoll = !pending && Boolean(pendingPoll);
    const timing = pending ?? pendingPoll;
    pending = undefined;
    pendingPoll = undefined;
    const { formName, authenticatorKey, methodType } = getEventContext(transaction);
    // No request since the last step: a client-side re-render, nothing to time.
    if (timing) {
      emitStep(timing, currentStep, getOutcome(transaction, formName), isPoll);
    }
    currentStep = { step: formName, factor: authenticatorKey, methodType };
    // From the response that produced this view, not from when the widget's effect
    // runs: a child's effect (e.g. AutoSubmit) can send the view's first request first.
    currentStepSince = timing?.end ?? now();
  };

  // The widget's error view is a dead end (only a reload or remount goes on), so
  // the failed request is the flow's final step, like an error terminal.
  const onError = () => {
    if (pending) {
      const timing = pending;
      pending = undefined;
      emitStep(timing, currentStep, { isFinal: true, outcome: 'error' }, false);
    }
  };

  // Tracing must never affect sign-in.
  const safe = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    try {
      fn(...args);
    } catch {
      // best effort
    }
  };

  return { onRequest: safe(onRequest), onTransaction: safe(onTransaction), onError: safe(onError) };
};

/**
 * Time every request the auth client sends and report it to `tracer`. auth-js
 * reads `options.httpRequestClient` per request, so wrapping it covers bootstrap,
 * form submits and polls. Failed requests (4xx/5xx reject) are timed too. The
 * client is wrapped once; a later call (another widget mount on the same client)
 * points the wrapper at its tracer. Returns a function that detaches `tracer`.
 */
export const instrumentAuthClient = (
  authClient: OktaAuthIdxInterface,
  tracer: Pick<AuthFlowTracer, 'onRequest'>,
): (() => void
  ) => {
  const { options } = authClient;
  let instrumented = options.httpRequestClient as InstrumentedClient | undefined;
  if (typeof instrumented !== 'function') {
    return () => {};
  }
  if (!('authFlowTracer' in instrumented)) {
    const original = instrumented;
    const wrapper: InstrumentedClient = (method, url, requestOptions) => {
      const start = Date.now();
      const report = (httpStatus?: number) => {
        wrapper.authFlowTracer?.onRequest(url, { start, end: Date.now(), httpStatus });
      };
      return original(method, url, requestOptions).then(
        (response) => {
          report(response?.status);
          return response;
        },
        (error) => {
          report(error?.status);
          throw error;
        },
      );
    };
    options.httpRequestClient = wrapper;
    instrumented = wrapper;
  }
  const client = instrumented;
  client.authFlowTracer = tracer as AuthFlowTracer;
  return () => {
    if (client.authFlowTracer === tracer) {
      client.authFlowTracer = undefined;
    }
  };
};

/**
 * Set up auth-flow tracing for a widget mount, or return undefined when it can't
 * run (see {@link resolveAuthTraceSentry}) or samples nothing.
 */
export const setupAuthFlowTracing = (
  authClient: OktaAuthIdxInterface | undefined,
  tracing?: WidgetProps['tracing'],
  flow?: string,
): AuthFlowTracer | undefined => {
  try {
    const Sentry = resolveAuthTraceSentry(tracing);
    const sampleRate = getAuthTraceSampleRate(tracing?.sampleRate);
    if (!Sentry || !authClient || sampleRate === 0) {
      return undefined;
    }
    const tracer = createAuthFlowTracer(Sentry, { sampleRate, flow });
    const dispose = instrumentAuthClient(authClient, tracer);
    return { ...tracer, dispose };
  } catch {
    return undefined;
  }
};
