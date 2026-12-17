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
  NFC_PIN_I18N_KEYS,
} from '../../../../util/nfcPinDisplayNameUtils';
import { IDX_STEP } from '../../constants';
import {
  DescriptionElement,
  IdxStepTransformer,
  LaunchAuthenticatorButtonElement,
  TitleElement,
} from '../../types';
import { loc } from '../../util';

/**
 * NFC PIN launch authenticator transformer.
 * Renders the "Sign in with NFC" button on the identify page.
 */
export const transformNfcPinLaunchAuthenticator: IdxStepTransformer = ({
  formBag,
  transaction,
}) => {
  const { uischema } = formBag;
  const { context, neededToProceed } = transaction;

  const titleElement: TitleElement = {
    type: 'Title',
    options: {
      content: loc('primaryauth.title', 'login'),
    },
  };

  const appLabel = context?.app?.value?.label;
  const resourceLabel = appLabel ? loc('oktaVerify.appDescription', 'login', [appLabel])
    : loc('oktaVerify.description', 'login');
  const descriptionElement: DescriptionElement = {
    type: 'Description',
    contentType: 'subtitle',
    options: {
      content: resourceLabel,
    },
  };

  const displayName = getNfcPinLaunchDisplayName(neededToProceed);
  const i18nKey = getNfcPinI18nKey(NFC_PIN_I18N_KEYS.LAUNCH_BUTTON, displayName);
  const i18nParams = getNfcPinI18nParams(displayName);
  const launchAuthenticatorButton: LaunchAuthenticatorButtonElement = {
    type: 'LaunchAuthenticatorButton',
    label: loc(i18nKey, 'login', i18nParams),
    options: {
      step: IDX_STEP.LAUNCH_NFC_AUTHENTICATOR,
      // @ts-expect-error authenticatorChallenge missing from transaction context type
      deviceChallengeUrl: context?.authenticatorChallenge?.value?.href,
      // @ts-expect-error authenticatorChallenge missing from transaction context type
      challengeMethod: context?.authenticatorChallenge?.value?.challengeMethod,
      i18nKey,
      i18nParams,
    },
  };

  uischema.elements = [
    titleElement,
    descriptionElement,
    launchAuthenticatorButton,
  ];

  return formBag;
};
