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

import { IdxOption } from '@okta/okta-auth-js/types/lib/idx/types/idx-js';
import { IDX_STEP } from 'src/constants';
import { getStubFormBag, getStubTransactionWithNextStep } from 'src/mocks/utils/utils';
import { AuthenticatorButtonListElement, UISchemaElement, WidgetProps } from 'src/types';

import { transformSelectAuthenticatorUnlockVerify } from './transformSelectAuthenticatorUnlockVerify';

// Uses the real ./utils (no mock) so phishing resistant grouping is exercised end to end.
describe('Unlock Verification Authenticator Selector phishing resistant grouping (real utils)', () => {
  const widgetProps = { features: { rememberMe: false } } as unknown as WidgetProps;
  const options = [
    {
      label: 'Email',
      value: [{ name: 'id', value: 'email-id' }],
      relatesTo: { key: 'okta_email', id: 'email-id' },
    },
    {
      label: 'Phone',
      value: [{ name: 'id', value: 'phone-id' }],
      relatesTo: { key: 'phone_number', id: 'phone-id' },
    },
    {
      label: 'Security Key or Biometric Authenticator',
      value: [{ name: 'id', value: 'wa-id' }],
      relatesTo: { key: 'webauthn', id: 'wa-id' },
    },
  ] as unknown as IdxOption[];

  const run = (flagged: string[]): UISchemaElement[] => {
    const transaction = getStubTransactionWithNextStep();
    const formBag = getStubFormBag();
    formBag.uischema.elements = [];
    transaction.nextStep = {
      name: IDX_STEP.SELECT_AUTHENTICATOR_UNLOCK,
      inputs: [{ name: 'authenticator', options }],
    };
    transaction.rawIdxState = {
      authenticators: {
        value: [
          { id: 'email-id', key: 'okta_email', methods: [{ type: 'email' }] },
          { id: 'phone-id', key: 'phone_number', methods: [{ type: 'sms' }] },
          {
            id: 'wa-id',
            key: 'webauthn',
            methods: [{ type: 'webauthn' }],
            ...(flagged.length ? { phishingResistantMethods: flagged } : {}),
          },
        ],
      },
    } as unknown as typeof transaction.rawIdxState;

    return transformSelectAuthenticatorUnlockVerify({
      transaction,
      formBag,
      widgetProps,
    }).uischema.elements;
  };

  const keysOf = (list: AuthenticatorButtonListElement) => list.options.buttons
    .map((b) => b.options.key);

  it('lists the phishing resistant authenticator first and collapses the rest under More options', () => {
    const elements = run(['webauthn']);

    const firstList = elements.find(
      ({ type }) => type === 'AuthenticatorButtonList',
    ) as AuthenticatorButtonListElement;
    expect(keysOf(firstList)).toEqual(['webauthn']);

    const accordion = elements.find(({ type }) => type === 'Accordion') as UISchemaElement & {
      elements: Array<{
        key: string;
        options: { content: { elements: AuthenticatorButtonListElement[] } };
      }>;
    };
    expect(accordion).toBeDefined();
    expect(accordion.elements[0].key).toBe('more-options');
    expect(keysOf(accordion.elements[0].options.content.elements[0]))
      .toEqual(['okta_email', 'phone_number']);
  });

  it('keeps a flat list when the backend sends no phishingResistantMethods', () => {
    const elements = run([]);

    expect(elements.find(({ type }) => type === 'Accordion')).toBeUndefined();
    const list = elements.find(
      ({ type }) => type === 'AuthenticatorButtonList',
    ) as AuthenticatorButtonListElement;
    expect(keysOf(list)).toEqual(['okta_email', 'phone_number', 'webauthn']);
  });
});
