/*!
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

export const NFC_PIN_DISPLAY_NAME_DEFAULT = 'NFC';

// Shared by v2 and v3 without cross-engine imports
export const LAUNCH_NFC_AUTHENTICATOR_STEP = 'launch-nfc-authenticator';

interface VariantKeyMap {
  DEFAULT: string;
  CUSTOM: string;
}

interface NfcPinI18nKeys {
  LAUNCH_BUTTON: VariantKeyMap;
  ENROLL_TITLE: VariantKeyMap;
  VERIFY_TITLE: VariantKeyMap;
}

export const NFC_PIN_I18N_KEYS: NfcPinI18nKeys = {
  LAUNCH_BUTTON: {
    DEFAULT: 'oie.nfc_pin.launch.button',
    CUSTOM: 'oie.nfc_pin.launch.button.custom',
  },
  ENROLL_TITLE: {
    DEFAULT: 'oie.enroll.nfc_pin.title',
    CUSTOM: 'oie.enroll.nfc_pin.title.custom',
  },
  VERIFY_TITLE: {
    DEFAULT: 'oie.nfc_pin.challenge.verify.title',
    CUSTOM: 'oie.nfc_pin.challenge.verify.title.custom',
  },
};

export const isCustomNfcPinDisplayName = (displayName?: string): boolean => {
  return Boolean(displayName && displayName !== NFC_PIN_DISPLAY_NAME_DEFAULT);
};

export const getNfcPinI18nKey = (keyMap: VariantKeyMap, displayName?: string): string => {
  return isCustomNfcPinDisplayName(displayName) ? keyMap.CUSTOM : keyMap.DEFAULT;
};

export const getNfcPinI18nParams = (displayName?: string): string[] => {
  if (isCustomNfcPinDisplayName(displayName) && displayName) {
    return [displayName];
  }
  return [];
};

// The identify page has no authenticator object, so the name comes from the remediation
export const getNfcPinLaunchDisplayName = (
  remediations: Array<{ name: string; customAuthenticatorName?: string }> = [],
): string | undefined => {
  return remediations.find(({ name }) => name === LAUNCH_NFC_AUTHENTICATOR_STEP)?.customAuthenticatorName;
};
