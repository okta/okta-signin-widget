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

import { WidgetContextProvider } from '../../contexts';
import { InfoboxElement } from '../../types';
import InfoBox from './InfoBox';

const renderInfoBox = (uischema: InfoboxElement) => render(
  <WidgetContextProvider value={{ loading: false, widgetProps: {} }}>
    <InfoBox uischema={uischema} />
  </WidgetContextProvider>,
);

describe('InfoBox', () => {
  const uischema: InfoboxElement = {
    type: 'InfoBox',
    options: {
      message: { class: 'INFO', message: 'Custom description goes here' },
      class: 'INFO',
    },
  };

  it('should not set translate by default', () => {
    const { container } = renderInfoBox(uischema);

    expect(container.querySelector('[data-se="infobox-info"]')?.getAttribute('translate')).toBeNull();
  });

  it('should set translate="no" when noTranslate is set', () => {
    const { container } = renderInfoBox({ ...uischema, noTranslate: true });

    expect(container.querySelector('[data-se="infobox-info"]')?.getAttribute('translate')).toBe('no');
  });
});
