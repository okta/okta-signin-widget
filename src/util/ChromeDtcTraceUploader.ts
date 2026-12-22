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

// Development tool: sends each Chrome DTC trace entry to the backend's /idp/device/{id}/challenge-trace,
// which logs it (to Splunk) as "Chrome DTC trace, client, ...". Useful on Chrome for iOS, where the
// console is hard to reach.
//
// Off by default. Uploading happens only after setTraceUploadEnabled(true) and once an upload URL is set.
// Uploading is best effort and fire-and-forget: it never throws, never delays the caller, and a failed
// upload is only reported to the console.

export type TraceEntry = { at: string; elapsedMs: number; message: string; details?: unknown };

const TRACE_PREFIX = '[Chrome DTC trace]';
const TRACE_UPLOAD_MAX_STRING_CHARS = 512;

let uploadEnabled = false;
let uploadUrl: string | undefined;

export const setTraceUploadEnabled = (enabled: boolean): void => {
  uploadEnabled = enabled;
};

export const isTraceUploadEnabled = (): boolean => uploadEnabled;

// The URL entries are POSTed to; undefined stops uploading until a new URL is set.
export const setTraceUploadUrl = (url: string | undefined): void => {
  uploadUrl = url;
};

// The uploader reports its own failures to the console only, never to the trace, so it can't loop.
const logUploadFailure = (message: string, details?: unknown): void => {
  /* eslint-disable no-console */
  window.console.info(`${TRACE_PREFIX} upload: ${message}`, details);
  /* eslint-enable no-console */
};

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

// Sends one entry, as a one-element array (the format the backend logs). text/plain keeps the
// cross-origin POST a simple request, so there is no CORS preflight; keepalive lets it finish if the
// page navigates away.
export const uploadTraceEntry = (entry: TraceEntry): void => {
  if (!uploadEnabled || !uploadUrl) {
    return;
  }
  const url = uploadUrl;
  try {
    // eslint-disable-next-line compat/compat
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: toTraceJson([entry]),
      keepalive: true,
    }).then((response) => {
      if (!response?.ok) {
        logUploadFailure(`response status ${response?.status} from ${url}`);
      }
    }, (error) => {
      logUploadFailure(`request to ${url} failed`, error);
    });
  } catch (e) {
    logUploadFailure('failed before sending', e);
  }
};
