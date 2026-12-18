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
  NFC_PIN_I18N_KEYS,
} from '../../../../util/nfcPinDisplayNameUtils';
import { CHALLENGE_METHOD, IDX_STEP } from '../../constants';
import {
  DescriptionElement,
  FieldElement,
  IdxStepTransformer,
  InfoboxElement,
  LinkElement,
  OpenOktaVerifyFPButtonElement,
  TitleElement,
} from '../../types';
import { hasMinAuthenticatorOptions, loc } from '../../util';
import { getUIElementWithName } from '../utils';
import { transformNfcPinCreate } from './transformNfcPinCreate';

/**
 * Phase 1 (device challenge polling) — OV auto-launches via setupNfcUrl.
 * Shows the standard "Click Open Okta Verify on the browser prompt" screen
 * while SIW polls for card enrollment completion.
 */
const transformDeviceChallengePoll: IdxStepTransformer = ({ formBag, transaction }) => {
  const { uischema } = formBag;

  const currentAuthenticator = transaction.rawIdxState?.currentAuthenticator?.value;
  const contextualData = currentAuthenticator?.contextualData;
  const displayName = currentAuthenticator?.displayName;
  const description = (currentAuthenticator as any)?.description;
  const setupNfcUrl = contextualData?.setupNfcUrl;
  const serverChallengeMethod = contextualData?.challenge?.value?.challengeMethod;
  // Backend only sends APP_LINK, UNIVERSAL_LINK or CUSTOM_URI for NFC enroll.
  // Anything else falls back to CUSTOM_URI as a safety net (same as v2).
  const challengeMethod = [CHALLENGE_METHOD.APP_LINK, CHALLENGE_METHOD.UNIVERSAL_LINK]
    .includes(serverChallengeMethod)
    ? serverChallengeMethod
    : CHALLENGE_METHOD.CUSTOM_URI;

  // NFC-specific intermediate screen for enrollment
  const titleElement: TitleElement = {
    type: 'Title',
    options: {
      content: loc(
        getNfcPinI18nKey(NFC_PIN_I18N_KEYS.ENROLL_TITLE, displayName),
        'login',
        getNfcPinI18nParams(displayName),
      ),
    },
  };

  const descriptionElement: DescriptionElement = {
    type: 'Description',
    contentType: 'subtitle',
    options: {
      content: loc('oie.enroll.nfc_pin.instructions', 'login'),
    },
  };

  // "Open Okta Verify" button as manual fallback
  const openOktaVerifyButton: OpenOktaVerifyFPButtonElement = {
    type: 'OpenOktaVerifyFPButton',
    options: {
      step: transaction.nextStep!.name,
      href: setupNfcUrl,
      challengeMethod,
    },
  };

  // "Return to authenticator list" link (conditional)
  const hasEnrollOptions = hasMinAuthenticatorOptions(
    transaction,
    IDX_STEP.SELECT_AUTHENTICATOR_ENROLL,
    1,
  );
  const selectEnrollStep = transaction.availableSteps
    ?.find(({ name }) => name === IDX_STEP.SELECT_AUTHENTICATOR_ENROLL);
  const returnToListLink: LinkElement | undefined = (selectEnrollStep && hasEnrollOptions)
    ? {
      type: 'Link',
      contentType: 'footer',
      options: {
        label: loc('oie.enroll.switch.authenticator', 'login'),
        dataSe: 'switchAuthenticator',
        step: selectEnrollStep.name,
      },
    } : undefined;

  const cancelLink: LinkElement = {
    type: 'Link',
    contentType: 'footer',
    options: {
      label: loc('goback', 'login'),
      isActionStep: true,
      step: 'cancel',
    },
  };

  const additionalInstructionsElements = description ? [
    {
      type: 'Description',
      options: {
        content: `<strong>${loc('oie.nfc_pin.instructions.additional', 'login')}</strong>`,
      },
    } as DescriptionElement,
    {
      type: 'InfoBox',
      noTranslate: true,
      options: {
        message: {
          class: 'INFO',
          message: description,
        },
        class: 'INFO',
        dataSe: 'additionalInstructionsCallout',
      },
    } as InfoboxElement,
  ] : [];

  uischema.elements = [
    titleElement,
    descriptionElement,
    ...additionalInstructionsElements,
    openOktaVerifyButton,
    ...(returnToListLink ? [returnToListLink] : []),
    cancelLink,
  ];

  return formBag;
};

/**
 * NFC PIN enrollment transformer.
 * Handles two phases:
 * - Phase 1 (has setupNfcUrl, no passcode): Device challenge — auto-launches OV via CUS, polls
 * - Phase 2 (has passcode field): PIN creation — "Choose a PIN" with requirements
 */
export const transformNfcPinEnroll: IdxStepTransformer = (params) => {
  const { formBag } = params;

  // Phase 2: PIN creation (credentials.passcode field exists)
  const passcodeElement = getUIElementWithName(
    'credentials.passcode',
    formBag.uischema.elements as FieldElement[],
  );
  if (passcodeElement) {
    return transformNfcPinCreate(params);
  }

  // Phase 1: Device challenge (go directly, no setup instructions screen)
  return transformDeviceChallengePoll(params);
};
