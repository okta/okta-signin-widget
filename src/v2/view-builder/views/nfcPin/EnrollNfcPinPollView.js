import { View, loc, createButton } from '@okta/courage';
import hbs from '@okta/handlebars-inline-precompile';
import Enums from 'util/Enums';
import Util from 'util/Util';
import { BaseFooter, BaseOktaVerifyChallengeView } from '../../internals';
import { AUTHENTICATOR_CANCEL_ACTION } from '../../utils/Constants';
import { getSwitchAuthenticatorLink } from '../../utils/LinksUtil';
import BaseAuthenticatorView from '../../components/BaseAuthenticatorView';
import NfcPinCustomInstructionsView from './NfcPinCustomInstructionsView';
import { getNfcPinI18nKey, getNfcPinI18nParams, NFC_PIN_I18N_KEYS } from 'util/nfcPinDisplayNameUtils';

const isLinkChallenge = (challengeMethod) => (
  [Enums.APP_LINK_CHALLENGE, Enums.UNIVERSAL_LINK_CHALLENGE].includes(challengeMethod)
);

const Body = BaseOktaVerifyChallengeView.extend({
  pollingCancelAction: AUTHENTICATOR_CANCEL_ACTION,

  getDeviceChallengePayload() {
    const contextualData = this.options.appState.get('currentAuthenticator')?.contextualData;
    if (contextualData?.setupNfcUrl) {
      return {
        challengeMethod: contextualData.challenge?.value?.challengeMethod || Enums.CUSTOM_URI_CHALLENGE,
        href: contextualData.setupNfcUrl,
      };
    }
    return contextualData?.challenge?.value || {};
  },

  doChallenge() {
    const deviceChallenge = this.getDeviceChallengePayload();
    const { displayName, description } = this.options.appState.get('currentAuthenticator') || {};

    // NFC-specific intermediate screen for enrollment
    this.title = loc(
      getNfcPinI18nKey(NFC_PIN_I18N_KEYS.ENROLL_TITLE, displayName),
      'login',
      getNfcPinI18nParams(displayName),
    );

    this.add(View.extend({
      className: 'skinny-content',
      template: hbs`
        <p>{{description}}</p>
      `,
      getTemplateData: () => ({
        description: loc('oie.enroll.nfc_pin.instructions', 'login'),
      }),
    }));

    if (description) {
      this.add(NfcPinCustomInstructionsView, {
        selector: '.o-form-fieldset-container',
        options: { description },
      });
    }

    // "Open Okta Verify" button as manual fallback
    this.add(createButton({
      className: 'ul-button button button-wide button-primary',
      title: loc('oie.enroll.nfc_pin.openOktaVerify', 'login'),
      id: 'launch-ov',
      click: () => {
        if (!isLinkChallenge(deviceChallenge.challengeMethod)) {
          this.doCustomURI();
        } else if (deviceChallenge.href) {
          // Backend always sends href with a link challenge; guard is only a safety net
          Util.redirect(deviceChallenge.href, window, deviceChallenge.challengeMethod === Enums.APP_LINK_CHALLENGE);
        }
      }
    }));

    // Launch CUS silently
    if (!isLinkChallenge(deviceChallenge.challengeMethod) && deviceChallenge.href) {
      this.customURI = deviceChallenge.href;
      this.doCustomURI();
    }
  },
});

const Footer = BaseFooter.extend({
  links: function() {
    return getSwitchAuthenticatorLink(this.options.appState);
  },
});

export default BaseAuthenticatorView.extend({
  Body,
  Footer,
});
