import { View, createButton, loc } from '@okta/courage';
import hbs from '@okta/handlebars-inline-precompile';
import { FORMS } from '../../../ion/RemediationConstants';
import {
  getNfcPinI18nKey,
  getNfcPinI18nParams,
  getNfcPinLaunchDisplayName,
  NFC_PIN_I18N_KEYS,
} from 'util/nfcPinDisplayNameUtils';
import { BaseForm, BaseView } from '../../internals';
import IdentifierFooter from '../../components/IdentifierFooter';

const SignInWithNfcOption = View.extend({
  className: 'sign-in-with-nfc-option',
  template: hbs`
    <div class="nfc-container">
      <div class="signin-with-nfc-description"></div>
    </div>
  `,

  initialize() {
    const appState = this.options.appState;
    const displayName = getNfcPinLaunchDisplayName(appState.get('idx')?.neededToProceed);

    this.add(createButton({
      className: 'button',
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
    }), '.nfc-container');
  },

  postRender() {
    const descContainer = this.$el.find('.signin-with-nfc-description');
    descContainer.text(loc('oie.nfc_pin.authenticator.description', 'login'));
  }
});

const Body = BaseForm.extend({
  title() {
    return loc('primaryauth.title', 'login');
  },

  noButtonBar: true,

  initialize() {
    BaseForm.prototype.initialize.apply(this, arguments);
    this.add(
      SignInWithNfcOption,
      {
        selector: '.o-form-fieldset-container',
        bubble: false,
        prepend: true,
        options: { isRequired: true }
      }
    );
  },
});

const Footer = IdentifierFooter.extend({
  hasBackToSignInLink: false
});

export default BaseView.extend({
  Body,
  Footer,
});
