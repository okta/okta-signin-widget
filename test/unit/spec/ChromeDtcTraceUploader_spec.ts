import {
  isTraceUploadEnabled,
  setTraceUploadEnabled,
  setTraceUploadUrl,
  uploadTraceEntry,
} from 'util/ChromeDtcTraceUploader';

describe('util/ChromeDtcTraceUploader', () => {
  const traceUrl = 'https://acme.okta.com/idp/device/dic123/challenge-trace?transactionHandle=dit456';
  const entry = { at: '2026-12-22T00:00:00.000Z', elapsedMs: 5, message: 'hello', details: { a: 1 } };
  const testGlobal = globalThis as unknown as { fetch?: typeof fetch };
  let originalFetch: typeof fetch | undefined;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    originalFetch = testGlobal.fetch;
    fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 204 });
    testGlobal.fetch = fetchMock as unknown as typeof fetch;
    spyOn(window.console, 'info');
  });

  afterEach(() => {
    testGlobal.fetch = originalFetch;
    setTraceUploadEnabled(false);
    setTraceUploadUrl(undefined);
  });

  it('is disabled by default', () => {
    setTraceUploadUrl(traceUrl);
    expect(isTraceUploadEnabled()).toBe(false);

    uploadTraceEntry(entry);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does nothing without an upload URL', () => {
    setTraceUploadEnabled(true);

    uploadTraceEntry(entry);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POSTs the entry as a one-element array when enabled', () => {
    setTraceUploadEnabled(true);
    setTraceUploadUrl(traceUrl);

    uploadTraceEntry(entry);

    expect(fetchMock).toHaveBeenCalledWith(traceUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify([entry]),
      keepalive: true,
    });
  });

  it('never throws, even when fetch throws or rejects', async () => {
    setTraceUploadEnabled(true);
    setTraceUploadUrl(traceUrl);
    fetchMock.mockImplementationOnce(() => { throw new Error('boom'); });
    expect(() => uploadTraceEntry(entry)).not.toThrow();

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(() => uploadTraceEntry(entry)).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();

    expect(window.console.info).toHaveBeenCalledWith(
      '[Chrome DTC trace] upload: failed before sending', expect.any(Error));
    expect(window.console.info).toHaveBeenCalledWith(
      `[Chrome DTC trace] upload: request to ${traceUrl} failed`, expect.any(TypeError));
  });
});
