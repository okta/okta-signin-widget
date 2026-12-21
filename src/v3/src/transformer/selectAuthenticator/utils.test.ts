/*
 * Copyright (c) 2022-present, Okta, Inc. and/or its affiliates. All rights reserved.
 * The Okta software accompanied by this notice is provided pursuant to the Apache License, Version 2.0 (the "License.")
 *
 * You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0.
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *
 * See the License for the specific language governing permissions and limitations under the License.
 */

import { Input } from '@okta/okta-auth-js';
import { IdxAuthenticator, IdxOption } from '@okta/okta-auth-js/types/lib/idx/types/idx-js';
import { AUTHENTICATOR_ENROLLMENT_DESCR_KEY_MAP, AUTHENTICATOR_KEY, IDX_STEP } from 'src/constants';
import { AuthenticatorButtonElement, ButtonType } from 'src/types';
import TimeUtil from 'util/TimeUtil';

import {
  AuthenticatorGroup,
  getAppAuthenticatorMethodButtonElements,
  getAuthenticatorEnrollButtonElements,
  getAuthenticatorVerifyButtonElements,
  getAuthenticatorVerifyListElements,
  isAuthenticatorButtonInGracePeriod,
  isOnlyPushWithAutoChallenge,
  normalizeAuthenticatorGroups,
  partitionGroupedEnrollButtons,
} from './utils';

describe('Select Authenticator Utility Tests', () => {
  const stepName = IDX_STEP.SELECT_AUTHENTICATOR_AUTHENTICATE;
  describe('getAppAuthenticatorMethodButtonElements Tests', () => {
    it('should return an empty array when an empty array of options is provided', () => {
      expect(getAppAuthenticatorMethodButtonElements({ name: 'authenticator' }, stepName)).toEqual([]);
    });

    describe('phishing resistant flagging', () => {
      const authenticator: Input = {
        name: 'authenticator',
        value: [
          { name: 'id', value: 'okta_verify' },
          {
            name: 'methodType',
            options: [
              { label: 'Push', value: 'push' },
              { label: 'FastPass', value: 'signed_nonce' },
            ] as IdxOption[],
          },
        ],
      };
      const authenticators = [{
        id: 'okta_verify',
        methods: [{ type: 'push' }, { type: 'signed_nonce', phishingResistantCapable: true }],
      }] as unknown as IdxAuthenticator[];

      it('groups FastPass as phishing resistant when deviceKnown', () => {
        const buttons = getAppAuthenticatorMethodButtonElements(
          authenticator, stepName, AUTHENTICATOR_KEY.OV, true, authenticators,
        );
        expect(buttons[0].options.phishingResistant).toBe(true);
        expect(buttons[1].options.phishingResistant).toBeUndefined();
        const [list, accordion] = getAuthenticatorVerifyListElements(buttons);
        expect((list as { options: { buttons: unknown[] } }).options.buttons).toHaveLength(1);
        expect(accordion.type).toBe('Accordion');
      });

      it('still flags FastPass when the device is unknown', () => {
        const buttons = getAppAuthenticatorMethodButtonElements(
          authenticator, stepName, AUTHENTICATOR_KEY.OV, false, authenticators,
        );
        // FastPass moves to the end when the device is unknown, but is still grouped
        expect(buttons.find(({ options }) => options.phishingResistant)?.options
          .actionParams?.['authenticator.methodType']).toBe('signed_nonce');
        const elements = getAuthenticatorVerifyListElements(buttons);
        expect(elements).toHaveLength(2);
        const list = elements[0] as { options: { buttons: unknown[] } };
        expect(list.options.buttons).toHaveLength(1);
      });

      it('does not flag methods when authenticator ids do not match', () => {
        const buttons = getAppAuthenticatorMethodButtonElements(
          authenticator, stepName, AUTHENTICATOR_KEY.OV, true,
          [{ ...authenticators[0], id: 'other' }] as unknown as IdxAuthenticator[],
        );
        expect(buttons.some(({ options }) => options.phishingResistant)).toBe(false);
      });
    });

    it('should return formatted Authenticator Option Values '
      + 'when OV methodTypes are provided', () => {
      const options = [
        { label: 'Enter a code', value: 'totp' } as IdxOption,
        { label: 'Get a push notification', value: 'push' } as IdxOption,
      ];
      const authenticator: Input = {
        name: 'authenticator',
        value: [
          { name: 'id', value: 'abcde1234' },
          { name: 'methodType', options },
        ],
      };
      expect(getAppAuthenticatorMethodButtonElements(authenticator, stepName)).toEqual([
        {
          type: 'AuthenticatorButton',
          label: 'oie.okta_verify.label',
          id: 'auth_btn_okta_verify_totp',
          options: {
            key: AUTHENTICATOR_KEY.OV,
            ctaLabel: 'oie.verify.authenticator.button.text',
            includeData: true,
            includeImmutableData: false,
            step: 'select-authenticator-authenticate',
            type: ButtonType.BUTTON,
            actionParams: {
              'authenticator.id': 'abcde1234',
              'authenticator.methodType': options[0].value,
            },
            ariaLabel: 'oie.select.authenticator.okta_verify.totp.label',
            description: options[0].label,
            dataSe: `okta_verify-${options[0].value}`,
            iconName: 'okta_verify_0',
          },
        },
        {
          type: 'AuthenticatorButton',
          label: 'oie.okta_verify.label',
          id: 'auth_btn_okta_verify_push',
          options: {
            key: AUTHENTICATOR_KEY.OV,
            ctaLabel: 'oie.verify.authenticator.button.text',
            includeData: true,
            includeImmutableData: false,
            step: 'select-authenticator-authenticate',
            type: ButtonType.BUTTON,
            actionParams: {
              'authenticator.id': 'abcde1234',
              'authenticator.methodType': options[1].value,
            },
            ariaLabel: 'oie.select.authenticator.okta_verify.push.label',
            description: options[1].label,
            dataSe: `okta_verify-${options[1].value}`,
            iconName: 'okta_verify_1',
          },
        },
      ]);
    });

    it('should return ordered formatted Authenticator Option Values '
      + 'when OV methodTypes contain okta fastpass signed_nonce and deviceKnown=true', () => {
      const options = [
        { label: 'Enter a code', value: 'totp' } as IdxOption,
        { label: 'Get a push notification', value: 'push' } as IdxOption,
        { label: 'Okta Fastpass', value: 'signed_nonce' } as IdxOption,
      ];
      const authenticator: Input = {
        name: 'authenticator',
        value: [
          { name: 'id', value: 'abcde1234' },
          { name: 'methodType', options },
        ],
      };
      expect(getAppAuthenticatorMethodButtonElements(
        authenticator,
        stepName,
        AUTHENTICATOR_KEY.OV,
        true,
      )).toEqual([
        {
          type: 'AuthenticatorButton',
          label: 'oie.okta_verify.label',
          id: 'auth_btn_okta_verify_signed_nonce',
          options: {
            key: AUTHENTICATOR_KEY.OV,
            ctaLabel: 'oie.verify.authenticator.button.text',
            includeData: true,
            includeImmutableData: false,
            step: 'select-authenticator-authenticate',
            type: ButtonType.BUTTON,
            actionParams: {
              'authenticator.id': 'abcde1234',
              'authenticator.methodType': options[2].value,
            },
            ariaLabel: 'oie.select.authenticator.okta_verify.signed_nonce.label',
            description: options[2].label,
            dataSe: `okta_verify-${options[2].value}`,
            iconName: 'okta_verify_2',
          },
        },
        {
          type: 'AuthenticatorButton',
          label: 'oie.okta_verify.label',
          id: 'auth_btn_okta_verify_totp',
          options: {
            key: AUTHENTICATOR_KEY.OV,
            ctaLabel: 'oie.verify.authenticator.button.text',
            includeData: true,
            includeImmutableData: false,
            step: 'select-authenticator-authenticate',
            type: ButtonType.BUTTON,
            actionParams: {
              'authenticator.id': 'abcde1234',
              'authenticator.methodType': options[0].value,
            },
            ariaLabel: 'oie.select.authenticator.okta_verify.totp.label',
            description: options[0].label,
            dataSe: `okta_verify-${options[0].value}`,
            iconName: 'okta_verify_0',
          },
        },
        {
          type: 'AuthenticatorButton',
          label: 'oie.okta_verify.label',
          id: 'auth_btn_okta_verify_push',
          options: {
            key: AUTHENTICATOR_KEY.OV,
            ctaLabel: 'oie.verify.authenticator.button.text',
            includeData: true,
            includeImmutableData: false,
            step: 'select-authenticator-authenticate',
            type: ButtonType.BUTTON,
            actionParams: {
              'authenticator.id': 'abcde1234',
              'authenticator.methodType': options[1].value,
            },
            ariaLabel: 'oie.select.authenticator.okta_verify.push.label',
            description: options[1].label,
            dataSe: `okta_verify-${options[1].value}`,
            iconName: 'okta_verify_1',
          },
        },
      ]);
    });
  });

  describe('isOnlyPushWithAutoChallenge Tests', () => {
    it('should return false when authenticator inputs are not provided', () => {
      expect(isOnlyPushWithAutoChallenge(undefined)).toBe(false);
    });

    it('should return false when authenticator input values do not contain methodType', () => {
      const authenticatorInputs: Input[] = [{ name: 'autoChallenge' }];
      expect(isOnlyPushWithAutoChallenge(authenticatorInputs)).toBe(false);
    });

    it('should return false when authenticator input values do not contain autoChallenge', () => {
      const authenticatorInputs: Input[] = [{ name: 'methodType' }];
      expect(isOnlyPushWithAutoChallenge(authenticatorInputs)).toBe(false);
    });

    it('should return false when authenticator input values contains multiple methodType options', () => {
      const authenticatorInputs: Input[] = [
        {
          name: 'methodType',
          options: [{ label: 'Code', value: 'totp' }, { label: 'Push', value: 'push' }],
        },
        { name: 'autoChallenge' },
      ];
      expect(isOnlyPushWithAutoChallenge(authenticatorInputs)).toBe(false);
    });

    it('should return false when authenticator input values contain only totp methodType', () => {
      const authenticatorInputs: Input[] = [
        {
          name: 'methodType',
          options: [{ label: 'Code', value: 'totp' }],
        },
        { name: 'autoChallenge' },
      ];
      expect(isOnlyPushWithAutoChallenge(authenticatorInputs)).toBe(false);
    });

    it('should return true when authenticator input values contain only "push" methodType '
      + 'and has autoChallenge input', () => {
      const authenticatorInputs: Input[] = [
        {
          name: 'methodType',
          options: [{ label: 'Push', value: 'push' }],
        },
        { name: 'autoChallenge' },
      ];
      expect(isOnlyPushWithAutoChallenge(authenticatorInputs)).toBe(true);
    });
  });

  describe('getAuthenticatorVerifyButtonElements Tests', () => {
    it('should return empty array when no authenticator options are provided', () => {
      expect(getAuthenticatorVerifyButtonElements([], stepName)).toEqual([]);
    });

    it('should return formatted authenticator options when raw options are provided', () => {
      const mockPhoneNumber = '2XXXXXX123';
      const mockNickname = 'ph-nn';
      const mockEmail = 't***r@okta.com';
      const options: IdxOption[] = Object.entries(AUTHENTICATOR_KEY)
        .filter(([, value]) => value !== AUTHENTICATOR_KEY.OV
          && value !== AUTHENTICATOR_KEY.DEFAULT)
        .map(([key]) => {
          const option = {
            label: key,
            value: [{ name: 'methodType', value: AUTHENTICATOR_KEY[key] }],
            relatesTo: {
              id: '',
              type: '',
              methods: [{ type: '' }],
              displayName: 'DisplayName',
              key: AUTHENTICATOR_KEY[key],
              profile: {},
            },
          };
          if (AUTHENTICATOR_KEY[key] === AUTHENTICATOR_KEY.PHONE) {
            option.relatesTo.profile = { phoneNumber: mockPhoneNumber };
            // @ts-expect-error OKTA-661650 nickname missing from IdxAuthenticator
            option.relatesTo.nickname = mockNickname;
          } else if (AUTHENTICATOR_KEY[key] === AUTHENTICATOR_KEY.EMAIL) {
            option.relatesTo.profile = { email: mockEmail };
          }
          return option;
        });
      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues.length).toBe(17);
      options.forEach((option) => {
        const currentOption = authenticatorOptionValues
          .find(({ options: { key: authKey } }) => authKey === option.relatesTo?.key);
        expect(currentOption?.options.key).toBe(option.relatesTo?.key);
        let expectedLabel;
        if (option.relatesTo?.key === AUTHENTICATOR_KEY.CUSTOM_APP) {
          expectedLabel = 'DisplayName';
        } else if (option.relatesTo?.key === AUTHENTICATOR_KEY.WEBAUTHN) {
          expectedLabel = 'DisplayName'; // Custom displayName case
        } else if (option.relatesTo?.key === AUTHENTICATOR_KEY.OV) {
          expectedLabel = 'oie.okta_verify.label';
        } else {
          expectedLabel = option.label;
        }
        expect(currentOption?.label).toBe(expectedLabel);
        expect(currentOption?.options.ctaLabel)
          .toBe('oie.verify.authenticator.button.text');
      });

      options.filter((option) => option.relatesTo?.key === AUTHENTICATOR_KEY.PHONE)
        .forEach((option) => {
          const currentOption = authenticatorOptionValues
            .find(({ options: { key: authKey } }) => authKey === option.relatesTo?.key);
          expect(currentOption?.options.description).toBe(mockPhoneNumber);
          expect(currentOption?.options.nickname).toBe(mockNickname);
        });

      options.filter((option) => option.relatesTo?.key === AUTHENTICATOR_KEY.EMAIL)
        .forEach((option) => {
          const currentOption = authenticatorOptionValues
            .find(({ options: { key: authKey } }) => authKey === option.relatesTo?.key);
          expect(currentOption?.options.description).toBe(mockEmail);
        });
    });

    it('should return authenticator buttons with multiple enrolled phone number security methods with correct description', () => {
      const options: IdxOption[] = [
        { key: AUTHENTICATOR_KEY.PHONE, phoneNumber: '2XXXXXX123' },
        { key: AUTHENTICATOR_KEY.PHONE, phoneNumber: '2XXXXXX321' },
      ]
        .map((obj) => {
          const option = {
            label: obj.key,
            value: [{ name: 'methodType', value: obj.key }],
            relatesTo: {
              id: '',
              type: '',
              methods: [{ type: '' }],
              displayName: '',
              key: obj.key,
              profile: { phoneNumber: obj.phoneNumber },
            },
          };
          return option;
        });
      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      options.forEach((option, index) => {
        const currentOption = authenticatorOptionValues[index];
        expect(currentOption?.options.key).toBe(option.relatesTo?.key);
        expect(currentOption?.label).toBe(option.label);
        expect(currentOption?.options.ctaLabel)
          .toBe('oie.verify.authenticator.button.text');
        expect(currentOption?.options.description).toBe(option.relatesTo?.profile?.phoneNumber);
      });
    });

    it('should return formatted Okta Verify method type options '
      + 'when raw options are provided', () => {
      const options: IdxOption[] = [{
        label: 'Okta Verify',
        value: [
          {
            name: 'methodType',
            options: [
              { label: 'Code', value: 'totp' },
              { label: 'Push', value: 'push' },
            ],
          },
          { name: 'id', value: '1234abc' },
        ],
        relatesTo: {
          id: '',
          type: '',
          methods: [{ type: '' }],
          displayName: '',
          key: AUTHENTICATOR_KEY.OV,
        },
      }];

      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(2);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[0].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[0].options.description).toBe('Code');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.actionParams?.['authenticator.methodType']).toBe('totp');
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[1].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[1].options.description).toBe('Push');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.actionParams?.['authenticator.methodType']).toBe('push');
    });

    it.each([
      ['no custom description is set', undefined, 'oie.nfc_pin.verify.description', false],
      ['a custom description is set', 'Tap your badge', 'Tap your badge', true],
    ])('should use the right NFC description when %s', (_, description, expectedDescription, noTranslate) => {
      const options: IdxOption[] = [{
        label: 'Badge',
        value: [{ name: 'methodType', value: AUTHENTICATOR_KEY.NFC_PIN }],
        relatesTo: {
          id: '',
          type: '',
          methods: [{ type: '' }],
          displayName: 'Badge',
          key: AUTHENTICATOR_KEY.NFC_PIN,
          ...(description !== undefined && { description }),
        },
      }];
      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues.length).toBe(1);
      expect(authenticatorOptionValues[0].label).toBe('Badge');
      expect(authenticatorOptionValues[0].options.description).toBe(expectedDescription);
      expect(authenticatorOptionValues[0].noTranslate).toBe(noTranslate);
    });

    it('should only create one webauthn and custom_app Authenticator buttons when duplicate options exists in IDX response', () => {
      const options: IdxOption[] = [
        { key: AUTHENTICATOR_KEY.WEBAUTHN, id: 'abc123' },
        { key: AUTHENTICATOR_KEY.WEBAUTHN, id: 'abc123' },
        { key: AUTHENTICATOR_KEY.CUSTOM_APP, id: '123abc456' },
        { key: AUTHENTICATOR_KEY.CUSTOM_APP, id: '123abc456' },
      ]
        .map((obj) => {
          const option = {
            label: obj.key,
            value: [{ name: 'methodType', value: obj.key }, { name: 'id', value: obj.id }],
            relatesTo: {
              id: '',
              type: '',
              methods: [{ type: '' }],
              displayName: '',
              key: obj.key,
              profile: {},
            },
          };
          return option;
        });
      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues.length).toBe(2);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.WEBAUTHN);
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.CUSTOM_APP);
    });

    it('should set fastpass at beginning of array when deviceKnown = true with multiple OV method types', () => {
      const options: IdxOption[] = [
        {
          label: 'Okta Verify',
          value: [
            {
              name: 'methodType',
              options: [
                { label: 'Code', value: 'totp' },
                { label: 'Push', value: 'push' },
                { label: 'Fastpass', value: 'signed_nonce' },
              ],
            },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.OV,
            // @ts-ignore OKTA-541266 - deviceKnown missing from type
            deviceKnown: true,
          },
        },
        {
          label: AUTHENTICATOR_KEY.PHONE,
          value: [{ name: 'methodType', value: AUTHENTICATOR_KEY.PHONE }],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.PHONE,
            profile: { phoneNumber: '216XXXXX43' },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(4);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[0].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[0].options.description).toBe('Fastpass');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.actionParams?.['authenticator.methodType']).toBe('signed_nonce');
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[1].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[1].options.description).toBe('Code');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.actionParams?.['authenticator.methodType']).toBe('totp');
      expect(authenticatorOptionValues[2].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[2].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[2].options.description).toBe('Push');
      expect(authenticatorOptionValues[2].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[2].options.actionParams?.['authenticator.methodType']).toBe('push');

      expect(authenticatorOptionValues[3].options.key).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[3].label).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[3].options.ctaLabel)
        .toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[3].options.description).toBe('216XXXXX43');
    });

    it('should set fastpass at end of array when deviceKnown is not set with multiple OV method types', () => {
      const options: IdxOption[] = [
        {
          label: 'Okta Verify',
          value: [
            {
              name: 'methodType',
              options: [
                { label: 'Code', value: 'totp' },
                { label: 'Push', value: 'push' },
                { label: 'Fastpass', value: 'signed_nonce' },
              ],
            },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.OV,
          },
        },
        {
          label: AUTHENTICATOR_KEY.PHONE,
          value: [{ name: 'methodType', value: AUTHENTICATOR_KEY.PHONE }],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.PHONE,
            profile: { phoneNumber: '216XXXXX43' },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(4);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[0].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[0].options.description).toBe('Code');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.actionParams?.['authenticator.methodType']).toBe('totp');
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[1].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[1].options.description).toBe('Push');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.actionParams?.['authenticator.methodType']).toBe('push');

      expect(authenticatorOptionValues[2].options.key).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[2].label).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[2].options.ctaLabel)
        .toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[2].options.description).toBe('216XXXXX43');
      expect(authenticatorOptionValues[3].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[3].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[3].options.description).toBe('Fastpass');
      expect(authenticatorOptionValues[3].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[3].options.actionParams?.['authenticator.methodType']).toBe('signed_nonce');
    });

    it('should not reorder OV option when method types are not set in IDX response', () => {
      const options: IdxOption[] = [
        {
          label: 'Okta Verify',
          value: [
            { name: 'id', value: 'abc234' },
            { name: 'methodType', value: 'signed_nonce' },
          ],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.OV,
          },
        },
        {
          label: AUTHENTICATOR_KEY.PHONE,
          value: [{ name: 'methodType', value: AUTHENTICATOR_KEY.PHONE }],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.PHONE,
            profile: { phoneNumber: '216XXXXX43' },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(2);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[0].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.actionParams?.['authenticator.methodType']).toBe('signed_nonce');
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[1].label).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[1].options.ctaLabel)
        .toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.description).toBe('216XXXXX43');
    });

    it('should not reorder OV option when fastpass is not an option', () => {
      const options: IdxOption[] = [
        {
          label: 'Okta Verify',
          value: [
            {
              name: 'methodType',
              options: [
                { label: 'Code', value: 'totp' },
                { label: 'Push', value: 'push' },
              ],
            },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.OV,
          },
        },
        {
          label: AUTHENTICATOR_KEY.PHONE,
          value: [{ name: 'methodType', value: AUTHENTICATOR_KEY.PHONE }],
          relatesTo: {
            id: '',
            type: '',
            methods: [{ type: '' }],
            displayName: '',
            key: AUTHENTICATOR_KEY.PHONE,
            profile: { phoneNumber: '216XXXXX43' },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorVerifyButtonElements(options, stepName);

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(3);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[0].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[0].options.description).toBe('Code');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.actionParams?.['authenticator.methodType']).toBe('totp');
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[1].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[1].options.description).toBe('Push');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.actionParams?.['authenticator.methodType']).toBe('push');

      expect(authenticatorOptionValues[2].options.key).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[2].label).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[2].options.ctaLabel)
        .toBe('oie.verify.authenticator.button.text');
      expect(authenticatorOptionValues[2].options.description).toBe('216XXXXX43');
    });
  });

  describe('getAuthenticatorEnrollButtonElements Tests', () => {
    it('should return empty array when no authenticator options are provided', () => {
      expect(getAuthenticatorEnrollButtonElements([], stepName)).toEqual([]);
    });

    it('should return formatted authenticator options when raw options are provided', () => {
      const mockPhoneNumber = '2XXXXXX123';
      const options: IdxOption[] = Object.entries(AUTHENTICATOR_KEY)
        .filter(([, value]) => value !== AUTHENTICATOR_KEY.OV
          && value !== AUTHENTICATOR_KEY.DEFAULT)
        .map(([key]) => {
          const option = {
            label: key,
            value: [{ name: 'methodType', value: AUTHENTICATOR_KEY[key] }],
            relatesTo: {
              id: '',
              type: '',
              methods: [{ type: '' }],
              displayName: 'DisplayName',
              key: AUTHENTICATOR_KEY[key],
              profile: {},
            },
          };
          if (AUTHENTICATOR_KEY[key] === AUTHENTICATOR_KEY.PHONE) {
            option.relatesTo.profile = { phoneNumber: mockPhoneNumber };
          }
          return option;
        });
      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(options, stepName);

      expect(authenticatorOptionValues.length).toBe(17);
      options.forEach((option) => {
        const currentOption = authenticatorOptionValues
          .find(({ options: { key: authKey } }) => authKey === option.relatesTo?.key);
        expect(currentOption?.options.key).toBe(option.relatesTo?.key);
        let expectedLabel;
        if (option.relatesTo?.key === AUTHENTICATOR_KEY.CUSTOM_APP) {
          expectedLabel = 'DisplayName';
        } else if (option.relatesTo?.key === AUTHENTICATOR_KEY.WEBAUTHN) {
          expectedLabel = 'DisplayName'; // Custom displayName case
        } else if (option.relatesTo?.key === AUTHENTICATOR_KEY.OV) {
          expectedLabel = 'oie.okta_verify.label';
        } else {
          expectedLabel = option.label;
        }
        expect(currentOption?.label).toBe(expectedLabel);
        expect(currentOption?.options.ctaLabel)
          .toBe('oie.enroll.authenticator.button.text');
        const expectedDescription = option.relatesTo?.key === AUTHENTICATOR_KEY.WEBAUTHN
          ? 'oie.webauthn.description'
          : AUTHENTICATOR_ENROLLMENT_DESCR_KEY_MAP[option.relatesTo?.key as string];
        expect(currentOption?.options.description)
          .toBe(expectedDescription);
      });
    });

    it('should format on_prem authenticator option when display name exists', () => {
      const displayName = 'Some Company Name';
      const options: IdxOption[] = [{
        label: 'On Prem',
        value: [{ name: 'methodType', value: AUTHENTICATOR_KEY.ON_PREM }],
        relatesTo: {
          id: '',
          type: '',
          methods: [{ type: '' }],
          displayName,
          key: AUTHENTICATOR_KEY.ON_PREM,
        },
      }];
      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(options, stepName);

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(1);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.ON_PREM);
      expect(authenticatorOptionValues[0].label).toBe('On Prem');
      expect(authenticatorOptionValues[0].options.ctaLabel)
        .toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.description)
        .toBe(AUTHENTICATOR_ENROLLMENT_DESCR_KEY_MAP[AUTHENTICATOR_KEY.ON_PREM]);
    });

    it.each([
      ['no custom description is set', undefined, 'oie.nfc_pin.authenticator.description', false],
      ['a custom description is set', 'Tap your badge', 'Tap your badge', true],
    ])('should use the right NFC description when %s', (_, description, expectedDescription, noTranslate) => {
      const options: IdxOption[] = [{
        label: 'Badge',
        value: [{ name: 'methodType', value: AUTHENTICATOR_KEY.NFC_PIN }],
        relatesTo: {
          id: '',
          type: '',
          methods: [{ type: '' }],
          displayName: 'Badge',
          key: AUTHENTICATOR_KEY.NFC_PIN,
          ...(description !== undefined && { description }),
        },
      }];
      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(options, stepName);

      expect(authenticatorOptionValues.length).toBe(1);
      expect(authenticatorOptionValues[0].label).toBe('Badge');
      expect(authenticatorOptionValues[0].options.description).toBe(expectedDescription);
      expect(authenticatorOptionValues[0].noTranslate).toBe(noTranslate);
    });

    it('should return formatted Okta Verify method type options '
      + 'when raw options are provided', () => {
      const options: IdxOption[] = [{
        label: 'Okta Verify',
        value: [
          {
            name: 'methodType',
            options: [
              { label: 'Code', value: 'totp' },
              { label: 'Push', value: 'push' },
            ],
          },
          { name: 'id', value: '1234abc' },
        ],
        relatesTo: {
          id: '',
          type: '',
          methods: [{ type: '' }],
          displayName: '',
          key: AUTHENTICATOR_KEY.OV,
        },
      }];

      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(options, stepName);

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(2);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.OV);
      expect(authenticatorOptionValues[0].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[0].options.description).toBe('oie.okta_verify.authenticator.description');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.actionParams!['authenticator.methodType']).toBe('totp');
      expect(authenticatorOptionValues[1].label).toBe('oie.okta_verify.label');
      expect(authenticatorOptionValues[1].options.description).toBe('oie.okta_verify.authenticator.description');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.actionParams!['authenticator.methodType']).toBe('push');
    });

    it('propagates OV authenticator groupIds onto every expanded method-type button', () => {
      // Regression: when Okta Verify has multiple method types (push/totp),
      // getAuthenticatorButtonElements splices the group-aware OV button out
      // and replaces it with per-method buttons. Without propagation, those
      // replacement buttons lose their group affiliation and render outside
      // the required group card.
      const options: IdxOption[] = [{
        label: 'Okta Verify',
        value: [
          {
            name: 'methodType',
            options: [
              { label: 'Code', value: 'totp' },
              { label: 'Push', value: 'push' },
            ],
          },
          { name: 'id', value: 'aut-ov' },
        ],
        relatesTo: {
          id: '',
          type: '',
          methods: [{ type: '' }],
          displayName: '',
          key: AUTHENTICATOR_KEY.OV,
          // @ts-expect-error groupIds not yet in IdxAuthenticator SDK type
          groupIds: ['arg-strong', 'arg-recovery'],
        },
      }];

      const buttons = getAuthenticatorEnrollButtonElements(options, stepName);

      expect(buttons.length).toBe(2);
      buttons.forEach((btn) => {
        expect(btn.options.key).toBe(AUTHENTICATOR_KEY.OV);
        expect(btn.options.groupIds).toEqual(['arg-strong', 'arg-recovery']);
      });
    });

    it('does not add a groupIds field to OV method-type buttons when the OV authenticator is ungrouped', () => {
      const options: IdxOption[] = [{
        label: 'Okta Verify',
        value: [
          {
            name: 'methodType',
            options: [
              { label: 'Code', value: 'totp' },
              { label: 'Push', value: 'push' },
            ],
          },
          { name: 'id', value: 'aut-ov' },
        ],
        relatesTo: {
          id: '',
          type: '',
          methods: [{ type: '' }],
          displayName: '',
          key: AUTHENTICATOR_KEY.OV,
        },
      }];

      const buttons = getAuthenticatorEnrollButtonElements(options, stepName);

      expect(buttons.length).toBe(2);
      buttons.forEach((btn) => {
        expect(btn.options.groupIds).toBeUndefined();
      });
    });

    // OKTA-1245836: the authenticator enroll list always uses the "Set up" CTA, matching
    // gen2. Even when an authenticator is already present in authenticatorEnrollments
    // (e.g. email/password enrolled earlier in a registration flow), it must not be
    // labeled "Set up another".
    it('should use the "Set up" CTA for enroll options even when already enrolled', () => {
      const authenticatorEnrollments: IdxAuthenticator[] = [
        {
          id: 'enrolled-email-1',
          type: 'email',
          key: AUTHENTICATOR_KEY.EMAIL,
          methods: [{ type: 'email' }],
          displayName: 'Enrolled email',
        },
      ];
      const options: IdxOption[] = [
        {
          label: 'Password',
          value: [
            { name: 'methodType', value: 'password' },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: 'password',
            methods: [{ type: 'password' }],
            displayName: 'Okta Password',
            key: AUTHENTICATOR_KEY.PASSWORD,
          },
        },
        {
          label: 'Email',
          value: [
            { name: 'methodType', value: 'email' },
            { name: 'id', value: '1235abc' },
          ],
          relatesTo: {
            id: '',
            type: 'email',
            methods: [{ type: 'email' }],
            displayName: 'Okta Email',
            key: AUTHENTICATOR_KEY.EMAIL,
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(
        options, stepName, 'en-us', authenticatorEnrollments,
      );

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(2);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.PASSWORD);
      expect(authenticatorOptionValues[0].label).toBe('Password');
      expect(authenticatorOptionValues[0].options.isAdditionalEnroll).toBeUndefined();
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[0].options.gracePeriodRequiredDescription).toBeNull();
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.EMAIL);
      expect(authenticatorOptionValues[1].label).toBe('Email');
      expect(authenticatorOptionValues[1].options.isAdditionalEnroll).toBeUndefined();
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRequiredDescription).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRemainingSkipsDescription).toBeNull();
    });

    it('Correctly displays options for grace periods with remaining skips', () => {
      const mockDate = jest.spyOn(TimeUtil, 'formatDateToDeviceAssuranceGracePeriodExpiryLocaleString').mockReturnValue('09/27/2035, 06:00 PM EDT');
      const authenticatorEnrollments: IdxAuthenticator[] = [];
      const options: IdxOption[] = [
        {
          label: 'Password',
          value: [
            { name: 'methodType', value: 'password' },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: 'password',
            methods: [{ type: 'password' }],
            displayName: 'Okta Password',
            key: AUTHENTICATOR_KEY.PASSWORD,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              expiry: '2035-09-27 18:00:00.000.',
            },
          },
        },
        {
          label: 'Email',
          value: [
            { name: 'methodType', value: 'email' },
            { name: 'id', value: '1235abc' },
          ],
          relatesTo: {
            id: '',
            type: 'email',
            methods: [{ type: 'email' }],
            displayName: 'Okta Email',
            key: AUTHENTICATOR_KEY.EMAIL,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              remainingSkips: 3,
            },
          },
        },
        {
          label: 'Phone',
          value: [
            { name: 'methodType', value: 'phone' },
            { name: 'id', value: '1236abc' },
          ],
          relatesTo: {
            id: '',
            type: 'phone',
            methods: [{ type: 'phone' }],
            displayName: 'Phone',
            key: AUTHENTICATOR_KEY.PHONE,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              remainingSkips: 1,
            },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(
        options, stepName, ['en-us'], authenticatorEnrollments,
      );

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(3);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.PASSWORD);
      expect(authenticatorOptionValues[0].label).toBe('Password');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.gracePeriodExpiry).toBe('09/27/2035, 06:00 PM EDT');
      expect(authenticatorOptionValues[0].options.gracePeriodRequiredDescription).toBe('oie.enrollment.policy.grace.period.required.in.days');

      // Expired grace period will render without them
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.EMAIL);
      expect(authenticatorOptionValues[1].label).toBe('Email');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRequiredDescription).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRemainingSkipsDescription).toBe('oie.enrollment.policy.grace.period.required.in.number.of.skips');

      expect(authenticatorOptionValues[2].options.key).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[2].label).toBe('Phone');
      expect(authenticatorOptionValues[2].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[2].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRequiredDescription).toBeNull();
      expect(authenticatorOptionValues[2].options.gracePeriodRemainingSkipsDescription).toBe('oie.enrollment.policy.grace.period.required.in.one.skip');
      mockDate.mockRestore();
    });

    it('Correctly displays options for grace periods with invalid remaining skips', () => {
      const mockDate = jest.spyOn(TimeUtil, 'formatDateToDeviceAssuranceGracePeriodExpiryLocaleString').mockReturnValue('09/27/2035, 06:00 PM EDT');
      const authenticatorEnrollments: IdxAuthenticator[] = [];
      const options: IdxOption[] = [
        {
          label: 'Password',
          value: [
            { name: 'methodType', value: 'password' },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: 'password',
            methods: [{ type: 'password' }],
            displayName: 'Okta Password',
            key: AUTHENTICATOR_KEY.PASSWORD,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              expiry: '2035-09-27 18:00:00.000.',
            },
          },
        },
        {
          label: 'Email',
          value: [
            { name: 'methodType', value: 'email' },
            { name: 'id', value: '1235abc' },
          ],
          relatesTo: {
            id: '',
            type: 'email',
            methods: [{ type: 'email' }],
            displayName: 'Okta Email',
            key: AUTHENTICATOR_KEY.EMAIL,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              remainingSkips: 0,
            },
          },
        },
        {
          label: 'Phone',
          value: [
            { name: 'methodType', value: 'phone' },
            { name: 'id', value: '1236abc' },
          ],
          relatesTo: {
            id: '',
            type: 'phone',
            methods: [{ type: 'phone' }],
            displayName: 'Phone',
            key: AUTHENTICATOR_KEY.PHONE,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              remainingSkips: undefined,
            },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(
        options, stepName, ['en-us'], authenticatorEnrollments,
      );

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(3);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.PASSWORD);
      expect(authenticatorOptionValues[0].label).toBe('Password');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.gracePeriodExpiry).toBe('09/27/2035, 06:00 PM EDT');
      expect(authenticatorOptionValues[0].options.gracePeriodRequiredDescription).toBe('oie.enrollment.policy.grace.period.required.in.days');

      // Expired grace period will render without them
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.EMAIL);
      expect(authenticatorOptionValues[1].label).toBe('Email');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRequiredDescription).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRemainingSkipsDescription).toBeNull();

      expect(authenticatorOptionValues[2].options.key).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[2].label).toBe('Phone');
      expect(authenticatorOptionValues[2].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[2].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRequiredDescription).toBeNull();
      expect(authenticatorOptionValues[2].options.gracePeriodRemainingSkipsDescription).toBeNull();
      mockDate.mockRestore();
    });

    it('Correctly displays options for grace periods', () => {
      const mockDate = jest.spyOn(TimeUtil, 'formatDateToDeviceAssuranceGracePeriodExpiryLocaleString').mockReturnValue('09/27/2035, 06:00 PM EDT');
      const authenticatorEnrollments: IdxAuthenticator[] = [];
      const options: IdxOption[] = [
        {
          label: 'Password',
          value: [
            { name: 'methodType', value: 'password' },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: 'password',
            methods: [{ type: 'password' }],
            displayName: 'Okta Password',
            key: AUTHENTICATOR_KEY.PASSWORD,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              expiry: '2035-09-27 18:00:00.000.',
            },
          },
        },
        {
          label: 'Email',
          value: [
            { name: 'methodType', value: 'email' },
            { name: 'id', value: '1235abc' },
          ],
          relatesTo: {
            id: '',
            type: 'email',
            methods: [{ type: 'email' }],
            displayName: 'Okta Email',
            key: AUTHENTICATOR_KEY.EMAIL,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              expiry: '2022-09-27 18:00:00.000.',
            },
          },
        },
        {
          label: 'Phone',
          value: [
            { name: 'methodType', value: 'phone' },
            { name: 'id', value: '1235abc' },
          ],
          relatesTo: {
            id: '',
            type: 'phone',
            methods: [{ type: 'phone' }],
            displayName: 'Phone',
            key: AUTHENTICATOR_KEY.PHONE,
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(
        options, stepName, ['en-us'], authenticatorEnrollments,
      );

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(3);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.PASSWORD);
      expect(authenticatorOptionValues[0].label).toBe('Password');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.gracePeriodExpiry).toBe('09/27/2035, 06:00 PM EDT');
      expect(authenticatorOptionValues[0].options.gracePeriodRequiredDescription).toBe('oie.enrollment.policy.grace.period.required.in.days');

      // Expired grace period will render without them
      expect(authenticatorOptionValues[1].options.key).toBe(AUTHENTICATOR_KEY.EMAIL);
      expect(authenticatorOptionValues[1].label).toBe('Email');
      expect(authenticatorOptionValues[1].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[1].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[1].options.gracePeriodRequiredDescription).toBeNull();

      expect(authenticatorOptionValues[2].options.key).toBe(AUTHENTICATOR_KEY.PHONE);
      expect(authenticatorOptionValues[2].label).toBe('Phone');
      expect(authenticatorOptionValues[2].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[2].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[2].options.gracePeriodRequiredDescription).toBeNull();
      mockDate.mockRestore();
    });

    it('Does not display options when locale not supplied', () => {
      const authenticatorEnrollments: IdxAuthenticator[] = [];
      const options: IdxOption[] = [
        {
          label: 'Password',
          value: [
            { name: 'methodType', value: 'password' },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: 'password',
            methods: [{ type: 'password' }],
            displayName: 'Okta Password',
            key: AUTHENTICATOR_KEY.PASSWORD,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              expiry: '2035-09-27 18:00:00.000.',
            },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(
        options, stepName, 'NOT_REAL', authenticatorEnrollments,
      );

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(1);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.PASSWORD);
      expect(authenticatorOptionValues[0].label).toBe('Password');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[0].options.gracePeriodRequiredDescription).toBeNull();
    });

    it('Does not display options when grace period date badly formatted', () => {
      const authenticatorEnrollments: IdxAuthenticator[] = [];
      const options: IdxOption[] = [
        {
          label: 'Password',
          value: [
            { name: 'methodType', value: 'password' },
            { name: 'id', value: '1234abc' },
          ],
          relatesTo: {
            id: '',
            type: 'password',
            methods: [{ type: 'password' }],
            displayName: 'Okta Password',
            key: AUTHENTICATOR_KEY.PASSWORD,
            gracePeriod: {
              id: 'gpe4hiasrPJX4zwZY123',
              expiry: 'BAD',
            },
          },
        },
      ];

      const authenticatorOptionValues = getAuthenticatorEnrollButtonElements(
        options, stepName, 'en_us', authenticatorEnrollments,
      );

      expect(authenticatorOptionValues).toMatchSnapshot();
      expect(authenticatorOptionValues.length).toBe(1);
      expect(authenticatorOptionValues[0].options.key).toBe(AUTHENTICATOR_KEY.PASSWORD);
      expect(authenticatorOptionValues[0].label).toBe('Password');
      expect(authenticatorOptionValues[0].options.ctaLabel).toBe('oie.enroll.authenticator.button.text');
      expect(authenticatorOptionValues[0].options.gracePeriodExpiry).toBeNull();
      expect(authenticatorOptionValues[0].options.gracePeriodRequiredDescription).toBeNull();
    });
  });

  describe('partitionGroupedEnrollButtons (N-of-M)', () => {
    const makeButton = (
      key: string,
      groupIds: string[] = [],
    ): AuthenticatorButtonElement => ({
      type: 'AuthenticatorButton',
      label: key,
      id: `auth_btn_${key}`,
      options: {
        type: ButtonType.BUTTON,
        key,
        ariaLabel: `Set up ${key}`,
        ctaLabel: 'Set up',
        dataSe: key,
        step: 'select-authenticator-enroll',
        iconName: `${key}_0`,
        includeData: true,
        includeImmutableData: false,
        actionParams: { 'authenticator.id': `id-${key}` },
        groupIds,
      },
    });

    it('emits one card per REQUIRED group with remaining > 0', () => {
      const buttons = [
        makeButton('email', ['arg-recovery']),
        makeButton('phone', ['arg-recovery']),
        makeButton('security_question', ['arg-recovery']),
      ];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-recovery',
        status: 'REQUIRED',
        criteria: [{ type: 'authenticatorCount', count: 1 }],
        remaining: 1,
      }];
      const {
        requiredNow,
        requiredSoon,
        ungrouped,
      } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredNow).toHaveLength(1);
      expect(requiredNow[0]).toMatchObject({
        kind: 'card',
        card: {
          options: {
            remaining: 1,
            groupIndex: 0,
            buttons: expect.any(Array),
          },
        },
      });
      // Card carries all three group members. Asserting via a type-narrowed
      // reference so the .buttons length check is a plain (non-conditional) expect.
      const firstNow = requiredNow[0] as Extract<typeof requiredNow[0], { kind: 'card' }>;
      expect(firstNow.card.options.buttons).toHaveLength(3);
      expect(requiredSoon).toHaveLength(0);
      expect(ungrouped).toHaveLength(0);
    });

    it('renders a group-of-1 as a bare button, not a card', () => {
      const buttons = [makeButton('okta_password', ['arg-required-pw'])];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-required-pw',
        status: 'REQUIRED',
        criteria: [{ type: 'authenticatorCount', count: 1 }],
        remaining: 1,
      }];
      const { requiredNow } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredNow).toHaveLength(1);
      expect(requiredNow[0].kind).toBe('bare');
    });

    it('clamps card.options.remaining to members.length when OAMP filters members out', () => {
      // Two group members present in the button list; group.remaining says 3
      // (IDX policy). The card must render "Choose 2 of:" — the shown count
      // can never exceed what the user can actually pick.
      const buttons = [
        makeButton('email', ['arg-recovery']),
        makeButton('phone', ['arg-recovery']),
      ];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-recovery',
        status: 'REQUIRED',
        criteria: [{ type: 'authenticatorCount', count: 3 }],
        remaining: 3,
      }];
      const { requiredNow } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredNow).toHaveLength(1);
      const card = requiredNow[0] as Extract<typeof requiredNow[0], { kind: 'card' }>;
      expect(card.card.options.remaining).toBe(2);
      expect(card.card.options.buttons).toHaveLength(2);
    });

    const makeOvMethodButton = (
      methodType: string,
      groupIds: string[],
    ): AuthenticatorButtonElement => {
      const btn = makeButton(`okta_verify_${methodType}`, groupIds);
      btn.options.actionParams = {
        'authenticator.id': 'id-okta_verify',
        'authenticator.methodType': methodType,
      };
      return btn;
    };

    it('clamps card.options.remaining to distinct authenticators when OV is split into method buttons', () => {
      const buttons = [
        makeOvMethodButton('push', ['arg-strong']),
        makeOvMethodButton('totp', ['arg-strong']),
        makeButton('webauthn', ['arg-strong']),
      ];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-strong',
        criteria: [{ type: 'authenticatorCount', count: 3 }],
        remaining: 3,
      }];
      const { requiredNow } = partitionGroupedEnrollButtons(buttons, groups);
      const card = requiredNow[0] as Extract<typeof requiredNow[0], { kind: 'card' }>;
      expect(card.card.options.remaining).toBe(2);
      expect(card.card.options.buttons).toHaveLength(3);
    });

    it('keeps a split-OV-only group as a card with remaining clamped to 1', () => {
      const buttons = [
        makeOvMethodButton('push', ['arg-strong']),
        makeOvMethodButton('totp', ['arg-strong']),
      ];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-strong',
        criteria: [{ type: 'authenticatorCount', count: 2 }],
        remaining: 2,
      }];
      const { requiredNow } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredNow).toHaveLength(1);
      const card = requiredNow[0] as Extract<typeof requiredNow[0], { kind: 'card' }>;
      expect(card.kind).toBe('card');
      expect(card.card.options.remaining).toBe(1);
      expect(card.card.options.buttons).toHaveLength(2);
    });

    it('counts authenticator instances that share a key as distinct when clamping', () => {
      const idpA = makeButton('external_idp', ['arg-idp']);
      idpA.options.actionParams = { 'authenticator.id': 'id-idp-a' };
      const idpB = makeButton('external_idp', ['arg-idp']);
      idpB.options.actionParams = { 'authenticator.id': 'id-idp-b' };
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-idp',
        criteria: [{ type: 'authenticatorCount', count: 3 }],
        remaining: 3,
      }];
      const { requiredNow } = partitionGroupedEnrollButtons([idpA, idpB], groups);
      const card = requiredNow[0] as Extract<typeof requiredNow[0], { kind: 'card' }>;
      expect(card.card.options.remaining).toBe(2);
    });

    it('places a group with active BY_SKIP_COUNT grace period in the requiredSoon bucket', () => {
      const buttons = [
        makeButton('email', ['arg-recovery']),
        makeButton('phone', ['arg-recovery']),
      ];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-recovery',
        status: 'REQUIRED',
        criteria: [{ type: 'authenticatorCount', count: 1 }],
        remaining: 1,
        gracePeriod: { gracePeriodType: 'BY_SKIP_COUNT', remainingSkips: 3 },
      }];
      const { requiredNow, requiredSoon } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredNow).toHaveLength(0);
      expect(requiredSoon).toHaveLength(1);
      const firstSoon = requiredSoon[0] as Extract<typeof requiredSoon[0], { kind: 'card' }>;
      expect(firstSoon.card.options.gracePeriodRemainingSkipsDescription)
        .toContain('oie.enrollment.policy.grace.period.required.in.number');
    });

    it('skips satisfied groups entirely (remaining === 0)', () => {
      const buttons = [
        makeButton('phone', ['arg-recovery']),
        makeButton('okta_password', []),
      ];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-recovery',
        status: 'REQUIRED',
        criteria: [{ type: 'authenticatorCount', count: 1 }],
        remaining: 0,
      }];
      const {
        requiredNow,
        requiredSoon,
        ungrouped,
      } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredNow).toHaveLength(0);
      expect(requiredSoon).toHaveLength(0);
      // Both buttons fall through as ungrouped because the group is satisfied.
      expect(ungrouped).toHaveLength(2);
    });

    it('assigns unique positional groupIndex values across multiple cards', () => {
      const buttons = [
        makeButton('email', ['arg-recovery']),
        makeButton('phone', ['arg-recovery']),
        makeButton('okta_verify', ['arg-recovery', 'arg-strong']),
        makeButton('webauthn', ['arg-strong']),
      ];
      const groups: AuthenticatorGroup[] = [
        {
          groupId: 'arg-recovery', status: 'REQUIRED', criteria: [{ type: 'authenticatorCount', count: 1 }], remaining: 1,
        },
        {
          groupId: 'arg-strong', status: 'REQUIRED', criteria: [{ type: 'authenticatorCount', count: 1 }], remaining: 1,
        },
      ];
      const { requiredNow } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredNow).toHaveLength(2);
      const indices = requiredNow
        .filter((i): i is Extract<typeof i, { kind: 'card' }> => i.kind === 'card')
        .map((i) => i.card.options.groupIndex);
      expect(indices).toEqual([0, 1]);
    });

    // -------------------------------------------------------------------------
    // Grace-period urgency ordering (OKTA-1283647). Groups with active grace
    // periods should sort ahead of no-GP groups; among active GPs,
    // BY_SKIP_COUNT beats BY_DATE_TIME, fewer-skips beats more-skips, and
    // sooner-expiry beats later-expiry. No-GP groups keep their wire order.
    // -------------------------------------------------------------------------
    describe('grace-period urgency ordering', () => {
      // Build N buttons wired to a groupId, each with a synthetic key so the
      // resulting card's member count is a stable identity signal.
      const buttonsFor = (groupId: string, count: number): AuthenticatorButtonElement[] => (
        Array.from({ length: count }, (_, i) => makeButton(`${groupId}-m${i}`, [groupId]))
      );

      const requiredGroup = (
        id: string,
        remaining: number,
        gracePeriod?: AuthenticatorGroup['gracePeriod'],
      ): AuthenticatorGroup => ({
        groupId: id,
        status: 'REQUIRED',
        criteria: [{ type: 'authenticatorCount', count: 1 }],
        remaining,
        ...(gracePeriod ? { gracePeriod } : {}),
      });

      const cardCounts = (items: ReturnType<typeof partitionGroupedEnrollButtons>['requiredSoon']) => (
        items
          .filter((i): i is Extract<typeof i, { kind: 'card' }> => i.kind === 'card')
          .map((i) => i.card.options.buttons.length)
      );

      it('sorts two BY_DATE_TIME groups so the sooner expiry comes first', () => {
        // Wire order reversed: later first, sooner second.
        const buttons = [
          ...buttonsFor('arg-later', 2),
          ...buttonsFor('arg-sooner', 3),
        ];
        const groups: AuthenticatorGroup[] = [
          requiredGroup('arg-later', 1, { gracePeriodType: 'BY_DATE_TIME', expiry: '2099-12-31T23:59:59.000Z' }),
          requiredGroup('arg-sooner', 1, { gracePeriodType: 'BY_DATE_TIME', expiry: '2099-01-01T00:00:00.000Z' }),
        ];
        const { requiredNow, requiredSoon } = partitionGroupedEnrollButtons(buttons, groups);
        expect(requiredNow).toHaveLength(0);
        // arg-sooner (3) before arg-later (2).
        expect(cardCounts(requiredSoon)).toEqual([3, 2]);
        // groupIndex assignment follows the sorted iteration order.
        const indices = requiredSoon
          .filter((i): i is Extract<typeof i, { kind: 'card' }> => i.kind === 'card')
          .map((i) => i.card.options.groupIndex);
        expect(indices).toEqual([0, 1]);
      });

      it('places BY_SKIP_COUNT groups above BY_DATE_TIME groups', () => {
        // Wire order: date first, skip second → post-sort: skip first.
        const buttons = [
          ...buttonsFor('arg-date', 2),
          ...buttonsFor('arg-skip', 3),
        ];
        const groups: AuthenticatorGroup[] = [
          requiredGroup('arg-date', 1, { gracePeriodType: 'BY_DATE_TIME', expiry: '2099-01-01T00:00:00.000Z' }),
          requiredGroup('arg-skip', 1, { gracePeriodType: 'BY_SKIP_COUNT', remainingSkips: 2 }),
        ];
        const { requiredSoon } = partitionGroupedEnrollButtons(buttons, groups);
        // arg-skip (3) before arg-date (2).
        expect(cardCounts(requiredSoon)).toEqual([3, 2]);
      });

      it('sorts BY_SKIP_COUNT groups by remainingSkips ascending', () => {
        // Wire order: 5 skips first, 1 skip second → post-sort: 1 skip first.
        const buttons = [
          ...buttonsFor('arg-many-skips', 2),
          ...buttonsFor('arg-few-skips', 3),
        ];
        const groups: AuthenticatorGroup[] = [
          requiredGroup('arg-many-skips', 1, { gracePeriodType: 'BY_SKIP_COUNT', remainingSkips: 5 }),
          requiredGroup('arg-few-skips', 1, { gracePeriodType: 'BY_SKIP_COUNT', remainingSkips: 1 }),
        ];
        const { requiredSoon } = partitionGroupedEnrollButtons(buttons, groups);
        // arg-few-skips (3) before arg-many-skips (2).
        expect(cardCounts(requiredSoon)).toEqual([3, 2]);
      });

      it('keeps no-GP groups in requiredNow and orders active-GP groups in requiredSoon', () => {
        // Wire order: date, skip, no-GP. Post-sort iteration: skip → date → no-GP.
        // Bucketing → requiredNow: [no-GP], requiredSoon: [skip, date].
        const buttons = [
          ...buttonsFor('arg-date', 2),
          ...buttonsFor('arg-skip', 3),
          ...buttonsFor('arg-nogp', 4),
        ];
        const groups: AuthenticatorGroup[] = [
          requiredGroup('arg-date', 1, { gracePeriodType: 'BY_DATE_TIME', expiry: '2099-01-01T00:00:00.000Z' }),
          requiredGroup('arg-skip', 1, { gracePeriodType: 'BY_SKIP_COUNT', remainingSkips: 2 }),
          requiredGroup('arg-nogp', 1),
        ];
        const { requiredNow, requiredSoon } = partitionGroupedEnrollButtons(buttons, groups);
        expect(cardCounts(requiredNow)).toEqual([4]); // arg-nogp
        expect(cardCounts(requiredSoon)).toEqual([3, 2]); // arg-skip, arg-date
      });
    });

    it('strips per-button grace-period fields on members inside a card (group GP wins)', () => {
      const buttonWithPerGP = makeButton('email', ['arg-recovery']);
      // Simulate a per-authenticator grace period lingering on the wire.
      buttonWithPerGP.options.gracePeriodRemainingSkipsDescription = 'stale-per-button-gp';
      const buttons = [buttonWithPerGP, makeButton('phone', ['arg-recovery'])];
      const groups: AuthenticatorGroup[] = [{
        groupId: 'arg-recovery',
        status: 'REQUIRED',
        criteria: [{ type: 'authenticatorCount', count: 1 }],
        remaining: 1,
        gracePeriod: { gracePeriodType: 'BY_SKIP_COUNT', remainingSkips: 3 },
      }];
      const { requiredSoon } = partitionGroupedEnrollButtons(buttons, groups);
      expect(requiredSoon[0]).toMatchObject({ kind: 'card' });
      const cardSoon = requiredSoon[0] as Extract<typeof requiredSoon[0], { kind: 'card' }>;
      const members = cardSoon.card.options.buttons;
      // Assert each member's GP fields are stripped. Wrapping the per-member
      // assertions in an object-shape matcher on the full array so eslint's
      // no-conditional-expect rule stays happy.
      expect(members).toEqual(members.map(() => expect.objectContaining({
        options: expect.objectContaining({
          gracePeriodRemainingSkipsDescription: undefined,
          gracePeriodRequiredDescription: undefined,
          gracePeriodExpiry: undefined,
        }),
      })));
    });
  });

  describe('isAuthenticatorButtonInGracePeriod', () => {
    // Guards the ungrouped-bucket path in transformSelectAuthenticatorEnroll:
    // the previous implementation tried to re-parse the locale-formatted
    // btn.options.gracePeriodExpiry as an ISO date. This helper reads the
    // description fields instead (only set when GP is active), which is safe
    // across engines/locales.
    const makeBtn = (opts: Partial<AuthenticatorButtonElement['options']>): AuthenticatorButtonElement => ({
      type: 'AuthenticatorButton',
      label: 'x',
      id: 'auth_btn_x',
      options: {
        type: ButtonType.BUTTON,
        key: 'x',
        ariaLabel: 'x',
        ctaLabel: 'Set up',
        dataSe: 'x',
        step: 'select-authenticator-enroll',
        iconName: 'x_0',
        includeData: true,
        includeImmutableData: false,
        actionParams: { 'authenticator.id': 'x' },
        ...opts,
      },
    });

    it('returns true when gracePeriodRequiredDescription is present (BY_DATE_TIME)', () => {
      expect(isAuthenticatorButtonInGracePeriod(makeBtn({
        gracePeriodRequiredDescription: 'Required in 14 days',
      }))).toBe(true);
    });

    it('returns true when gracePeriodRemainingSkipsDescription is present (BY_SKIP_COUNT)', () => {
      expect(isAuthenticatorButtonInGracePeriod(makeBtn({
        gracePeriodRemainingSkipsDescription: '3 skips remaining',
      }))).toBe(true);
    });

    it('returns false when only the locale-formatted gracePeriodExpiry is present (no active GP)', () => {
      // Regression: previous code re-parsed this string with new Date(...),
      // which succeeded for some locales in V8 but failed in strict engines,
      // producing inconsistent bucketing. The helper must NOT rely on it.
      expect(isAuthenticatorButtonInGracePeriod(makeBtn({
        gracePeriodExpiry: '11/30/2026, 07:00 PM EST',
      }))).toBe(false);
    });

    it('returns false when no grace-period fields are set', () => {
      expect(isAuthenticatorButtonInGracePeriod(makeBtn({}))).toBe(false);
    });
  });

  describe('phishing resistant verify grouping', () => {
    const options = [
      {
        label: 'Password',
        value: [{ name: 'id', value: 'pwd-id' }],
        relatesTo: { key: 'okta_password', id: 'pwd-id' },
      },
      {
        label: 'Security Key',
        value: [{ name: 'id', value: 'wa-id' }],
        relatesTo: { key: 'webauthn', id: 'wa-id' },
      },
    ] as unknown as IdxOption[];
    const flagged = [
      { id: 'pwd-id', key: 'okta_password', methods: [{ type: 'password' }] },
      { id: 'wa-id', key: 'webauthn', methods: [{ type: 'webauthn', phishingResistantCapable: true }] },
    ] as any;

    it('keeps a flat list when the backend sends no flag', () => {
      const buttons = getAuthenticatorVerifyButtonElements(options, stepName, [
        { id: 'pwd-id', methods: [{ type: 'password' }] },
      ] as any);
      const elements = getAuthenticatorVerifyListElements(buttons);
      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe('AuthenticatorButtonList');
    });

    it('lists phishing resistant first and collapses the rest under More options', () => {
      const buttons = getAuthenticatorVerifyButtonElements(options, stepName, flagged);
      const elements = getAuthenticatorVerifyListElements(buttons) as any;
      expect(elements).toHaveLength(2);
      expect(elements[0].options.buttons.map((b: any) => b.options.key)).toEqual(['webauthn']);
      expect(elements[1].type).toBe('Accordion');
      expect(elements[1].elements[0].options.content.elements[0].options.buttons
        .map((b: any) => b.options.key)).toEqual(['okta_password']);
    });

    it('keeps a flat list when every method is phishing resistant', () => {
      const buttons = getAuthenticatorVerifyButtonElements([options[1]], stepName, flagged);
      expect(getAuthenticatorVerifyListElements(buttons)).toHaveLength(1);
    });

    describe('Okta Verify FastPass', () => {
      const ovOption = (deviceKnown: boolean) => ({
        label: 'Okta Verify',
        value: [
          { name: 'id', value: 'ov-id' },
          {
            name: 'methodType',
            options: [
              { label: 'Get a push notification', value: 'push' },
              { label: 'Use Okta FastPass', value: 'signed_nonce' },
            ],
          },
        ],
        relatesTo: { key: 'okta_verify', id: 'ov-id', deviceKnown },
      }) as unknown as IdxOption;
      const ovFlagged = [
        { id: 'ov-id', key: 'okta_verify', methods: [{ type: 'push' }, { type: 'signed_nonce', phishingResistantCapable: true }] },
      ] as any;

      it.each([true, false])('groups FastPass as phishing resistant when deviceKnown is %s', (deviceKnown) => {
        const buttons = getAuthenticatorVerifyButtonElements(
          [ovOption(deviceKnown)], stepName, ovFlagged,
        );
        const elements = getAuthenticatorVerifyListElements(buttons) as any;
        expect(elements).toHaveLength(2);
        expect(elements[0].options.buttons.map((b: any) => b.options.actionParams?.['authenticator.methodType']))
          .toEqual(['signed_nonce']);
      });
    });
  });

  describe('normalizeAuthenticatorGroups', () => {
    const group: AuthenticatorGroup = {
      groupId: 'arg-recovery',
      criteria: [{ type: 'authenticatorCount', count: 1 }],
      remaining: 1,
    };

    it('flattens the ion-wrapped {type, value} form to a plain array', () => {
      expect(normalizeAuthenticatorGroups({ type: 'array', value: [group] }))
        .toEqual([group]);
    });

    it('returns undefined when the field is absent', () => {
      expect(normalizeAuthenticatorGroups(undefined)).toBeUndefined();
      expect(normalizeAuthenticatorGroups(null)).toBeUndefined();
    });

    it('returns undefined for malformed input (missing value)', () => {
      expect(normalizeAuthenticatorGroups({ type: 'array' })).toBeUndefined();
    });

    it('returns undefined for malformed input (wrong type discriminator)', () => {
      expect(normalizeAuthenticatorGroups({ type: 'object', value: [group] })).toBeUndefined();
    });

    it('returns undefined for a bare array (not wrapped)', () => {
      expect(normalizeAuthenticatorGroups([group])).toBeUndefined();
    });
  });
});
