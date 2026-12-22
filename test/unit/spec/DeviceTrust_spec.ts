import BrowserFeatures from 'util/BrowserFeatures';
import { setTraceUploadEnabled } from 'util/ChromeDtcTraceUploader';
import DeviceTrust, { toChallengeResponseHeader, toTraceUrl, withJsAttestationMode } from 'util/DeviceTrust';
import Logger from 'util/Logger';

type TestWindow = Window & {
  chrome?: {
    enterprise?: {
      deviceTrust?: {
        getAttestation: (challengeRequest: string) => Promise<unknown>;
      };
    };
  };
};

describe('util/DeviceTrust', () => {
  const testWindow = window as TestWindow;
  let originalChrome: TestWindow['chrome'];

  beforeEach(() => {
    originalChrome = testWindow.chrome;
  });

  afterEach(() => {
    if (originalChrome) {
      testWindow.chrome = originalChrome;
    } else {
      delete testWindow.chrome;
    }
    jest.useRealTimers();
  });

  it('calls the Chromium enterprise Device Trust API', async () => {
    const getAttestation = jest.fn().mockResolvedValue('challenge_response');
    testWindow.chrome = {
      enterprise: {
        deviceTrust: { getAttestation },
      },
    };

    await expect(DeviceTrust.getAttestation('challenge_request'))
      .resolves.toBe('challenge_response');
    expect(getAttestation).toHaveBeenCalledWith('challenge_request');
  });

  it('waits for the Device Trust API to become available', async () => {
    jest.useFakeTimers();
    testWindow.chrome = undefined;

    const request = DeviceTrust.getAttestation('challenge_request');
    const getAttestation = jest.fn().mockResolvedValue('challenge_response');
    testWindow.chrome = {
      enterprise: {
        deviceTrust: { getAttestation },
      },
    };

    expect(getAttestation).not.toHaveBeenCalled();
    jest.advanceTimersByTime(50);

    await expect(request).resolves.toBe('challenge_response');
    expect(getAttestation).toHaveBeenCalledWith('challenge_request');
  });

  it('traces with a timestamp when the API appears', async () => {
    jest.useFakeTimers();
    testWindow.chrome = undefined;
    const consoleInfo = jest.spyOn(window.console, 'info').mockImplementation(() => undefined);

    const request = DeviceTrust.getAttestation('challenge_request');
    jest.advanceTimersByTime(50);
    const getAttestation = jest.fn().mockResolvedValue('challenge_response');
    testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
    jest.advanceTimersByTime(50);
    await expect(request).resolves.toBe('challenge_response');

    const appeared = consoleInfo.mock.calls
      .map(([line]) => line as string)
      .filter((line) => line.includes('appeared after'));
    expect(appeared).toEqual([
      expect.stringMatching(/^\[Chrome DTC trace\] \S+ \+\d+ms chrome\.enterprise\.deviceTrust appeared after \d+ms\.$/),
    ]);
    const at = appeared[0].split(' ')[3];
    expect(new Date(at).toISOString()).toBe(at);
    consoleInfo.mockRestore();
  });

  it('rejects when the API is unavailable after the discovery deadline', async () => {
    jest.useFakeTimers();
    testWindow.chrome = undefined;

    const request = DeviceTrust.getAttestation('challenge_request');
    const assertion = expect(request).rejects.toMatchObject({
      code: 'API_UNAVAILABLE',
      message: 'Timed out waiting for the Chrome Device Trust API.',
    });

    jest.advanceTimersByTime(5000);
    await assertion;
  });

  it('rejects immediately with an actionable error inside an iframe', async () => {
    const getAttestation = jest.fn().mockResolvedValue('challenge_response');
    testWindow.chrome = {
      enterprise: {
        deviceTrust: { getAttestation },
      },
    };
    spyOn(DeviceTrust, 'isTopLevelFrame').and.returnValue(false);

    const request = DeviceTrust.getAttestation('challenge_request');

    await expect(request).rejects.toMatchObject({
      code: 'UNSUPPORTED_FRAME',
      message: 'Chrome Device Trust is only available in the top-level frame.',
    });
    expect(getAttestation).not.toHaveBeenCalled();
  });

  it('rejects when the browser never settles the attestation', async () => {
    let timeoutMs: number | undefined;
    const getAttestation = jest.fn().mockReturnValue(new Promise(() => {}));
    testWindow.chrome = {
      enterprise: {
        deviceTrust: { getAttestation },
      },
    };
    jest.spyOn(window, 'setTimeout').mockImplementation(((handler: TimerHandler, timeout?: number) => {
      timeoutMs = timeout;
      if (typeof handler === 'function') {
        handler();
      }
      return 1;
    }) as typeof window.setTimeout);

    const request = DeviceTrust.getAttestation('challenge_request');
    await expect(request).rejects.toMatchObject({
      code: 'ATTESTATION_TIMEOUT',
      message: 'The Chrome Device Trust API did not return a challenge response in time.',
    });
    expect(timeoutMs).toBe(15000);
  });

  it('serializes an object result so the server receives the same shape', async () => {
    spyOn(Logger, 'warn');
    testWindow.chrome = {
      enterprise: {
        deviceTrust: {
          getAttestation: () => Promise.resolve({ challengeResponse: 'signed' }),
        },
      },
    };

    await expect(DeviceTrust.getAttestation('challenge_request'))
      .resolves.toBe('{"challengeResponse":"signed"}');
    expect(Logger.warn).toHaveBeenCalledWith(
      'The Chrome Device Trust API returned an object instead of a string.'
    );
  });

  it('rejects an empty challenge response instead of submitting it', async () => {
    testWindow.chrome = {
      enterprise: {
        deviceTrust: {
          getAttestation: () => Promise.resolve(''),
        },
      },
    };

    await expect(DeviceTrust.getAttestation('challenge_request')).rejects.toMatchObject({
      code: 'EMPTY_RESULT',
      message: 'The Chrome Device Trust API returned no challenge response.',
    });
  });

  it('serializes an object without assuming its browser-owned shape', async () => {
    spyOn(Logger, 'warn');
    testWindow.chrome = {
      enterprise: {
        deviceTrust: {
          getAttestation: () => Promise.resolve({ errorCode: 'JS_BRIDGE_ERROR' }),
        },
      },
    };

    await expect(DeviceTrust.getAttestation('challenge_request'))
      .resolves.toBe('{"errorCode":"JS_BRIDGE_ERROR"}');
    expect(Logger.warn).toHaveBeenCalledWith(
      'The Chrome Device Trust API returned an object instead of a string.'
    );
  });

  it('rejects a primitive challenge response', async () => {
    testWindow.chrome = {
      enterprise: {
        deviceTrust: {
          getAttestation: () => Promise.resolve(42),
        },
      },
    };

    await expect(DeviceTrust.getAttestation('challenge_request')).rejects.toMatchObject({
      code: 'INVALID_RESULT',
      message: 'The Chrome Device Trust API returned an invalid challenge response.',
    });
  });

  it('rejects a null challenge response', async () => {
    testWindow.chrome = {
      enterprise: {
        deviceTrust: {
          getAttestation: () => Promise.resolve(null),
        },
      },
    };

    await expect(DeviceTrust.getAttestation('challenge_request')).rejects.toMatchObject({
      code: 'EMPTY_RESULT',
      message: 'The Chrome Device Trust API returned no challenge response.',
    });
  });

  it('converts a synchronous browser API exception into a rejection', async () => {
    const error = new Error('Browser call failed.');
    testWindow.chrome = {
      enterprise: {
        deviceTrust: {
          getAttestation: () => {
            throw error;
          },
        },
      },
    };

    await expect(DeviceTrust.getAttestation('challenge_request')).rejects.toBe(error);
  });
  describe('toChallengeResponseHeader', () => {
    it('wraps a bare signed response in the envelope the backend reads', () => {
      expect(toChallengeResponseHeader('c2lnbmVk')).toBe('{"challengeResponse":"c2lnbmVk"}');
    });

    it('passes an attestation that is already an envelope through unchanged', () => {
      expect(toChallengeResponseHeader('{"challengeResponse":"c2lnbmVk"}'))
        .toBe('{"challengeResponse":"c2lnbmVk"}');
    });

    it('wraps JSON that is not an envelope', () => {
      expect(toChallengeResponseHeader('{"errorCode":"JS_BRIDGE_ERROR"}'))
        .toBe(JSON.stringify({ challengeResponse: '{"errorCode":"JS_BRIDGE_ERROR"}' }));
    });
  });

  describe('isJsAttestationPlatform', () => {
    it('is true on iOS', () => {
      spyOn(BrowserFeatures, 'isIOS').and.returnValue(true);
      expect(DeviceTrust.isJsAttestationPlatform()).toBe(true);
    });

    it('is false on other platforms', () => {
      spyOn(BrowserFeatures, 'isIOS').and.returnValue(false);
      expect(DeviceTrust.isJsAttestationPlatform()).toBe(false);
    });
  });

  describe('withJsAttestationMode', () => {
    it('adds attestationMode=js to a challenge URL that already has query parameters', () => {
      expect(withJsAttestationMode('https://acme.okta.com/idp/device/dic123/challenge?transactionHandle=dit456'))
        .toBe('https://acme.okta.com/idp/device/dic123/challenge?transactionHandle=dit456&attestationMode=js');
    });

    it('adds attestationMode=js to a challenge URL without query parameters', () => {
      expect(withJsAttestationMode('https://acme.okta.com/idp/device/dic123/challenge'))
        .toBe('https://acme.okta.com/idp/device/dic123/challenge?attestationMode=js');
    });

    it('does not duplicate attestationMode when the URL already has it', () => {
      expect(withJsAttestationMode('https://acme.okta.com/challenge?attestationMode=redirect'))
        .toBe('https://acme.okta.com/challenge?attestationMode=js');
    });
  });

  describe('runChallenge', () => {
    const challengeUrl = 'https://acme.okta.com/idp/device/dic123/challenge?transactionHandle=dit456';
    const challengeResponseUrl = 'https://acme.okta.com/idp/device/dic123/challenge-response?transactionHandle=dit456';
    const traceUrl = 'https://acme.okta.com/idp/device/dic123/challenge-trace?transactionHandle=dit456';
    const testGlobal = globalThis as unknown as { fetch?: typeof fetch };
    let originalFetch: typeof fetch | undefined;
    let fetchMock: jest.Mock;

    const jsonResponse = (status: number, body?: unknown) => ({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    });

    beforeEach(() => {
      originalFetch = testGlobal.fetch;
      fetchMock = jest.fn();
      testGlobal.fetch = fetchMock as unknown as typeof fetch;
      spyOn(Logger, 'error');
    });

    afterEach(() => {
      testGlobal.fetch = originalFetch;
      setTraceUploadEnabled(false);
    });

    it('fetches the challenge, attests it and sends the signed response in the challenge-response header', async () => {
      const getAttestation = jest.fn().mockResolvedValue('c2lnbmVk');
      testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
      fetchMock
        .mockResolvedValueOnce(jsonResponse(200, { challenge: 'Y2hhbGxlbmdl', challengeResponseUrl }))
        .mockResolvedValueOnce(jsonResponse(200));

      await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();

      expect(fetchMock).toHaveBeenNthCalledWith(1, `${challengeUrl}&attestationMode=js`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      expect(getAttestation).toHaveBeenCalledWith('{"challenge":"Y2hhbGxlbmdl"}');
      expect(fetchMock).toHaveBeenNthCalledWith(2, challengeResponseUrl, {
        method: 'GET',
        headers: { 'x-verified-access-challenge-response': '{"challengeResponse":"c2lnbmVk"}' },
      });
      expect(Logger.error).not.toHaveBeenCalled();
    });

    it('parses a challenge body sent as a JSON-encoded string, as the backend sends it', async () => {
      const getAttestation = jest.fn().mockResolvedValue('c2lnbmVk');
      testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
      fetchMock
        .mockResolvedValueOnce(jsonResponse(200, JSON.stringify({ challengeResponseUrl, challenge: 'Y2hhbGxlbmdl' })))
        .mockResolvedValueOnce(jsonResponse(200));

      await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();

      expect(getAttestation).toHaveBeenCalledWith('{"challenge":"Y2hhbGxlbmdl"}');
      expect(fetchMock).toHaveBeenNthCalledWith(2, challengeResponseUrl, {
        method: 'GET',
        headers: { 'x-verified-access-challenge-response': '{"challengeResponse":"c2lnbmVk"}' },
      });
      expect(Logger.error).not.toHaveBeenCalled();
    });

    it('stops without attesting when the challenge body is a string that is not JSON', async () => {
      const getAttestation = jest.fn();
      testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
      fetchMock.mockResolvedValueOnce(jsonResponse(200, 'not json'));

      await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(getAttestation).not.toHaveBeenCalled();
      expect(Logger.error).toHaveBeenCalled();
    });

    it('reports a failed attestation by calling challenge-response without the header', async () => {
      const getAttestation = jest.fn().mockRejectedValue(Object.assign(new Error('refused'), { code: 'URL_NOT_ALLOWED' }));
      testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
      fetchMock
        .mockResolvedValueOnce(jsonResponse(200, { challenge: 'Y2hhbGxlbmdl', challengeResponseUrl }))
        .mockResolvedValueOnce(jsonResponse(400));

      await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenNthCalledWith(2, challengeResponseUrl, { method: 'GET', headers: {} });
      expect(Logger.error).toHaveBeenCalled();
    });

    it('reports a missing challenge by calling challenge-response without the header', async () => {
      const getAttestation = jest.fn();
      testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
      fetchMock
        .mockResolvedValueOnce(jsonResponse(200, { challenge: '', challengeResponseUrl }))
        .mockResolvedValueOnce(jsonResponse(400));

      await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();

      expect(getAttestation).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenNthCalledWith(2, challengeResponseUrl, { method: 'GET', headers: {} });
    });

    it('stops without attesting when the challenge request fails', async () => {
      const getAttestation = jest.fn();
      testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
      fetchMock.mockResolvedValueOnce(jsonResponse(502));

      await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(getAttestation).not.toHaveBeenCalled();
      expect(Logger.error).toHaveBeenCalled();
    });

    it('never rejects, even when the network fails', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

      await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();
      expect(Logger.error).toHaveBeenCalled();
    });

    describe('trace upload', () => {
      // Routes the trace POSTs apart from the challenge flow's own requests.
      const mockFlow = (traceUpload: () => Promise<unknown>, ...flowResponses: unknown[]) => {
        const responses = [...flowResponses];
        fetchMock.mockImplementation((url: string) => (url === traceUrl
          ? traceUpload()
          : Promise.resolve(responses.shift())));
      };
      const uploadedEntries = () => fetchMock.mock.calls
        .filter(([url]) => url === traceUrl)
        .map(([, options]) => {
          expect(options).toEqual({
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: expect.any(String),
            keepalive: true,
          });
          const entries = JSON.parse(options.body);
          expect(entries).toHaveLength(1);
          return entries[0];
        });

      it('does not upload the trace by default', async () => {
        mockFlow(() => Promise.resolve(jsonResponse(204)), jsonResponse(502));

        await DeviceTrust.runChallenge(challengeUrl);

        expect(uploadedEntries()).toHaveLength(0);
      });

      it('uploads each entry as it is traced when enabled, with long values shortened', async () => {
        setTraceUploadEnabled(true);
        const longAttestation = 'a'.repeat(2000);
        const getAttestation = jest.fn().mockResolvedValue(longAttestation);
        testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
        mockFlow(
          () => Promise.resolve(jsonResponse(204)),
          jsonResponse(200, { challenge: 'Y2hhbGxlbmdl', challengeResponseUrl }),
          jsonResponse(200),
        );

        await DeviceTrust.runChallenge(challengeUrl);

        const entries = uploadedEntries();
        expect(entries.length).toBeGreaterThan(2);
        expect(entries[0].message).toBe('runChallenge started');
        expect(entries[entries.length - 1].message).toBe('runChallenge finished; device-challenge-poll continues.');
        const bodies = JSON.stringify(entries);
        expect(bodies).not.toContain(longAttestation);
        expect(bodies).toContain('...[2000 chars]');
        // The trace entry is uploaded before the challenge request it describes is sent.
        expect(fetchMock.mock.calls[0][0]).toBe(traceUrl);
      });

      it('serializes errors in uploaded entries', async () => {
        setTraceUploadEnabled(true);
        mockFlow(() => Promise.resolve(jsonResponse(204)), jsonResponse(502));

        await DeviceTrust.runChallenge(challengeUrl);

        const failure = uploadedEntries().find(({ message }) => message.startsWith('FAILED at challenge'));
        expect(failure.details).toEqual({
          name: 'DeviceTrustClientError',
          message: 'The Device Trust challenge request failed with status 502.',
          code: expect.any(String),
        });
      });

      it('does not block the flow when uploads fail', async () => {
        setTraceUploadEnabled(true);
        const getAttestation = jest.fn().mockResolvedValue('c2lnbmVk');
        testWindow.chrome = { enterprise: { deviceTrust: { getAttestation } } };
        mockFlow(
          () => Promise.reject(new TypeError('Failed to fetch')),
          jsonResponse(200, { challenge: 'Y2hhbGxlbmdl', challengeResponseUrl }),
          jsonResponse(200),
        );

        await expect(DeviceTrust.runChallenge(challengeUrl)).resolves.toBeUndefined();

        expect(uploadedEntries().length).toBeGreaterThan(0);
        expect(fetchMock).toHaveBeenCalledWith(challengeResponseUrl, {
          method: 'GET',
          headers: { 'x-verified-access-challenge-response': '{"challengeResponse":"c2lnbmVk"}' },
        });
        expect(Logger.error).not.toHaveBeenCalled();
      });

      it('stops uploading once runChallenge has finished', async () => {
        setTraceUploadEnabled(true);
        mockFlow(() => Promise.resolve(jsonResponse(204)), jsonResponse(502));
        await DeviceTrust.runChallenge(challengeUrl);
        fetchMock.mockClear();

        testWindow.chrome = { enterprise: { deviceTrust: { getAttestation: jest.fn().mockResolvedValue('x') } } };
        await DeviceTrust.getAttestation('{"challenge":"Y2hhbGxlbmdl"}');

        expect(uploadedEntries()).toHaveLength(0);
      });
    });
  });

  describe('toTraceUrl', () => {
    it('points at challenge-trace and drops attestationMode', () => {
      expect(toTraceUrl('https://acme.okta.com/idp/device/dic123/challenge?transactionHandle=dit456&attestationMode=js'))
        .toBe('https://acme.okta.com/idp/device/dic123/challenge-trace?transactionHandle=dit456');
    });

    it('returns undefined for a URL that is not a challenge URL', () => {
      expect(toTraceUrl('https://acme.okta.com/idp/device/dic123/other')).toBeUndefined();
    });
  });
});
