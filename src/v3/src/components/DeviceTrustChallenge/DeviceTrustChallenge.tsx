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

import { useEffect } from 'preact/hooks';

import DeviceTrust from '../../../../util/DeviceTrust';
import { useWidgetContext } from '../../contexts';
import {
  DeviceTrustChallengeElement,
  UISchemaElementComponent,
} from '../../types';
import { getBaseUrl } from '../../util';

/**
 * Chrome DTC on Chrome for iOS: the counterpart of ChromeDtcContainer, which loads the challenge in a
 * hidden iframe for desktop Chrome. Renders nothing; the step title shows the pending state.
 *
 * The challenge flow never fails the step. The device-challenge-poll keeps polling and picks up the
 * signals once the backend has verified the signed response, or continues without them.
 */
const DeviceTrustChallenge: UISchemaElementComponent<{
  uischema: DeviceTrustChallengeElement
}> = ({ uischema: { options: { href, macOSJsAttestationEnabled } } }) => {
  const { widgetProps } = useWidgetContext();
  const deviceChallengeUrl = new URL(href, getBaseUrl(widgetProps)).toString();

  useEffect(() => {
    DeviceTrust.runChallenge(deviceChallengeUrl, { macOSJsAttestationEnabled });
  }, [deviceChallengeUrl, macOSJsAttestationEnabled]);

  return null;
};

export default DeviceTrustChallenge;
