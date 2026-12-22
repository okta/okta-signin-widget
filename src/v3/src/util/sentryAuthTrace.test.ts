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

import { IdxStatus, IdxTransaction, OktaAuthIdxInterface } from '@okta/okta-auth-js';

import BrowserFeatures from '../../../util/BrowserFeatures';
import {
  createAuthFlowTracer,
  getAuthTraceSampleRate,
  hasAuthTraceBrowserSupport,
  instrumentAuthClient,
  resolveAuthTraceSentry,
  setupAuthFlowTracing,
} from './sentryAuthTrace';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyWindow = Omit<typeof window, 'okta'> & { Sentry?: unknown; okta?: any };

const BASE = 'https://acme.okta.com/idp/idx';

// A minimal v7 Sentry stand-in recording each started transaction.
const makeFakeSentry = () => {
  const transactions: Array<{
    context: Record<string, any>; finishedAt?: number; httpStatus?: number; sampleRate?: number;
  }> = [];
  const Sentry = {
    getCurrentHub: jest.fn(() => ({ getClient: () => ({}) })),
    startTransaction: jest.fn((context: Record<string, any>) => {
      const record: (typeof transactions)[number] = { context };
      transactions.push(record);
      return {
        setMetadata: jest.fn(({ sampleRate }: { sampleRate: number }) => {
          record.sampleRate = sampleRate;
        }),
        setHttpStatus: jest.fn((status: number) => { record.httpStatus = status; }),
        finish: jest.fn((ts: number) => { record.finishedAt = ts; }),
      };
    }),
  };
  return { Sentry, transactions };
};

const makeTransaction = (overrides: {
  name?: string;
  status?: IdxStatus;
  authenticatorKey?: string;
  messages?: Array<{ class: string; message: string }>;
} = {}): IdxTransaction => ({
  status: overrides.status ?? IdxStatus.PENDING,
  nextStep: overrides.name ? { name: overrides.name } : undefined,
  neededToProceed: overrides.name ? [{ name: overrides.name }] : [],
  messages: overrides.messages,
  context: {
    currentAuthenticator: overrides.authenticatorKey
      ? { value: { key: overrides.authenticatorKey } }
      : undefined,
    // terminal/success views read these
    messages: overrides.messages ? { value: overrides.messages } : undefined,
    success: overrides.status === IdxStatus.SUCCESS ? { name: 'success-redirect' } : undefined,
  },
  rawIdxState: {},
} as unknown as IdxTransaction);

describe('sentryAuthTrace', () => {
  const w = window as unknown as AnyWindow;

  const originalCrypto = window.crypto;

  beforeEach(() => {
    // jsdom has no WebCrypto; tracing feature-detects it
    Object.defineProperty(window, 'crypto', {
      configurable: true,
      writable: true,
      // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
      value: { getRandomValues: (arr: Uint8Array) => require('crypto').randomFillSync(arr) },
    });
    w.okta = { sentry: {} };
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(window, 'crypto', { configurable: true, writable: true, value: originalCrypto });
    delete w.Sentry;
    delete w.okta;
  });

  describe('getAuthTraceSampleRate', () => {
    it.each([
      [0.25, 0.25], ['0.5', 0.5], [1, 1], [0, 0],
      [undefined, 0], ['', 0], ['abc', 0], [-0.1, 0], [1.5, 0],
    ])('%p -> %p', (input, expected) => {
      expect(getAuthTraceSampleRate(input)).toBe(expected);
    });
  });

  describe('resolveAuthTraceSentry', () => {
    it('is undefined unless tracing is enabled', () => {
      w.Sentry = makeFakeSentry().Sentry;
      expect(resolveAuthTraceSentry(undefined)).toBeUndefined();
      expect(resolveAuthTraceSentry({ enabled: false })).toBeUndefined();
      expect(resolveAuthTraceSentry({ enabled: true })).toBe(w.Sentry);
    });

    it('is undefined without Okta\'s wrapper config, so a host page\'s Sentry gets nothing', () => {
      w.Sentry = makeFakeSentry().Sentry;
      delete w.okta;
      expect(resolveAuthTraceSentry({ enabled: true })).toBeUndefined();
    });

    it('is undefined when window.Sentry lacks v7 startTransaction', () => {
      const { Sentry } = makeFakeSentry();
      w.Sentry = { ...Sentry, startTransaction: undefined };
      expect(resolveAuthTraceSentry({ enabled: true })).toBeUndefined();
    });

    it('is undefined in IE11, like the feedback UI', () => {
      w.Sentry = makeFakeSentry().Sentry;
      expect(hasAuthTraceBrowserSupport()).toBe(true);
      jest.spyOn(BrowserFeatures, 'isIE').mockReturnValue(true);
      expect(hasAuthTraceBrowserSupport()).toBe(false);
      expect(resolveAuthTraceSentry({ enabled: true })).toBeUndefined();
    });

    it('is undefined without WebCrypto', () => {
      w.Sentry = makeFakeSentry().Sentry;
      Object.defineProperty(window, 'crypto', { configurable: true, writable: true, value: {} });
      expect(resolveAuthTraceSentry({ enabled: true })).toBeUndefined();
    });
  });

  describe('createAuthFlowTracer', () => {
    let fake: ReturnType<typeof makeFakeSentry>;
    let tracer: ReturnType<typeof createAuthFlowTracer>;
    let now: number;

    // Simulate one request completing, `ms` after the previous one.
    const request = (path: string, ms = 100, httpStatus = 200) => {
      const start = now;
      now += ms;
      tracer.onRequest(`${BASE}${path}`, { start, end: now, httpStatus });
    };

    const create = (sampleRate = 1, random = () => 0) => {
      fake = makeFakeSentry();
      tracer = createAuthFlowTracer(fake.Sentry as any, {
        sampleRate, flow: 'default', random, now: () => now,
      });
    };

    beforeEach(() => {
      now = 1_000_000;
      create();
    });

    const ops = () => fake.transactions.map(({ context }) => context.op);

    it('sends the bootstrap as the trace root and later steps as its children', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/identify');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_password' }));

      expect(ops()).toEqual(['auth.flow', 'auth.step']);
      const [root, child] = fake.transactions.map(({ context }) => context);
      expect(root.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(root.spanId).toMatch(/^[0-9a-f]{16}$/);
      expect(root.parentSpanId).toBeUndefined();
      expect(child.traceId).toBe(root.traceId);
      expect(child.parentSpanId).toBe(root.spanId);
      // each step is named for the view the request was sent from
      expect(root.name).toBe('introspect');
      expect(child.name).toBe('identify');
      expect(root.sampled).toBe(true);
    });

    it('times each step from its request, in seconds', () => {
      request('/introspect', 250);
      tracer.onTransaction(makeTransaction({ name: 'identify' }));

      const [{ context, finishedAt, httpStatus }] = fake.transactions;
      expect(context.startTimestamp).toBe(1000);
      expect(finishedAt).toBe(1000.25);
      expect(httpStatus).toBe(200);
    });

    it('tags the step with the factor of the view it was sent from', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_password' }));
      request('/challenge/answer');
      tracer.onTransaction(makeTransaction({ name: 'select-authenticator-authenticate' }));

      const step = fake.transactions[1].context;
      expect(step.name).toBe('challenge-authenticator');
      expect(step.tags).toEqual({
        factor: 'okta_password',
        step: 'challenge-authenticator',
        flow: 'default',
        outcome: 'pending',
        isFinal: false,
      });
    });

    it('sends only allowlisted tags and data', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_verify' }));
      request('/challenge/poll');
      request('/challenge/poll');
      tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));

      fake.transactions.forEach(({ context }) => {
        expect(Object.keys(context).sort()).toEqual(expect.arrayContaining(
          ['data', 'name', 'op', 'sampled', 'startTimestamp', 'tags', 'traceId'],
        ));
        Object.keys(context.tags).forEach((key) => {
          expect(['factor', 'methodType', 'step', 'flow', 'outcome', 'isFinal']).toContain(key);
        });
        Object.keys(context.data).forEach((key) => {
          expect(['idxStatus', 'pollCount', 'stepCount']).toContain(key);
        });
        // no URLs, stateHandle or message text anywhere
        expect(JSON.stringify(context)).not.toMatch(/okta\.com|stateHandle|idx\//);
      });
    });

    it('merges consecutive polls into one span with pollCount', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_verify' }));
      request('/authenticators/poll', 50);
      request('/authenticators/poll', 50);
      request('/authenticators/poll', 50);
      tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));

      const pollSpan = fake.transactions.find(({ context }) => context.op === 'auth.poll')!;
      expect(pollSpan.context.data.pollCount).toBe(3);
      expect(pollSpan.context.tags.factor).toBe('okta_verify');
      // first poll's start to last poll's end
      expect(pollSpan.finishedAt! - pollSpan.context.startTimestamp).toBeCloseTo(0.15);
    });

    it('does not count /authenticators/poll/cancel as a flow start', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_verify' }));
      request('/authenticators/poll/cancel');
      tracer.onTransaction(makeTransaction({ name: 'select-authenticator-authenticate' }));

      const traceIds = new Set(fake.transactions.map(({ context }) => context.traceId));
      expect(traceIds.size).toBe(1);
      expect(ops()).toEqual(['auth.flow', 'auth.step']);
    });

    it('sends a poll group left without a new transaction as its own step', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_verify' }));
      request('/challenge/poll');
      request('/challenge/poll');
      request('/challenge/resend');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_verify' }));

      expect(ops()).toEqual(['auth.flow', 'auth.poll', 'auth.step']);
      expect(fake.transactions[1].context.data.pollCount).toBe(2);
      expect(fake.transactions[2].context.data.pollCount).toBeUndefined();
    });

    it('sends auth.flow.total on the final step, spanning the whole flow', () => {
      request('/introspect', 100);
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      now += 5000; // the user types
      request('/identify', 200);
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_password' }));
      request('/challenge/answer', 300);
      tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.step', 'auth.flow.total']);
      const final = fake.transactions[2].context;
      expect(final.tags).toMatchObject({ isFinal: true, outcome: 'success' });

      const total = fake.transactions[3];
      expect(total.context.parentSpanId).toBe(fake.transactions[0].context.spanId);
      expect(total.context.startTimestamp).toBe(1000);
      expect(total.finishedAt).toBeCloseTo(1005.6);
      expect(total.context.tags).toMatchObject({ factor: 'okta_password', outcome: 'success', isFinal: true });
      expect(total.context.data).toEqual({ stepCount: 3 });
    });

    it('marks a terminal error as outcome error', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({
        status: IdxStatus.TERMINAL,
        messages: [{ class: 'ERROR', message: 'The session has expired.' }],
      }));

      expect(ops()).toEqual(['auth.flow', 'auth.flow.total']);
      expect(fake.transactions[0].context.tags).toMatchObject({ outcome: 'error', isFinal: true });
      expect(JSON.stringify(fake.transactions)).not.toContain('expired');
    });

    it('drops a request sent from an earlier view, e.g. a poll in flight when the view changed', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_verify' }));
      const pollStart = now;
      request('/challenge', 100);
      tracer.onTransaction(makeTransaction({ name: 'select-authenticator-authenticate' }));
      // the poll sent from the push view resolves now
      tracer.onRequest(`${BASE}/challenge/poll`, { start: pollStart, end: now, httpStatus: 200 });
      request('/challenge', 100);
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'phone_number' }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.step']);
    });

    it('keeps background polls apart from the view\'s own request', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_email' }));
      request('/challenge/poll', 4000);
      request('/challenge/poll', 4000);
      request('/challenge/answer', 200);
      tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));

      expect(ops()).toEqual(['auth.flow', 'auth.poll', 'auth.step', 'auth.flow.total']);
      const answer = fake.transactions[2];
      expect(answer.finishedAt! - answer.context.startTimestamp).toBeCloseTo(0.2);
    });

    it('ends the flow on a failed request without a new view, as a final error step', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      now += 1000;
      request('/idx/identify', 300, 503);
      tracer.onError();

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow.total']);
      const [root, failed, total] = fake.transactions;
      expect(failed.context.tags).toMatchObject({ step: 'identify', outcome: 'error', isFinal: true });
      expect(failed.httpStatus).toBe(503);
      expect(total.context.tags).toMatchObject({ outcome: 'error', isFinal: true });
      expect(total.context.data).toEqual({ stepCount: 2 });

      // a later remount's bootstrap is a new flow
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      expect(fake.transactions[3].context.op).toBe('auth.flow');
      expect(fake.transactions[3].context.traceId).not.toBe(root.context.traceId);
    });

    it('ignores a poll that resolves behind the error view', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_verify' }));
      request('/challenge/answer', 100, 503);
      tracer.onError();
      request('/challenge/poll');
      tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow.total']);
    });

    it('keeps a view\'s first request sent before the widget records the view (e.g. AutoSubmit)', () => {
      request('/introspect');
      // the view renders and a child's effect sends its request, then the clock
      // ticks before the widget's effect records the view
      const autoSubmitStart = now;
      now += 5;
      tracer.onTransaction(makeTransaction({ name: 'redirect-idp' }));
      now += 100;
      tracer.onRequest(`${BASE}/idx/redirect`, { start: autoSubmitStart, end: now, httpStatus: 200 });
      tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow.total']);
      expect(fake.transactions[1].context.name).toBe('redirect-idp');
    });

    it('marks a non-error end view (e.g. "check your email") as outcome terminal', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/idx/identify');
      tracer.onTransaction(makeTransaction({
        status: IdxStatus.TERMINAL,
        messages: [{ class: 'INFO', message: 'Please return to the original tab.' }],
      }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow.total']);
      expect(fake.transactions[2].context.tags).toMatchObject({ outcome: 'terminal', isFinal: true });
    });

    it('counts a success redirect with only a skip remediation (safe mode) as success', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/idx/identify');
      tracer.onTransaction({
        ...makeTransaction({ name: 'skip' }),
        context: { success: { name: 'success-redirect' } },
      } as unknown as IdxTransaction);

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow.total']);
      expect(fake.transactions[2].context.tags).toMatchObject({ outcome: 'success', isFinal: true });
    });

    it('starts a new trace on /introspect', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));

      expect(ops()).toEqual(['auth.flow', 'auth.flow']);
      expect(fake.transactions[1].context.traceId).not.toBe(fake.transactions[0].context.traceId);
    });

    it('ends the flow on /cancel without timing it, and starts the next on re-introspect', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/idx/identify');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator', authenticatorKey: 'okta_password' }));
      request('/cancel');
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow']);
      expect(fake.transactions.map(({ context }) => context.name)).not.toContain('cancel');
      expect(fake.transactions[2].context.traceId).not.toBe(fake.transactions[0].context.traceId);
    });

    it('starts the next flow at its first step when the cancel response is the new view', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/idx/identify');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator' }));
      request('/cancel');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/idx/identify');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator' }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow']);
      expect(fake.transactions[2].context.name).toBe('identify');
      expect(fake.transactions[2].context.traceId).not.toBe(fake.transactions[0].context.traceId);
    });

    it('starts a new trace for a step after a final one', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      request('/identify');
      tracer.onTransaction(makeTransaction({
        status: IdxStatus.TERMINAL,
        name: 'identify',
        messages: [{ class: 'ERROR', message: 'x' }],
      }));
      request('/identify');
      tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator' }));

      expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow.total', 'auth.flow']);
      expect(fake.transactions[3].context.traceId).not.toBe(fake.transactions[0].context.traceId);
    });

    it('times a step that takes several requests from the first start to the last end', () => {
      request('/introspect', 100);
      request('/enroll', 150);
      tracer.onTransaction(makeTransaction({ name: 'enroll-profile' }));

      const [root] = fake.transactions;
      expect(root.finishedAt! - root.context.startTimestamp).toBeCloseTo(0.25);
    });

    it('ignores non-IDX requests and client-only re-renders', () => {
      request('/introspect');
      tracer.onTransaction(makeTransaction({ name: 'identify' }));
      tracer.onRequest('https://acme.okta.com/api/v1/sessions/me', { start: now, end: now + 5 });
      tracer.onTransaction(makeTransaction({ name: 'identify' }));

      expect(fake.transactions).toHaveLength(1);
    });

    describe('per-flow sampling', () => {
      it('decides once per flow, so a sampled flow keeps every step', () => {
        const random = jest.fn().mockReturnValueOnce(0.1).mockReturnValueOnce(0.9);
        create(0.5, random);

        request('/introspect');
        tracer.onTransaction(makeTransaction({ name: 'identify' }));
        request('/identify');
        tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));
        expect(ops()).toEqual(['auth.flow', 'auth.step', 'auth.flow.total']);
        // the real rate, not the 1 implied by sampled: true
        fake.transactions.forEach(({ sampleRate }) => expect(sampleRate).toBe(0.5));

        // next flow is not sampled: nothing at all
        request('/introspect');
        tracer.onTransaction(makeTransaction({ name: 'identify' }));
        request('/identify');
        tracer.onTransaction(makeTransaction({ name: 'challenge-authenticator' }));
        expect(fake.transactions).toHaveLength(3);
        expect(random).toHaveBeenCalledTimes(2);
      });

      it('sends nothing at sample rate 0', () => {
        create(0, () => 0);
        request('/introspect');
        tracer.onTransaction(makeTransaction({ status: IdxStatus.SUCCESS }));
        expect(fake.Sentry.startTransaction).not.toHaveBeenCalled();
      });
    });

    it('never throws into the widget when Sentry does', () => {
      fake.Sentry.startTransaction.mockImplementation(() => { throw new Error('boom'); });
      request('/introspect');
      expect(() => tracer.onTransaction(makeTransaction({ name: 'identify' }))).not.toThrow();
    });
  });

  const makeClient = (impl: jest.Mock) => (
    { options: { httpRequestClient: impl } } as unknown as OktaAuthIdxInterface
  );

  describe('instrumentAuthClient', () => {
    it('reports each request with its timing and status, and passes the response through', async () => {
      const response = { status: 200, responseText: '{}' };
      const client = makeClient(jest.fn().mockResolvedValue(response));
      const tracer = { onRequest: jest.fn() };
      instrumentAuthClient(client, tracer);

      await expect(client.options.httpRequestClient!('POST', `${BASE}/introspect`, {}))
        .resolves.toBe(response);
      expect(tracer.onRequest).toHaveBeenCalledWith(
        `${BASE}/introspect`,
        { start: expect.any(Number), end: expect.any(Number), httpStatus: 200 },
      );
    });

    it('reports failed requests and still rejects', async () => {
      const error = { status: 401 };
      const client = makeClient(jest.fn().mockRejectedValue(error));
      const tracer = { onRequest: jest.fn() };
      instrumentAuthClient(client, tracer);

      await expect(client.options.httpRequestClient!('POST', `${BASE}/identify`, {})).rejects.toBe(error);
      expect(tracer.onRequest).toHaveBeenCalledWith(`${BASE}/identify`, expect.objectContaining({ httpStatus: 401 }));
    });

    it('wraps once, and reports to the latest mount\'s tracer (remount on the same client)', async () => {
      const client = makeClient(jest.fn().mockResolvedValue({ status: 200 }));
      const first = { onRequest: jest.fn() };
      const second = { onRequest: jest.fn() };
      const detachFirst = instrumentAuthClient(client, first);
      const wrapped = client.options.httpRequestClient;
      detachFirst(); // widget.remove()
      instrumentAuthClient(client, second); // widget.showSignIn() again
      expect(client.options.httpRequestClient).toBe(wrapped);

      await client.options.httpRequestClient!('POST', `${BASE}/introspect`, {});
      expect(first.onRequest).not.toHaveBeenCalled();
      expect(second.onRequest).toHaveBeenCalledTimes(1);
    });

    it('stops reporting after detach, and an old detach doesn\'t unhook a newer tracer', async () => {
      const client = makeClient(jest.fn().mockResolvedValue({ status: 200 }));
      const first = { onRequest: jest.fn() };
      const second = { onRequest: jest.fn() };
      const detachFirst = instrumentAuthClient(client, first);
      const detachSecond = instrumentAuthClient(client, second);
      detachFirst();
      await client.options.httpRequestClient!('POST', `${BASE}/introspect`, {});
      expect(second.onRequest).toHaveBeenCalledTimes(1);

      detachSecond();
      await client.options.httpRequestClient!('POST', `${BASE}/introspect`, {});
      expect(second.onRequest).toHaveBeenCalledTimes(1);
      expect(first.onRequest).not.toHaveBeenCalled();
    });
  });

  describe('setupAuthFlowTracing', () => {
    it('leaves the auth client untouched when tracing can\'t run', () => {
      const original = jest.fn();
      const client = makeClient(original);
      expect(setupAuthFlowTracing(client, { enabled: true, sampleRate: 1 })).toBeUndefined();
      expect(client.options.httpRequestClient).toBe(original);
    });

    it('sets nothing up at sample rate 0', () => {
      w.Sentry = makeFakeSentry().Sentry;
      const original = jest.fn();
      const client = makeClient(original);
      expect(setupAuthFlowTracing(client, { enabled: true, sampleRate: 0 })).toBeUndefined();
      expect(setupAuthFlowTracing(client, { enabled: true })).toBeUndefined();
      expect(client.options.httpRequestClient).toBe(original);
    });

    it('instruments the auth client when tracing can run', () => {
      w.Sentry = makeFakeSentry().Sentry;
      const original = jest.fn();
      const client = makeClient(original);
      expect(setupAuthFlowTracing(client, { enabled: true, sampleRate: 1 })).toBeDefined();
      expect(client.options.httpRequestClient).not.toBe(original);
    });
  });
});
