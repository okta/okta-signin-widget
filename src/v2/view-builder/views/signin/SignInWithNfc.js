import { View, createButton, loc } from '@okta/courage';
import hbs from '@okta/handlebars-inline-precompile';
import { FORMS } from '../../../ion/RemediationConstants';
import {
  getNfcPinI18nKey,
  getNfcPinI18nParams,
  getNfcPinLaunchDisplayName,
  NFC_PIN_I18N_KEYS,
} from 'util/nfcPinDisplayNameUtils';

export default View.extend({
  className: 'sign-in-with-nfc-option',
  template: hbs`
    <div class="okta-nfc-container"></div>
    {{#unless isRequired}}
    <div class="separation-line">
      <span>{{i18n code="authbutton.divider.text" bundle="login"}}</span>
    </div>
    {{/unless}}
  `,

  initialize() {
    const appState = this.options.appState;
    const displayName = getNfcPinLaunchDisplayName(appState.get('idx')?.neededToProceed);

    this.add(createButton({
      className: 'button',
      icon: 'okta-nfc-authenticator',
      title: loc(
        getNfcPinI18nKey(NFC_PIN_I18N_KEYS.LAUNCH_BUTTON, displayName),
        'login',
        getNfcPinI18nParams(displayName),
      ),
      click() {
        if (this.model.get('identifier')) {
          this.options.settings.set('identifier', encodeURIComponent(this.model.get('identifier')));
        }
        appState.trigger('invokeAction', FORMS.LAUNCH_NFC_AUTHENTICATOR, {
          'rememberMe': this.model.get('rememberMe'),
        });
      }
    }), '.okta-nfc-container');
  },

  getTemplateData() {
    return {
      isRequired: !!this.options.isRequired,
    };
  },
});
