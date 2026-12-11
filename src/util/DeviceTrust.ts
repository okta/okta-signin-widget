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

interface DeviceTrustClient {
  isTopLevelFrame(): boolean;
  getAttestation(challenge: string): Promise<string>;
  runChallenge(challengeUrl: string): Promise<void>;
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

// TEMP(OKTA-1322907): Chrome on macOS does not expose chrome.enterprise.deviceTrust, so fabricate an
// attestation there to exercise the widget <-> backend round trip from a laptop. The value is not signed
// by Chrome, so Google Verified Access rejects it. Revert before merge.
const FAKE_MAC_DEVICE_TRUST_API: DeviceTrustApi = {
  getAttestation: (challenge: string): Promise<string> => {
    Logger.warn('Using a fabricated Chrome Device Trust attestation (macOS local testing only).');
    return Promise.resolve(window.btoa(JSON.stringify({
      fabricated: true,
      challenge,
      timestamp: new Date().toISOString(),
    })));
  },
};

// Chromium installs the page API asynchronously after the main frame becomes available.
// Bound discovery so a missing browser integration still fails promptly.
const waitForDeviceTrustApi = (): Promise<DeviceTrustApi> => {
  const deviceTrust = getDeviceTrustApi();
  if (deviceTrust) {
    return Promise.resolve(deviceTrust);
  }
  if (BrowserFeatures.isMac()) {
    return Promise.resolve(FAKE_MAC_DEVICE_TRUST_API);
  }

  return new Promise((resolve, reject) => {
    let pollTimer = 0;
    const timeoutTimer = window.setTimeout(() => {
      window.clearTimeout(pollTimer);
      reject(new DeviceTrustClientError(
        API_UNAVAILABLE_ERROR_CODE,
        'Timed out waiting for the Chrome Device Trust API.',
      ));
    }, API_DISCOVERY_TIMEOUT_MS);

    const checkForApi = () => {
      const availableApi = getDeviceTrustApi();
      if (availableApi) {
        window.clearTimeout(timeoutTimer);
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
  if (typeof json !== 'string') {
    return json as Partial<DeviceTrustChallenge> | null;
  }
  try {
    return JSON.parse(json) as Partial<DeviceTrustChallenge> | null;
  } catch (e) {
    throw new DeviceTrustClientError(
      CHALLENGE_UNAVAILABLE_ERROR_CODE,
      'The Device Trust challenge response was not valid JSON.',
    );
  }
};

// Only reached on Chrome for iOS, which supports fetch.
// eslint-disable-next-line compat/compat
const fetchChallenge = (challengeUrl: string): Promise<DeviceTrustChallenge> => fetch(challengeUrl, {
  method: 'GET',
  headers: { Accept: 'application/json' },
})
  .then((response) => {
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
    return { challenge, challengeResponseUrl };
  });

// Send the signed response, or report a failed attempt when there is none. Like a desktop browser that
// sends no response header, a request without the header makes the backend clear the device transaction,
// and the poll continues without Chrome signals.
const sendChallengeResponse = (challengeResponseUrl: string, challengeResponseHeader?: string): Promise<void> => {
  const headers: Record<string, string> = {};
  if (challengeResponseHeader) {
    headers[CHALLENGE_RESPONSE_HEADER_NAME] = challengeResponseHeader;
  }
  // eslint-disable-next-line compat/compat
  return fetch(challengeResponseUrl, { method: 'GET', headers })
    .then(() => undefined);
};

const getErrorCode = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }

  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
};

const logFailure = (step: string, error: unknown): void => {
  Logger.error(`Chrome Device Trust ${step} failed${getErrorCode(error) ? ` (${getErrorCode(error)})` : ''}.`, error);
};

const DeviceTrust: DeviceTrustClient = {
  // Chromium intentionally exposes Device Trust only to the main frame. Check this separately so
  // iframe deployments are logged as such instead of as a transient API availability failure.
  isTopLevelFrame: (): boolean => window.self === window.top,

  getAttestation: (challenge: string): Promise<string> => {
    if (!DeviceTrust.isTopLevelFrame()) {
      return Promise.reject(new DeviceTrustClientError(
        UNSUPPORTED_FRAME_ERROR_CODE,
        'Chrome Device Trust is only available in the top-level frame.',
      ));
    }

    return waitForDeviceTrustApi()
      .then((deviceTrust) => withAttestationTimeout(
        Promise.resolve(deviceTrust.getAttestation(challenge)),
      ))
      .then(toAttestationString);
  },

  // Runs the whole challenge flow. Never rejects: Chrome DTC is best effort, as on desktop, so a failure
  // must not block sign-in. The caller keeps the device-challenge-poll running regardless of the outcome.
  runChallenge: (challengeUrl: string): Promise<void> => fetchChallenge(challengeUrl)
    .then(({ challenge, challengeResponseUrl }) => {
      if (!challenge) {
        logFailure('challenge request', new DeviceTrustClientError(
          CHALLENGE_UNAVAILABLE_ERROR_CODE,
          'The Device Trust challenge response did not include a challenge.',
        ));
        return sendChallengeResponse(challengeResponseUrl);
      }
      return DeviceTrust.getAttestation(challenge)
        .then(
          (attestation) => sendChallengeResponse(challengeResponseUrl, toChallengeResponseHeader(attestation)),
          (error) => {
            logFailure('attestation', error);
            return sendChallengeResponse(challengeResponseUrl);
          },
        );
    })
    .catch((error) => {
      logFailure('challenge', error);
    }),
};

export default DeviceTrust;
