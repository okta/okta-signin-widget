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

import { screen, waitFor } from '@testing-library/preact';

import identify from '../../../../playground/mocks/data/idp/idx/identify.json';
import challengePassword from '../../../../playground/mocks/data/idp/idx/authenticator-verification-password.json';
import success from '../../../../playground/mocks/data/idp/idx/success.json';
import { installFakeSentry, setup, uninstallFakeSentry } from './util';

const mockResponses = {
  '/introspect': { data: identify, status: 200 },
  '/idx/identify': { data: challengePassword, status: 200 },
  '/challenge/answer': { data: success, status: 200 },
};

describe('auth-flow tracing', () => {
  const originalCrypto = window.crypto;
  let startTransaction: jest.Mock;

  beforeEach(() => {
    window.sessionStorage.clear();
    // jsdom has no WebCrypto; tracing feature-detects it
    Object.defineProperty(window, 'crypto', {
      configurable: true,
      writable: true,
      // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
      value: { getRandomValues: (arr: Uint8Array) => require('crypto').randomFillSync(arr) },
    });
    const Sentry = installFakeSentry() as ReturnType<typeof installFakeSentry> & {
      startTransaction?: jest.Mock;
    };
    startTransaction = jest.fn(() => ({
      setMetadata: jest.fn(), setHttpStatus: jest.fn(), finish: jest.fn(),
    }));
    Sentry.startTransaction = startTransaction;
  });

  afterEach(() => {
    uninstallFakeSentry();
    Object.defineProperty(window, 'crypto', { configurable: true, writable: true, value: originalCrypto });
  });

  // One full sign-in per file: a completed flow leaves an auth-js transaction that a
  // second render here would resume instead of bootstrapping. Tracing off and
  // sampling are covered in util/sentryAuthTrace.test.ts.
  const signIn = async (widgetOptions: Record<string, unknown>) => {
    const { user } = await setup({ mockResponses, widgetOptions });
    const title = await screen.findByText('Sign In');
    await waitFor(() => expect(title).toHaveFocus());
    await user.type(await screen.findByLabelText(/Username/), 'testuser@okta.com');
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    const passwordTitle = await screen.findByText('Verify with your password');
    await waitFor(() => expect(passwordTitle).toHaveFocus());
    await user.type(await screen.findByLabelText('Password', { selector: 'input' }), 'fake-password');
    await user.click(await screen.findByRole('button', { name: 'Verify' }));
  };

  it('sends one trace per flow: root, steps, then the end-to-end total', async () => {
    await signIn({ tracing: { enabled: true, sampleRate: 1 } });

    await waitFor(() => expect(startTransaction).toHaveBeenCalledTimes(4));
    const contexts = startTransaction.mock.calls.map(([context]) => context);
    expect(contexts.map(({ op, name }) => [op, name])).toEqual([
      ['auth.flow', 'introspect'],
      ['auth.step', 'identify'],
      ['auth.step', 'challenge-authenticator'],
      ['auth.flow.total', 'siw.auth_flow.total'],
    ]);
    expect(new Set(contexts.map(({ traceId }) => traceId)).size).toBe(1);
    expect(contexts[2].tags).toMatchObject({
      factor: 'okta_password', outcome: 'success', isFinal: true,
    });
    // nothing the user typed leaves the browser
    expect(JSON.stringify(contexts)).not.toMatch(/testuser|fake-password|stateHandle/);
  });
});
