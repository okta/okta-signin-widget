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

import { Link as MuiLink } from '@mui/material';
import { Link as OdyLink } from '@okta/odyssey-react-mui';
import { ExternalLinkIcon } from '@okta/odyssey-react-mui/icons';
import { h } from 'preact';

import { useWidgetContext } from '../../contexts';
import { useAutoFocus, useOnSubmit } from '../../hooks';
import { ClickHandler, LinkElement, UISchemaElementComponent } from '../../types';
import { loc } from '../../util';

const Link: UISchemaElementComponent<{
  uischema: LinkElement
}> = ({ uischema }) => {
  const widgetContext = useWidgetContext();
  const {
    loading,
  } = widgetContext;
  const {
    focus,
    ariaDescribedBy,
    options: {
      label,
      href,
      dataSe,
      actionParams,
      isActionStep,
      step,
      target,
      onClick: onClickHandler,
      rel,
    },
  } = uischema;
  const onSubmitHandler = useOnSubmit();
  const focusRef = useAutoFocus<HTMLAnchorElement>(focus);

  const onClick: ClickHandler = async (e) => {
    e.preventDefault();

    if (loading) {
      return;
    }

    if (typeof onClickHandler !== 'undefined') {
      onClickHandler(widgetContext);
      return;
    }

    onSubmitHandler({
      params: actionParams,
      isActionStep,
      step,
    });
  };

  if (typeof href === 'undefined') {
    return (
      <MuiLink
        component="button"
        role="link"
        type="button" // Explicitly set type to "button"
        onClick={onClick}
        ref={focusRef}
        data-se={dataSe}
        aria-describedby={ariaDescribedBy}
      >
        {label}
      </MuiLink>
    );
  }

  const linkRel = (target === '_blank' && !rel) ? 'noopener noreferrer' : rel;
  // TODO: remove once Odyssey handles external-link aria natively (OKTA-1175986)
  const linkAriaLabel = target === '_blank'
    ? `${label} ${loc('external.link.aria', 'login')}`
    : undefined;

  // Odyssey's Link does not forward aria-describedby, so render the MUI Link it wraps
  // (same theme styles) when this link references a description
  if (typeof ariaDescribedBy !== 'undefined') {
    return (
      <MuiLink
        href={href}
        ref={focusRef}
        data-se={dataSe}
        target={target}
        rel={linkRel}
        aria-label={linkAriaLabel}
        aria-describedby={ariaDescribedBy}
      >
        {label}
        {target === '_blank' && (
          <span
            className="Link-indicator"
            role="presentation"
          >
            <ExternalLinkIcon />
          </span>
        )}
      </MuiLink>
    );
  }

  return (
    <OdyLink
      href={href}
      linkRef={focusRef}
      testId={dataSe}
      target={target}
      rel={linkRel}
      ariaLabel={linkAriaLabel}
    >
      {label}
    </OdyLink>
  );
};

export default Link;
