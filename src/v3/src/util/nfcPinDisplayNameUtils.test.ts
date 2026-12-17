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

import {
  getNfcPinI18nKey,
  getNfcPinI18nParams,
  getNfcPinLaunchDisplayName,
  LAUNCH_NFC_AUTHENTICATOR_STEP,
  NFC_PIN_DISPLAY_NAME_DEFAULT,
  NFC_PIN_I18N_KEYS,
} from '../../../util/nfcPinDisplayNameUtils';

describe('nfcPinDisplayNameUtils', () => {
  describe('getNfcPinI18nKey', () => {
    const mockKeyMap = {
      DEFAULT: 'default.key',
      CUSTOM: 'custom.key',
    };

    it('should return DEFAULT key when displayName is undefined', () => {
      expect(getNfcPinI18nKey(mockKeyMap, undefined)).toBe('default.key');
    });

    it('should return DEFAULT key when displayName matches DEFAULT constant', () => {
      expect(getNfcPinI18nKey(mockKeyMap, NFC_PIN_DISPLAY_NAME_DEFAULT)).toBe('default.key');
    });

    it('should return CUSTOM key when displayName is a custom value', () => {
      expect(getNfcPinI18nKey(mockKeyMap, 'Badge')).toBe('custom.key');
    });
  });

  describe('getNfcPinI18nParams', () => {
    it('should return empty array for DEFAULT displayName', () => {
      expect(getNfcPinI18nParams(NFC_PIN_DISPLAY_NAME_DEFAULT)).toEqual([]);
    });

    it('should return empty array when displayName is undefined', () => {
      expect(getNfcPinI18nParams(undefined)).toEqual([]);
    });

    it('should return array with displayName for custom value', () => {
      expect(getNfcPinI18nParams('Badge')).toEqual(['Badge']);
    });
  });

  describe('getNfcPinLaunchDisplayName', () => {
    it('should return customAuthenticatorName from the launch-nfc-authenticator remediation', () => {
      expect(getNfcPinLaunchDisplayName([
        { name: 'identify' },
        { name: LAUNCH_NFC_AUTHENTICATOR_STEP, customAuthenticatorName: 'Badge' },
      ])).toBe('Badge');
    });

    it('should return undefined when customAuthenticatorName is not set', () => {
      expect(getNfcPinLaunchDisplayName([{ name: LAUNCH_NFC_AUTHENTICATOR_STEP }])).toBeUndefined();
    });
  });

  describe('NFC_PIN_I18N_KEYS constants', () => {
    it('should have correct LAUNCH_BUTTON keys', () => {
      expect(NFC_PIN_I18N_KEYS.LAUNCH_BUTTON.DEFAULT).toBe('oie.nfc_pin.launch.button');
      expect(NFC_PIN_I18N_KEYS.LAUNCH_BUTTON.CUSTOM).toBe('oie.nfc_pin.launch.button.custom');
    });

    it('should have correct ENROLL_TITLE keys', () => {
      expect(NFC_PIN_I18N_KEYS.ENROLL_TITLE.DEFAULT).toBe('oie.enroll.nfc_pin.title');
      expect(NFC_PIN_I18N_KEYS.ENROLL_TITLE.CUSTOM).toBe('oie.enroll.nfc_pin.title.custom');
    });

    it('should have correct VERIFY_TITLE keys', () => {
      expect(NFC_PIN_I18N_KEYS.VERIFY_TITLE.DEFAULT).toBe('oie.nfc_pin.challenge.verify.title');
      expect(NFC_PIN_I18N_KEYS.VERIFY_TITLE.CUSTOM).toBe('oie.nfc_pin.challenge.verify.title.custom');
    });
  });
});
