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
  IdxStepTransformer,
  InfoboxElement,
  IWidgetContext,
  LinkElement,
  OpenOktaVerifyFPButtonElement,
  TitleElement,
} from '../../types';
import { hasMinAuthenticatorOptions, loc, updateTransactionWithNextStep } from '../../util';
import { transformOktaVerifyFPLoopbackPoll } from '../layout/oktaVerify';

/**
 * NFC PIN device challenge transformer.
 * Shows NFC-specific intermediate screen with "Open Okta Verify" button
 * as fallback, auto-launches CUS on mount, and polls for card scan.
 */
export const transformNfcPinDeviceChallenge: IdxStepTransformer = (params) => {
  const { transaction, formBag } = params;
  const { uischema } = formBag;

  // @ts-expect-error contextualData is not fully typed
  const challengeData = transaction.nextStep
    ?.relatesTo?.value?.contextualData?.challenge?.value ?? {};
  const { challengeMethod, href } = challengeData;

  // Reuse FastPass loopback transformer for LOOPBACK challenge method
  if (challengeMethod === CHALLENGE_METHOD.LOOPBACK) {
    return transformOktaVerifyFPLoopbackPoll(params);
  }

  const displayName = transaction.nextStep?.relatesTo?.value?.displayName;
  const description = (transaction.nextStep?.relatesTo?.value as any)?.description;

  // NFC-specific intermediate screen
  const titleElement: TitleElement = {
    type: 'Title',
    options: {
      content: loc(
        getNfcPinI18nKey(NFC_PIN_I18N_KEYS.VERIFY_TITLE, displayName),
        'login',
        getNfcPinI18nParams(displayName),
      ),
    },
  };

  const descriptionElement: DescriptionElement = {
    type: 'Description',
    contentType: 'subtitle',
    options: {
      content: loc('oie.nfc_pin.challenge.verify.description', 'login'),
    },
  };

  // "Open Okta Verify" button as manual fallback
  const openOktaVerifyButton: OpenOktaVerifyFPButtonElement = {
    type: 'OpenOktaVerifyFPButton',
    options: {
      step: transaction.nextStep!.name,
      href,
      challengeMethod,
    },
  };

  const hasMinAuthOptions = hasMinAuthenticatorOptions(
    transaction,
    IDX_STEP.SELECT_AUTHENTICATOR_AUTHENTICATE,
    1,
  );
  const selectVerifyStep = transaction.availableSteps
    ?.find(({ name }) => name === IDX_STEP.SELECT_AUTHENTICATOR_AUTHENTICATE);
  const selectLink: LinkElement | undefined = (selectVerifyStep && hasMinAuthOptions)
    ? {
      type: 'Link',
      contentType: 'footer',
      options: {
        label: loc('oie.verification.switch.authenticator', 'login'),
        dataSe: 'switchAuthenticator',
        step: selectVerifyStep?.name || '',
        onClick: (widgetContext?: IWidgetContext): unknown => {
          if (typeof widgetContext === 'undefined'
          || typeof selectVerifyStep === 'undefined') {
            return;
          }
          updateTransactionWithNextStep(
            transaction, selectVerifyStep, widgetContext,
          );
        },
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
    ...(selectLink ? [selectLink] : []),
    cancelLink,
  ];

  return formBag;
};
