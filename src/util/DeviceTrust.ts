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

import BrowserFeatures from './BrowserFeatures';
import Logger from './Logger';

// Chrome DTC on platforms without header-based Device Trust (Chrome on iOS).
//
// On desktop, Chrome itself adds the x-device-trust header to the challenge request, reads the challenge
// from the 302 response and adds the signed response to the redirected request. Chrome on iOS does none of
// this. Instead it exposes chrome.enterprise.deviceTrust.getAttestation() to allowlisted pages, so the widget:
//   1. GETs the challenge URL from IDX, which returns {challenge, challengeResponseUrl} as a JSON-encoded
//      string (the backend serializes the object to a string, which is then sent as a JSON string),
//   2. asks Chrome to sign the challenge (the signed response also carries the device signals),
//   3. GETs challengeResponseUrl with the signed response in the same header desktop Chrome uses.
// The backend verifies the response with Google Verified Access and stores the signals on the device
// transaction. The device-challenge-poll keeps polling throughout and picks them up as on desktop.

export const CHALLENGE_RESPONSE_HEADER_NAME = 'x-verified-access-challenge-response';
// The widget is the only place that decides which Chrome DTC flow a browser uses. It tells the backend
// through this query parameter on the challenge URL; without it the backend runs the desktop
// header + redirect flow. A query parameter (not a header) keeps the request free of a CORS preflight.
export const ATTESTATION_MODE_PARAM = 'attestationMode';
export const ATTESTATION_MODE_JS = 'js';

const API_UNAVAILABLE_ERROR_CODE = 'API_UNAVAILABLE';
const ATTESTATION_TIMEOUT_ERROR_CODE = 'ATTESTATION_TIMEOUT';
const CHALLENGE_UNAVAILABLE_ERROR_CODE = 'CHALLENGE_UNAVAILABLE';
const EMPTY_RESULT_ERROR_CODE = 'EMPTY_RESULT';
const INVALID_RESULT_ERROR_CODE = 'INVALID_RESULT';
const UNSUPPORTED_FRAME_ERROR_CODE = 'UNSUPPORTED_FRAME';
const API_DISCOVERY_INTERVAL_MS = 50;
const API_DISCOVERY_TIMEOUT_MS = 5000;
const ATTESTATION_TIMEOUT_MS = 15000;

interface DeviceTrustChallenge {
  challenge: string;
  challengeResponseUrl: string;
}

// The CHROME_DTC device challenge from IDX; only the fields the widget reads here.
export interface ChromeDtcDeviceChallenge {
  href?: string;
  // TEMP(OKTA-1322907): set by okta-core while KS team.deviceassurance.kill.switch.chromeDtcJsAttestationOnMacOS.enabled is on.
  macOSJsAttestationEnabled?: boolean;
}

interface DeviceTrustClient {
  isJsAttestationPlatform(deviceChallenge?: ChromeDtcDeviceChallenge): boolean;
  isTopLevelFrame(): boolean;
  getAttestation(challenge: string, deviceChallenge?: ChromeDtcDeviceChallenge): Promise<string>;
  runChallenge(challengeUrl: string, deviceChallenge?: ChromeDtcDeviceChallenge): Promise<void>;
}

interface DeviceTrustApi {
  // Chromium documents a string result, but the page API is owned by the browser.
  // Keep the boundary untyped and normalize the value before it leaves this module.
  getAttestation(challenge: string): Promise<unknown>;
}

type DeviceTrustWindow = Window & {
  chrome?: {
    enterprise?: {
      deviceTrust?: DeviceTrustApi;
    };
  };
};

// TEMP(OKTA-1322907): always-on debug trace of the Chrome DTC JS flow, printed even in release builds
// (Logger only prints info in DEBUG builds or with OktaSignInDebug). Each line is prefixed with
// "[Chrome DTC trace]" and the time since runChallenge started, and is also kept in
// window.__oktaChromeDtcTrace so it can be read after the fact, for example from chrome://inspect
// on iOS. At the end of runChallenge the run's entries are also POSTed to okta-core's
// /idp/device/{id}/challenge-trace, which logs them to Splunk as "Chrome DTC trace, client, ...".
// Remove before merge.
const TRACE_PREFIX = '[Chrome DTC trace]';
const TRACE_BUFFER_SIZE = 200;
let traceStartedAt = 0;

type TraceEntry = { at: string; elapsedMs: number; message: string; details?: unknown };

type TraceWindow = Window & {
  __oktaChromeDtcTrace?: TraceEntry[];
};

// TEMP(OKTA-1322907): entries of the current runChallenge only, sent to okta-core at the end so they
// reach Splunk. Remove before merge.
let currentRunTrace: TraceEntry[] = [];
const TRACE_UPLOAD_MAX_STRING_CHARS = 512;

const trace = (message: string, details?: unknown): void => {
  const now = Date.now();
  const elapsedMs = traceStartedAt ? now - traceStartedAt : 0;
  // TEMP(OKTA-1322907): wall-clock timestamp on every trace, in the console line and in the entry
  // uploaded to okta-core (as `at`). Remove before merge.
  const at = new Date(now).toISOString();
  const line = `${TRACE_PREFIX} ${at} +${elapsedMs}ms ${message}`;
  /* eslint-disable no-console */
  if (typeof details === 'undefined') {
    window.console.info(line);
  } else {
    window.console.info(line, details);
  }
  /* eslint-enable no-console */
  const traceWindow = window as TraceWindow;
  const buffer = traceWindow.__oktaChromeDtcTrace || (traceWindow.__oktaChromeDtcTrace = []);
  const entry = { at, elapsedMs, message, details };
  buffer.push(entry);
  if (currentRunTrace.length < TRACE_BUFFER_SIZE) {
    currentRunTrace.push(entry);
  }
  if (buffer.length > TRACE_BUFFER_SIZE) {
    buffer.splice(0, buffer.length - TRACE_BUFFER_SIZE);
  }
};

// TEMP(OKTA-1322907): trace upload to okta-core, remove before merge.
// Errors don't serialize to JSON, and attestations are long and not useful in Splunk, so keep only
// their length and a short prefix.
const toTraceJson = (entries: TraceEntry[]): string => JSON.stringify(entries, (_key, value: unknown) => {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, code: (value as { code?: unknown }).code };
  }
  if (typeof value === 'string' && value.length > TRACE_UPLOAD_MAX_STRING_CHARS) {
    return `${value.slice(0, 64)}...[${value.length} chars]`;
  }
  return value;
});

// /idp/device/{id}/challenge?transactionHandle=... becomes /idp/device/{id}/challenge-trace?transactionHandle=...
export const toTraceUrl = (challengeUrl: string): string | undefined => {
  // eslint-disable-next-line compat/compat
  const url = new URL(challengeUrl, window.location.href);
  if (!/\/challenge$/.test(url.pathname)) {
    return undefined;
  }
  url.pathname = url.pathname.replace(/\/challenge$/, '/challenge-trace');
  url.searchParams.delete(ATTESTATION_MODE_PARAM);
  return url.toString();
};

// Best effort and fire-and-forget: never delays or fails the challenge flow. text/plain keeps the
// cross-origin POST a simple request, so there is no CORS preflight.
// The upload reports its own outcome to the console only (not to the uploaded trace).
const logUpload = (message: string, details?: unknown): void => {
  /* eslint-disable no-console */
  if (typeof details === 'undefined') {
    window.console.info(`${TRACE_PREFIX} upload: ${message}`);
  } else {
    window.console.info(`${TRACE_PREFIX} upload: ${message}`, details);
  }
  /* eslint-enable no-console */
};

const uploadTrace = (challengeUrl: string): void => {
  try {
    const traceUrl = toTraceUrl(challengeUrl);
    if (!traceUrl || currentRunTrace.length === 0) {
      logUpload(`skipped (traceUrl=${traceUrl}, entries=${currentRunTrace.length}, challengeUrl=${challengeUrl})`);
      return;
    }
    const body = toTraceJson(currentRunTrace);
    const entries = currentRunTrace.length;
    currentRunTrace = [];
    logUpload(`POST ${entries} entries (${body.length} chars) to ${traceUrl}`);
    // eslint-disable-next-line compat/compat
    fetch(traceUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body,
      keepalive: true,
    }).then((response) => {
      logUpload(`response status ${response?.status}`);
    }, (error) => {
      logUpload('request failed', error);
    });
  } catch (e) {
    // The trace is a debugging aid only: report and carry on.
    logUpload('failed before sending', e);
  }
};
// TEMP(OKTA-1322907): end of trace upload.

const describeValue = (value: unknown): Record<string, unknown> => ({
  type: value === null ? 'null' : typeof value,
  length: typeof value === 'string' ? value.length : undefined,
  value,
});

class DeviceTrustClientError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DeviceTrustClientError';
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const getDeviceTrustApi = (): DeviceTrustApi | undefined => {
  const deviceTrust = (window as DeviceTrustWindow).chrome?.enterprise?.deviceTrust;
  return typeof deviceTrust?.getAttestation === 'function'
    ? deviceTrust
    : undefined;
};

// TEMP(OKTA-1322907): the single switch for the fake signer, used to exercise the widget <-> backend
// round trip from a laptop whose Chrome does not expose chrome.enterprise.deviceTrust. On a platform where
// this returns true, the widget runs the JS attestation flow and, if Chrome has no Device Trust API,
// fabricates an unsigned attestation that Google Verified Access rejects. Add or remove platforms here
// only; return false (or delete this and FAKE_DEVICE_TRUST_API) before merge.
// macOS is gated by the okta-core kill switch team.deviceassurance.kill.switch.chromeDtcJsAttestationOnMacOS.enabled,
// which reaches the widget as deviceChallenge.macOSJsAttestationEnabled, so it can be turned on and off live.
export const usesFakeSigner = (deviceChallenge?: ChromeDtcDeviceChallenge): boolean =>
  BrowserFeatures.isMac() && deviceChallenge?.macOSJsAttestationEnabled === true;

const FAKE_DEVICE_TRUST_API: DeviceTrustApi = {
  getAttestation: (challenge: string): Promise<string> => {
    Logger.warn('Using a fabricated Chrome Device Trust attestation (local testing only).');
    const attestation = window.btoa(JSON.stringify({
      fabricated: true,
      challenge,
      timestamp: new Date().toISOString(),
    }));
    trace('FAKE signer: fabricated an unsigned attestation; Google Verified Access will reject it.',
      { attestation });
    return Promise.resolve(attestation);
  },
};

// Chromium installs the page API asynchronously after the main frame becomes available.
// Bound discovery so a missing browser integration still fails promptly.
const waitForDeviceTrustApi = (deviceChallenge?: ChromeDtcDeviceChallenge): Promise<DeviceTrustApi> => {
  const deviceTrust = getDeviceTrustApi();
  if (deviceTrust) {
    trace('chrome.enterprise.deviceTrust.getAttestation is available now; signer is REAL (Chrome).');
    return Promise.resolve(deviceTrust);
  }
  if (usesFakeSigner(deviceChallenge)) {
    trace('chrome.enterprise.deviceTrust is not available and usesFakeSigner() is true; signer is FAKE (fabricated).');
    return Promise.resolve(FAKE_DEVICE_TRUST_API);
  }

  trace(`chrome.enterprise.deviceTrust is not available yet; polling every ${API_DISCOVERY_INTERVAL_MS}ms `
    + `for up to ${API_DISCOVERY_TIMEOUT_MS}ms.`);
  const discoveryStartedAt = Date.now();
  return new Promise((resolve, reject) => {
    let pollTimer = 0;
    const timeoutTimer = window.setTimeout(() => {
      window.clearTimeout(pollTimer);
      trace(`TIMEOUT: chrome.enterprise.deviceTrust did not appear within ${API_DISCOVERY_TIMEOUT_MS}ms.`, {
        chrome: typeof (window as DeviceTrustWindow).chrome,
        enterprise: typeof (window as DeviceTrustWindow).chrome?.enterprise,
        deviceTrust: typeof (window as DeviceTrustWindow).chrome?.enterprise?.deviceTrust,
      });
      reject(new DeviceTrustClientError(
        API_UNAVAILABLE_ERROR_CODE,
        'Timed out waiting for the Chrome Device Trust API.',
      ));
    }, API_DISCOVERY_TIMEOUT_MS);

    // TEMP(OKTA-1322907): counts checkForApi calls for the trace below. Remove before merge.
    let checkAttempt = 0;
    const checkForApi = () => {
      const availableApi = getDeviceTrustApi();
      // TEMP(OKTA-1322907): trace every API check to confirm the poll is running. Remove before merge.
      checkAttempt += 1;
      const traceWindow = window as DeviceTrustWindow;
      trace(`checkForApi attempt ${checkAttempt} after ${Date.now() - discoveryStartedAt}ms: `
        + `getAttestation ${availableApi ? 'found' : 'not found'}.`, {
        chrome: typeof traceWindow.chrome,
        enterprise: typeof traceWindow.chrome?.enterprise,
        deviceTrust: typeof traceWindow.chrome?.enterprise?.deviceTrust,
        getAttestation: typeof traceWindow.chrome?.enterprise?.deviceTrust?.getAttestation,
      });
      if (availableApi) {
        window.clearTimeout(timeoutTimer);
        trace(`chrome.enterprise.deviceTrust appeared after ${Date.now() - discoveryStartedAt}ms; `
          + 'signer is REAL (Chrome).');
        resolve(availableApi);
        return;
      }

      pollTimer = window.setTimeout(checkForApi, API_DISCOVERY_INTERVAL_MS);
    };

    pollTimer = window.setTimeout(checkForApi, API_DISCOVERY_INTERVAL_MS);
  });
};

// Bound the browser request as well so a browser integration that never settles
// cannot leave the challenge view spinning indefinitely.
const withAttestationTimeout = (attestation: Promise<unknown>): Promise<unknown> => {
  let timeoutTimer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timeoutTimer = window.setTimeout(() => {
      trace(`TIMEOUT: getAttestation did not settle within ${ATTESTATION_TIMEOUT_MS}ms.`);
      reject(new DeviceTrustClientError(
        ATTESTATION_TIMEOUT_ERROR_CODE,
        'The Chrome Device Trust API did not return a challenge response in time.',
      ));
    }, ATTESTATION_TIMEOUT_MS);
  });

  return Promise.race([attestation, timeout])
    .then(
      (challengeResponse) => {
        window.clearTimeout(timeoutTimer);
        return challengeResponse;
      },
      (error) => {
        window.clearTimeout(timeoutTimer);
        throw error;
      },
    );
};

// Normalize the browser result to a non-empty string, preserving a string result byte-for-byte.
const toAttestationString = (result: unknown): string => {
  if (typeof result === 'string') {
    if (result.trim() !== '') {
      return result;
    }

    throw new DeviceTrustClientError(
      EMPTY_RESULT_ERROR_CODE,
      'The Chrome Device Trust API returned no challenge response.',
    );
  }

  if (result !== null && typeof result === 'object') {
    let serializedResult: string | undefined;
    try {
      serializedResult = JSON.stringify(result);
    } catch {
      throw new DeviceTrustClientError(
        INVALID_RESULT_ERROR_CODE,
        'The Chrome Device Trust API returned an invalid challenge response.',
      );
    }
    if (typeof serializedResult !== 'string' || serializedResult.trim() === '') {
      throw new DeviceTrustClientError(
        INVALID_RESULT_ERROR_CODE,
        'The Chrome Device Trust API returned an invalid challenge response.',
      );
    }
    Logger.warn('The Chrome Device Trust API returned an object instead of a string.');
    trace('getAttestation returned an object; serialized it to JSON.', { serializedResult });
    return serializedResult;
  }

  if (result === null || typeof result === 'undefined') {
    throw new DeviceTrustClientError(
      EMPTY_RESULT_ERROR_CODE,
      'The Chrome Device Trust API returned no challenge response.',
    );
  }

  throw new DeviceTrustClientError(
    INVALID_RESULT_ERROR_CODE,
    'The Chrome Device Trust API returned an invalid challenge response.',
  );
};

// The challenge-response endpoint reads the header as {"challengeResponse": "<signed response>"}, the
// envelope desktop Chrome sends. Pass an attestation that already has that shape through unchanged and
// wrap a bare signed response.
export const toChallengeResponseHeader = (attestation: string): string => {
  try {
    const parsed = JSON.parse(attestation);
    if (parsed !== null && typeof parsed === 'object' && typeof parsed.challengeResponse === 'string') {
      return attestation;
    }
  } catch {
    // Not JSON: a bare signed response.
  }
  return JSON.stringify({ challengeResponse: attestation });
};

// The backend sends the challenge object as a JSON-encoded string, so response.json() yields a string that
// has to be parsed again. An object is accepted as well, in case the backend starts sending one.
const parseChallengeBody = (json: unknown): Partial<DeviceTrustChallenge> | null => {
  trace(`challenge body from response.json() is a ${typeof json}`
    + `${typeof json === 'string' ? ', parsing it again as JSON' : ''}.`, describeValue(json));
  if (typeof json !== 'string') {
    return json as Partial<DeviceTrustChallenge> | null;
  }
  try {
    return JSON.parse(json) as Partial<DeviceTrustChallenge> | null;
  } catch (e) {
    trace('challenge body string is not valid JSON.', e);
    throw new DeviceTrustClientError(
      CHALLENGE_UNAVAILABLE_ERROR_CODE,
      'The Device Trust challenge response was not valid JSON.',
    );
  }
};

export const withJsAttestationMode = (challengeUrl: string): string => {
  // Only reached on Chrome for iOS, which supports URL.
  // eslint-disable-next-line compat/compat
  const url = new URL(challengeUrl, window.location.href);
  url.searchParams.set(ATTESTATION_MODE_PARAM, ATTESTATION_MODE_JS);
  return url.toString();
};

// Only reached on Chrome for iOS, which supports fetch.
const fetchChallenge = (rawChallengeUrl: string): Promise<DeviceTrustChallenge> => {
  const challengeUrl = withJsAttestationMode(rawChallengeUrl);
  trace(`GET challenge: ${challengeUrl}`);
  // eslint-disable-next-line compat/compat
  return fetch(challengeUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
  .then((response) => {
    trace(`challenge response: status ${response.status}`, {
      ok: response.ok,
      contentType: response.headers?.get?.('content-type'),
      redirected: response.redirected,
      url: response.url,
    });
    if (!response.ok) {
      throw new DeviceTrustClientError(
        CHALLENGE_UNAVAILABLE_ERROR_CODE,
        `The Device Trust challenge request failed with status ${response.status}.`,
      );
    }
    return response.json();
  })
  .then((json: unknown) => {
    const body = parseChallengeBody(json);
    const challenge = body?.challenge;
    const challengeResponseUrl = body?.challengeResponseUrl;
    trace('parsed challenge', {
      challenge: describeValue(challenge),
      challengeResponseUrl,
      otherKeys: body && typeof body === 'object'
        ? Object.keys(body).filter((key) => key !== 'challenge' && key !== 'challengeResponseUrl')
        : undefined,
    });
    if (typeof challengeResponseUrl !== 'string' || challengeResponseUrl === '') {
      throw new DeviceTrustClientError(
        CHALLENGE_UNAVAILABLE_ERROR_CODE,
        'The Device Trust challenge response did not include a challenge-response URL.',
      );
    }
    if (typeof challenge !== 'string' || challenge === '') {
      // Still return the URL so the caller can report the failed attempt.
      return { challenge: '', challengeResponseUrl };
    }
    // Chrome's getAttestation takes the challenge as the JSON string {"challenge": "<base64 challenge>"},
    // the same envelope desktop Chrome receives in the x-verified-access-challenge header, but the
    // endpoint returns only the base64 value, so build the envelope here.
    return { challenge: JSON.stringify({ challenge }), challengeResponseUrl };
  });
};

// Send the signed response, or report a failed attempt when there is none. Like a desktop browser that
// sends no response header, a request without the header makes the backend clear the device transaction,
// and the poll continues without Chrome signals.
const sendChallengeResponse = (challengeResponseUrl: string, challengeResponseHeader?: string): Promise<void> => {
  const headers: Record<string, string> = {};
  if (challengeResponseHeader) {
    headers[CHALLENGE_RESPONSE_HEADER_NAME] = challengeResponseHeader;
    trace(`GET challenge response WITH header ${CHALLENGE_RESPONSE_HEADER_NAME}: ${challengeResponseUrl}`,
      { header: describeValue(challengeResponseHeader) });
  } else {
    trace(`GET challenge response WITHOUT header (failed attempt; backend clears the device transaction): `
      + challengeResponseUrl);
  }
  // eslint-disable-next-line compat/compat
  return fetch(challengeResponseUrl, { method: 'GET', headers })
    .then((response) => {
      trace(`challenge-response response: status ${response?.status}`, {
        ok: response?.ok,
        redirected: response?.redirected,
        url: response?.url,
      });
    });
};

const getErrorCode = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }

  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
};

const logFailure = (step: string, error: unknown): void => {
  trace(`FAILED at ${step}${getErrorCode(error) ? ` (${getErrorCode(error)})` : ''}`, error);
  Logger.error(`Chrome Device Trust ${step} failed${getErrorCode(error) ? ` (${getErrorCode(error)})` : ''}.`, error);
};

const DeviceTrust: DeviceTrustClient = {
  // Chrome on iOS has no header-based Device Trust: it exposes a page API instead, so the widget
  // fetches the challenge and submits the signed response itself. v2 and Gen3 both branch on this.
  // Platforms on the fake signer (see usesFakeSigner) also need the JS flow.
  isJsAttestationPlatform: (deviceChallenge?: ChromeDtcDeviceChallenge): boolean =>
    BrowserFeatures.isIOS() || usesFakeSigner(deviceChallenge),

  // Chromium intentionally exposes Device Trust only to the main frame. Check this separately so
  // iframe deployments are logged as such instead of as a transient API availability failure.
  isTopLevelFrame: (): boolean => window.self === window.top,

  getAttestation: (challenge: string, deviceChallenge?: ChromeDtcDeviceChallenge): Promise<string> => {
    if (!DeviceTrust.isTopLevelFrame()) {
      return Promise.reject(new DeviceTrustClientError(
        UNSUPPORTED_FRAME_ERROR_CODE,
        'Chrome Device Trust is only available in the top-level frame.',
      ));
    }

    return waitForDeviceTrustApi(deviceChallenge)
      .then((deviceTrust) => {
        const signer = deviceTrust === FAKE_DEVICE_TRUST_API ? 'FAKE (fabricated)' : 'REAL (Chrome)';
        trace(`calling getAttestation, signer ${signer}, timeout ${ATTESTATION_TIMEOUT_MS}ms`,
          { challenge });
        const attestationStartedAt = Date.now();
        // TEMP(OKTA-1322907): trace the shape of the challenge passed to getAttestation. Remove before merge.
        trace('getAttestation challenge shape', {
          type: typeof challenge,
          length: challenge?.length,
          first: challenge?.[0],
          last: challenge?.[challenge.length - 1],
        });
        return withAttestationTimeout(Promise.resolve(deviceTrust.getAttestation(challenge)))
          .then((result) => {
            trace(`getAttestation resolved after ${Date.now() - attestationStartedAt}ms, signer ${signer}`,
              describeValue(result));
            return result;
          }, (error) => {
            trace(`getAttestation rejected after ${Date.now() - attestationStartedAt}ms, signer ${signer}`, error);
            throw error;
          });
      })
      .then(toAttestationString);
  },

  // Runs the whole challenge flow. Never rejects: Chrome DTC is best effort, as on desktop, so a failure
  // must not block sign-in. The caller keeps the device-challenge-poll running regardless of the outcome.
  runChallenge: (challengeUrl: string, deviceChallenge?: ChromeDtcDeviceChallenge): Promise<void> => {
    traceStartedAt = Date.now();
    currentRunTrace = []; // TEMP(OKTA-1322907): trace upload, remove before merge.
    const traceWindow = window as DeviceTrustWindow;
    trace('runChallenge started', {
      challengeUrl,
      userAgent: window.navigator.userAgent,
      macOSJsAttestationEnabled: deviceChallenge?.macOSJsAttestationEnabled,
      usesFakeSigner: usesFakeSigner(deviceChallenge),
      isJsAttestationPlatform: DeviceTrust.isJsAttestationPlatform(deviceChallenge),
      isTopLevelFrame: DeviceTrust.isTopLevelFrame(),
      deviceTrustApiPresent: typeof traceWindow.chrome?.enterprise?.deviceTrust?.getAttestation === 'function',
    });
    return fetchChallenge(challengeUrl)
    .then(({ challenge, challengeResponseUrl }) => {
      if (!challenge) {
        logFailure('challenge request', new DeviceTrustClientError(
          CHALLENGE_UNAVAILABLE_ERROR_CODE,
          'The Device Trust challenge response did not include a challenge.',
        ));
        return sendChallengeResponse(challengeResponseUrl);
      }
      return DeviceTrust.getAttestation(challenge, deviceChallenge)
        .then(
          (attestation) => {
            const header = toChallengeResponseHeader(attestation);
            trace(header === attestation
              ? 'attestation already has the {"challengeResponse": ...} envelope; sending it unchanged.'
              : 'wrapped the bare attestation as {"challengeResponse": "<attestation>"}.');
            return sendChallengeResponse(challengeResponseUrl, header);
          },
          (error) => {
            logFailure('attestation', error);
            return sendChallengeResponse(challengeResponseUrl);
          },
        );
    })
    .then(() => {
      trace('runChallenge finished; device-challenge-poll continues.');
    })
    .catch((error) => {
      logFailure('challenge', error);
      trace('runChallenge finished with an error; device-challenge-poll continues.');
    })
    // TEMP(OKTA-1322907): send this run's trace to okta-core for Splunk, remove before merge.
    .then(() => uploadTrace(challengeUrl));
  },
};

export default DeviceTrust;
