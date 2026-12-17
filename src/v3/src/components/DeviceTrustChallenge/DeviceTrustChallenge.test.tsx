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

import { render } from '@testing-library/preact';
import { h } from 'preact';

import { DeviceTrustChallengeElement } from '../../types';
import DeviceTrustChallenge from './DeviceTrustChallenge';

const mockRunChallenge = jest.fn();

jest.mock('../../../../util/DeviceTrust', () => ({
  __esModule: true,
  default: {
    runChallenge: (challengeUrl: string, deviceChallenge?: unknown) => (
      mockRunChallenge(challengeUrl, deviceChallenge)
    ),
  },
}));
jest.mock('../../contexts', () => ({
  useWidgetContext: () => ({
    widgetProps: { baseUrl: 'https://acme.okta.com' },
  }),
}));

describe('DeviceTrustChallenge', () => {
  const challengeUrl = 'https://acme.okta.com/idp/device/dic123/challenge?transactionHandle=dit456';

  beforeEach(() => {
    jest.clearAllMocks();
    mockRunChallenge.mockResolvedValue(undefined);
  });

  it('runs the Device Trust challenge for the IDX challenge URL and renders nothing', () => {
    const uischema: DeviceTrustChallengeElement = {
      type: 'DeviceTrustChallenge',
      options: { href: challengeUrl },
    };

    const { container } = render(<DeviceTrustChallenge uischema={uischema} />);

    expect(mockRunChallenge).toHaveBeenCalledTimes(1);
    expect(mockRunChallenge)
      .toHaveBeenCalledWith(challengeUrl, { macOSJsAttestationEnabled: undefined });
    expect(container.innerHTML).toBe('');
  });

  it('resolves a relative challenge URL against the widget base URL', () => {
    const uischema: DeviceTrustChallengeElement = {
      type: 'DeviceTrustChallenge',
      options: { href: '/idp/device/dic123/challenge?transactionHandle=dit456' },
    };

    render(<DeviceTrustChallenge uischema={uischema} />);

    expect(mockRunChallenge)
      .toHaveBeenCalledWith(challengeUrl, { macOSJsAttestationEnabled: undefined });
  });

  it('does not restart the challenge when re-rendered with the same URL', () => {
    const uischema: DeviceTrustChallengeElement = {
      type: 'DeviceTrustChallenge',
      options: { href: challengeUrl },
    };

    const { rerender } = render(<DeviceTrustChallenge uischema={uischema} />);
    rerender(<DeviceTrustChallenge uischema={{ ...uischema }} />);

    expect(mockRunChallenge).toHaveBeenCalledTimes(1);
  });
});
