import ChallengeNfcPinPollView from 'v2/view-builder/views/nfcPin/ChallengeNfcPinPollView';
import AppState from 'v2/models/AppState';
import Settings from 'models/Settings';
import $sandbox from 'sandbox';
import Util from 'util/Util';
import NfcPinDeviceChallengeResponse from '../../../../../../../playground/mocks/data/idp/idx/authenticator-verification-nfc-pin-device-challenge.json';
import NfcPinDeviceChallengeAppLinkResponse from '../../../../../../../playground/mocks/data/idp/idx/authenticator-verification-nfc-pin-device-challenge-app-link.json';
import NfcPinDeviceChallengeCustomResponse from '../../../../../../../playground/mocks/data/idp/idx/authenticator-verification-nfc-pin-device-challenge-custom.json';

describe('v2/view-builder/views/nfcPin/ChallengeNfcPinPollView', function() {
  let testContext;

  beforeEach(function() {
    testContext = {};
    testContext.init = (response = NfcPinDeviceChallengeResponse) => {
      const currentAuthenticator = response.currentAuthenticator.value;
      const appState = new AppState({
        currentAuthenticator,
        authenticatorEnrollments: response.authenticatorEnrollments?.value || [],
        app: response.app?.value || {},
      }, {});

      jest.spyOn(appState, 'getRemediationAuthenticationOptions').mockReturnValue([
        { label: 'NFC' },
        { label: 'Password' },
      ]);
      jest.spyOn(appState, 'shouldShowSignOutLinkInCurrentForm').mockReturnValue(true);

      const settings = new Settings({ baseUrl: 'http://localhost:3000' });
      const currentViewState = {
        name: 'challenge-poll',
        relatesTo: { value: currentAuthenticator },
        refresh: 4000,
      };

      testContext.view = new ChallengeNfcPinPollView({
        el: $sandbox,
        appState,
        settings,
        currentViewState,
      });
      testContext.view.render();
    };
  });

  afterEach(function() {
    $sandbox.empty();
    jest.resetAllMocks();
  });

  it('renders NFC intermediate screen with "Verify with NFC" title', function() {
    testContext.init();
    expect(testContext.view.$('.okta-form-title').text()).toContain('Verify with NFC');
  });

  it('renders the custom title and additional instructions', function() {
    testContext.init(NfcPinDeviceChallengeCustomResponse);
    expect(testContext.view.$('.okta-form-title').text()).toContain('Verify with Custom Name 3');
    expect(testContext.view.$('.additional-instructions-title').text())
      .toBe('Additional instructions from your administrator:');
    expect(testContext.view.$('.additional-instructions-callout').text()).toContain('Custom description goes here');
    expect(testContext.view.$('.additional-instructions-callout').hasClass('no-translate')).toBe(true);
  });

  it('does not render additional instructions without a custom description', function() {
    testContext.init();
    expect(testContext.view.$('.nfc-pin-additional-instructions').length).toBe(0);
  });

  it('shows NFC-specific description', function() {
    testContext.init();
    expect(testContext.view.$('.skinny-content').text()).toContain('Open Okta Verify and scan your NFC device');
  });

  it('shows "Open Okta Verify" button as fallback', function() {
    testContext.init();
    expect(testContext.view.$('#launch-ov').length).toBe(1);
    expect(testContext.view.$('#launch-ov').text()).toContain('Open Okta Verify');
  });

  it('renders primary button style for "Open Okta Verify"', function() {
    testContext.init();
    expect(testContext.view.$('#launch-ov').hasClass('button-primary')).toBe(true);
  });

  it('shows "Verify with something else" link in footer', function() {
    testContext.init();
    expect(testContext.view.$('[data-se="switchAuthenticator"]').length).toBe(1);
  });

  it('does NOT show the generic "Click Open Okta Verify" screen', function() {
    testContext.init();
    // Should not contain download link or generic prompt text
    expect(testContext.view.$('#download-ov').length).toBe(0);
  });

  it.each([
    ['APP_LINK', true],
    ['UNIVERSAL_LINK', false],
  ])('opens a %s challenge with a top-level redirect instead of a hidden iframe', function(challengeMethod, isAppLink) {
    const response = JSON.parse(JSON.stringify(NfcPinDeviceChallengeAppLinkResponse));
    response.currentAuthenticator.value.contextualData.challenge.value.challengeMethod = challengeMethod;
    jest.spyOn(Util, 'redirect').mockImplementation(() => {});
    testContext.init(response);
    expect(testContext.view.$('#custom-uri-container').length).toBe(0);

    testContext.view.$('#launch-ov').click();

    expect(Util.redirect).toHaveBeenCalledWith(
      response.currentAuthenticator.value.contextualData.challenge.value.href,
      window,
      isAppLink,
    );
    expect(testContext.view.$('#custom-uri-container').length).toBe(0);
  });
});
