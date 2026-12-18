import { View, createCallout } from '@okta/courage';
import hbs from '@okta/handlebars-inline-precompile';

export default View.extend({
  className: 'nfc-pin-additional-instructions',
  initialize() {
    const { description } = this.options;

    if (description) {
      this.add(View.extend({
        className: 'additional-instructions-title',
        template: hbs`<p>{{i18n code="oie.nfc_pin.instructions.additional" bundle="login"}}</p>`,
      }));

      this.add(
        createCallout({
          subtitle: description,
          className: 'additional-instructions-callout no-translate',
        })
      );
    }
  },
});
