import {
  doChallenge,
  getBiometricsErrorOptions,
  getFastPassEnrollmentOnOtherDeviceErrorOptions,
} from '../../../../../../src/v2/view-builder/utils/ChallengeViewUtil';
import { loc, View, createButton, _ } from '@okta/courage';
import hbs from '@okta/handlebars-inline-precompile';
import BrowserFeatures from '../../../../../../src/util/BrowserFeatures';
import Enums from '../../../../../../src/util/Enums';
import Util from '../../../../../../src/util/Util';
import { ChromeLNADeniedError } from '../../../../../../src/util/Errors';
import {
  FASTPASS_FALLBACK_SPINNER_TIMEOUT,
  IDENTIFIER_FLOW,
} from '../../../../../../src/v2/view-builder/utils/Constants';

describe('v2/utils/ChallengeViewUtil', function() {
  class TestView {
    getDeviceChallengePayload() {}
    add() {}
    doLoopback() {}
    doCustomURI() {}
    doChromeDTC() {}
    removeChildren() {}
    $() {}
    options = {
      appState: {
        get() {}
      }
    }
  }

  const testView = new TestView();

  it('LOOPBACK_CHALLENGE test case', function() {
    const deviceChallenge = {
      'challengeMethod': Enums.LOOPBACK_CHALLENGE,
      'domain': 'test_domain',
      'ports': [12345, 22222],
      'challengerequest': 'abcdfg12345',
      'probeTimeoutMillis': 100
    };
    spyOn(testView, 'getDeviceChallengePayload').and.callFake(() => deviceChallenge);
    let expectedAddArg = {};
    spyOn(testView, 'add').and.callFake((arg) => {expectedAddArg = arg;});
    spyOn(testView, 'doLoopback');
    spyOn(View, 'extend').and.callFake((extendArg) => {
      return extendArg;
    });

    doChallenge(testView);

    expect(testView.getDeviceChallengePayload).toHaveBeenCalled();
    expect(testView.title).toBe(loc('deviceTrust.sso.redirectText', 'login'));
    expect(expectedAddArg.className).toBe('loopback-content');
    expect(expectedAddArg.template.call()).toBe(hbs`<div class="spinner"></div>`.call());
    expect(testView.doLoopback).toHaveBeenCalledWith(deviceChallenge);
  });

  describe('LOOPBACK_CHALLENGE Chrome Local Network Access test cases', function() {
    let testView;
    let expectedAddArg = {};
    let deviceChallengeWithChromeLNADetails;
    let originalGetChromeLNAPermissionState;

    beforeEach(function() {
      testView = new TestView();
      deviceChallengeWithChromeLNADetails = {
        'challengeMethod': Enums.LOOPBACK_CHALLENGE,
        'domain': 'test_domain',
        'ports': [12345, 22222],
        'challengerequest': 'abcdfg12345',
        'probeTimeoutMillis': 100,
        'chromeLocalNetworkAccessDetails': {
          'chromeLNAHelpLink': 'https://okta.com',
          // WebView2 iframe enhancement (OKTA-1135857) explicitly off — exercises the
          // legacy upfront permission-check path. Only an explicit `false` keeps it;
          // an absent/true flag probes first (covered by the dedicated tests below).
          'iframeRenderedInWebView2ContextEnhancementEnabled': false
        }
      };
      spyOn(testView, 'getDeviceChallengePayload').and.callFake(() => deviceChallengeWithChromeLNADetails);
      spyOn(testView, 'removeChildren');
      spyOn(testView, 'add').and.callFake((arg) => {expectedAddArg = arg;});
      spyOn(testView, '$').and.callFake(() => ({ length: 1, text: jest.fn() }));
      spyOn(testView, 'doLoopback');
      spyOn(View, 'extend').and.callFake((extendArg) => {
        return extendArg;
      });
      testView.options = { appState: { get: () => undefined } };

      // Save original implementation to restore after tests
      originalGetChromeLNAPermissionState = BrowserFeatures.getChromeLNAPermissionState;
    });

    afterEach(function() {
      // Restore original implementation
      BrowserFeatures.getChromeLNAPermissionState = originalGetChromeLNAPermissionState;
    });

    function mockChromeLNAPermissionState(currPermissionState) {
      BrowserFeatures.getChromeLNAPermissionState = function(callback) {
        callback(currPermissionState);
      };
    }

    it.each(['prompt', 'granted'])('shows loopback view for "%s" permission state', function(permissionState) {
      mockChromeLNAPermissionState(permissionState);
      doChallenge(testView);
      expect(testView.title).toBe(loc('deviceTrust.sso.redirectText', 'login'));
      expect(expectedAddArg.className).toBe('loopback-content');
      expect(expectedAddArg.template.call()).toBe(hbs`<div class="spinner"></div>`.call());
    });

    it('shows loopback view for "denied" permission state when loopback is triggered by registered condition silent probe', function() {
      spyOn(testView.options.appState, 'get').and.callFake((key) => {
        // Make it explicit that we expect 'previousFormName' to be undefined in this case
        if (key === 'previousFormName') {
          return undefined;
        }
        return undefined;
      });
      mockChromeLNAPermissionState('denied');
      doChallenge(testView);
      expect(testView.title).toBe(loc('deviceTrust.sso.redirectText', 'login'));
      expect(expectedAddArg.className).toBe('loopback-content');
      expect(expectedAddArg.template.call()).toBe(hbs`<div class="spinner"></div>`.call());
    });

    it('shows remediation view for "denied" permission state when loopback is not triggered by registered condition silent probe', function() {
      spyOn(testView.options.appState, 'get').and.callFake((key) => {
        if (key === 'previousFormName') {
          return 'somePreviousFormName';
        }
        return undefined;
      });
      mockChromeLNAPermissionState('denied');

      expect(() => {
        doChallenge(testView);
      }).toThrowError(ChromeLNADeniedError);

      expect(testView.title).toBe(loc('chrome.lna.fastpass.requires.permission.title', 'login'));
      expect(expectedAddArg.options.title).toBe(loc('chrome.lna.error.title', 'login'));
      expect(expectedAddArg.options.content.options.chromeLNAHelpLink).toBe(deviceChallengeWithChromeLNADetails.chromeLocalNetworkAccessDetails.chromeLNAHelpLink);
    });

    // WebView2 iframe enhancement (OKTA-1135857): when enabled, doChallenge must
    // NOT check the LNA permission upfront — it probes first and only surfaces
    // remediation after the probe fails (handled in BaseOktaVerifyChallengeView).
    it('probes first and skips the upfront permission check when WebView2 iframe enhancement is enabled', function() {
      deviceChallengeWithChromeLNADetails.chromeLocalNetworkAccessDetails
        .iframeRenderedInWebView2ContextEnhancementEnabled = true;
      const permissionStateSpy = jest.fn();
      BrowserFeatures.getChromeLNAPermissionState = permissionStateSpy;

      doChallenge(testView);

      expect(permissionStateSpy).not.toHaveBeenCalled();
      expect(testView.title).toBe(loc('deviceTrust.sso.redirectText', 'login'));
      expect(expectedAddArg.className).toBe('loopback-content');
      expect(testView.doLoopback).toHaveBeenCalledWith(deviceChallengeWithChromeLNADetails);
    });

    // WebView2 iframe enhancement (OKTA-1135857): the enhancement is treated as
    // enabled unless the flag is explicitly false, so an absent flag must also
    // probe first — this preserves the new behavior if the backend later removes
    // the field from the response.
    it('probes first and skips the upfront permission check when the WebView2 iframe flag is absent', function() {
      delete deviceChallengeWithChromeLNADetails.chromeLocalNetworkAccessDetails
        .iframeRenderedInWebView2ContextEnhancementEnabled;
      const permissionStateSpy = jest.fn();
      BrowserFeatures.getChromeLNAPermissionState = permissionStateSpy;

      doChallenge(testView);

      expect(permissionStateSpy).not.toHaveBeenCalled();
      expect(testView.title).toBe(loc('deviceTrust.sso.redirectText', 'login'));
      expect(expectedAddArg.className).toBe('loopback-content');
      expect(testView.doLoopback).toHaveBeenCalledWith(deviceChallengeWithChromeLNADetails);
    });
  });

  it('CUSTOM_URI_CHALLENGE test case', function() {
    const deviceChallenge = {
      'challengeMethod': Enums.CUSTOM_URI_CHALLENGE,
      'href': 'testHref',
      'downloadHref': 'testDownloadHref'
    };
    spyOn(testView, 'getDeviceChallengePayload').and.callFake(() => deviceChallenge);
    spyOn(testView, 'doCustomURI');
    let expectedAddArgs = [];
    spyOn(testView, 'add').and.callFake((addArg) => {expectedAddArgs.push(addArg);});
    spyOn(View, 'extend').and.callFake((extendArg) => {
      return extendArg;
    });

    doChallenge(testView);

    expect(testView.getDeviceChallengePayload).toHaveBeenCalled();
    expect(testView.title).toBe(loc('customUri.title', 'login'));
    expect(testView.add).toHaveBeenCalledTimes(3);

    expect(expectedAddArgs[0].className).toBe('skinny-content');
    expect(expectedAddArgs[0].template.call()).toBe(hbs`
            <p>
              {{i18n code="customUri.required.content.prompt" bundle="login"}}
            </p>
          `.call());

    let expectedCreateButton = createButton({
      className: 'ul-button button button-wide button-primary',
      title: loc('customUri.required.content.button', 'login'),
      id: 'launch-ov',
      click: () => {
        testView.doCustomURI();
      }
    });
    expect(expectedAddArgs[1].className).toBe(expectedCreateButton.className);
    expect(expectedAddArgs[1].title).toBe(expectedCreateButton.title);
    expect(expectedAddArgs[1].id).toBe(expectedCreateButton.id);
    expectedAddArgs[1].prototype.click();
    expect(testView.doCustomURI).toHaveBeenCalledTimes(2);
    expect(expectedAddArgs[2].className).toBe('skinny-content');
    expect(expectedAddArgs[2].template.call()).toBe(hbs`
          <p>
            {{i18n code="customUri.required.content.download.title" bundle="login"}}
          </p>
          <p>
            <a href="{{downloadOVLink}}" target="_blank" id="download-ov" class="link">
              {{i18n code="customUri.required.content.download.linkText" bundle="login"}}
            </a>
          </p>
          `.call());
    expect(expectedAddArgs[2].getTemplateData().downloadOVLink).toBe(deviceChallenge.downloadHref);

    expect(testView.customURI).toBe(deviceChallenge.href);
  });

  it('UNIVERSAL_LINK_CHALLENGE test case', function() {
    const deviceChallenge = {
      'challengeMethod': Enums.UNIVERSAL_LINK_CHALLENGE,
      'href': 'testHref'
    };
    spyOn(testView, 'getDeviceChallengePayload').and.callFake(() => deviceChallenge);
    let expectedAddArgs = [];
    spyOn(testView, 'add').and.callFake((addArg) => {expectedAddArgs.push(addArg);});
    spyOn(View, 'extend').and.callFake((extendArg) => {
      return extendArg;
    });
    spyOn(Util, 'redirect');

    doChallenge(testView);

    expect(testView.getDeviceChallengePayload).toHaveBeenCalled();
    expect(testView.title).toBe(loc('universalLink.title', 'login'));

    expect(testView.add).toHaveBeenCalledTimes(2);
    expect(expectedAddArgs[0].className).toBe('universal-link-content');
    expect(expectedAddArgs[0].template.call()).toBe(hbs`
        <div class="spinner "></div>
        <div class="universalLinkContent ">If Okta Verify did not open automatically, tap Open Okta Verify.</div>
      `.call());
    let expectedCreateButton = createButton({
      className: 'hide ul-button button button-wide button-primary',
      title: loc('oktaVerify.open.button', 'login'),
      click: () => {
        // only window.location.href can open universal link in iOS/MacOS
        // other methods won't do, ex, AJAX get or form get (Util.redirectWithFormGet)
        Util.redirect(deviceChallenge.href);
      }
    });

    expect(expectedAddArgs[1].className).toBe(expectedCreateButton.className);
    expect(expectedAddArgs[1].title).toBe(expectedCreateButton.title);
    expectedAddArgs[1].prototype.click();
    expect(Util.redirect).toHaveBeenCalledWith(deviceChallenge.href);
  });

  describe.each([
    ['UNIVERSAL_LINK_CHALLENGE', Enums.UNIVERSAL_LINK_CHALLENGE, '.universalLinkContent'],
    ['APP_LINK_CHALLENGE', Enums.APP_LINK_CHALLENGE, '.appLinkContent'],
  ])('%s spinner (OKTA-1335415)', function(_name, challengeMethod, contentSelector) {
    let expectedAddArgs;
    let content;
    let button;

    beforeEach(function() {
      jest.useFakeTimers();
      expectedAddArgs = [];
      spyOn(testView, 'getDeviceChallengePayload').and.callFake(() => ({
        challengeMethod,
        'href': 'testHref'
      }));
      spyOn(testView, 'add').and.callFake((addArg) => {expectedAddArgs.push(addArg);});
      spyOn(View, 'extend').and.callFake((extendArg) => extendArg);
      spyOn(View.prototype, 'remove');

      // minimal stand-ins for the rendered content view and button
      const elements = {
        '.spinner': { addClass: jest.fn(), removeClass: jest.fn() },
        [contentSelector]: { addClass: jest.fn(), removeClass: jest.fn() },
      };
      content = {
        $: (selector) => elements[selector],
        elements,
        options: { appState: { trigger: jest.fn() } },
      };
      button = { $el: { removeClass: jest.fn() } };
    });

    afterEach(function() {
      jest.useRealTimers();
    });

    it('briefly shows the spinner before the prompt on the identifier flow', function() {
      doChallenge(testView, IDENTIFIER_FLOW);
      expectedAddArgs[0].postRender.call(content);
      expectedAddArgs[1].prototype.postRender.call(button);

      expect(content.elements['.spinner'].removeClass).toHaveBeenCalledWith('hide');
      expect(content.elements[contentSelector].removeClass).not.toHaveBeenCalled();
      expect(button.$el.removeClass).not.toHaveBeenCalled();

      jest.advanceTimersByTime(FASTPASS_FALLBACK_SPINNER_TIMEOUT);

      expect(content.elements['.spinner'].addClass).toHaveBeenCalledWith('hide');
      expect(content.elements[contentSelector].removeClass).toHaveBeenCalledWith('hide');
      expect(button.$el.removeClass).toHaveBeenCalledWith('hide');
      expect(content.options.appState.trigger)
        .toHaveBeenCalledWith('updateFooterLink', { label: loc('goback', 'login') });
    });

    it('shows the prompt without a spinner when Okta Verify was not launched', function() {
      doChallenge(testView);
      expectedAddArgs[0].postRender.call(content);
      expectedAddArgs[1].prototype.postRender.call(button);

      expect(content.elements['.spinner'].removeClass).not.toHaveBeenCalled();
      expect(content.elements[contentSelector].removeClass).toHaveBeenCalledWith('hide');
      expect(button.$el.removeClass).toHaveBeenCalledWith('hide');
    });

    it('does not update the footer link after the view is removed', function() {
      doChallenge(testView, IDENTIFIER_FLOW);
      expectedAddArgs[0].postRender.call(content);
      expectedAddArgs[0].remove.call(content);

      jest.advanceTimersByTime(FASTPASS_FALLBACK_SPINNER_TIMEOUT);

      expect(View.prototype.remove).toHaveBeenCalled();
      expect(content.options.appState.trigger).not.toHaveBeenCalled();
      expect(content.elements['.spinner'].addClass).not.toHaveBeenCalled();
    });
  });

  it('APP_LINK_CHALLENGE test case', function() {
    const deviceChallenge = {
      'challengeMethod': Enums.APP_LINK_CHALLENGE,
      'href': 'testHref'
    };
    spyOn(testView, 'getDeviceChallengePayload').and.callFake(() => deviceChallenge);
    let expectedAddArgs = [];
    spyOn(testView, 'add').and.callFake((addArg) => {expectedAddArgs.push(addArg);});
    spyOn(View, 'extend').and.callFake((extendArg) => {
      return extendArg;
    });

    doChallenge(testView);

    expect(testView.getDeviceChallengePayload).toHaveBeenCalled();
    expect(testView.title).toBe(loc('appLink.title', 'login'));

    expect(testView.add).toHaveBeenCalledTimes(2);
    expect(expectedAddArgs[0].className).toBe('app-link-content');
    expect(expectedAddArgs[0].template.call()).toBe(hbs`
      <div class="spinner "></div>
      <div class="appLinkContent ">If Okta Verify did not open automatically, tap Open Okta Verify.</div>
    `.call());
    let expectedCreateButton = createButton({
      className: 'hide al-button button button-wide button-primary',
      title: loc('oktaVerify.reopen.button', 'login'),
      click: () => {
        // only window.location.href can open universal link in iOS/MacOS
        // other methods won't do, ex, AJAX get or form get (Util.redirectWithFormGet)
        window.location.href = deviceChallenge.href;
      }
    });

    Object.defineProperty(window, 'location', {
      value: {
        href: 'href',
      }
    });

    expect(expectedAddArgs[1].className).toBe(expectedCreateButton.className);
    expect(expectedAddArgs[1].title).toBe(expectedCreateButton.title);
    expectedAddArgs[1].prototype.click();
    expect(window.location.href).toEqual(deviceChallenge.href);
  });

  it('CHROME_DTC test case', function() {
    const deviceChallenge = {
      'challengeMethod': Enums.CHROME_DTC,
      'href': 'testHref'
    };
    spyOn(testView, 'getDeviceChallengePayload').and.callFake(() => deviceChallenge);
    let expectedAddArg = {};
    spyOn(testView, 'add').and.callFake((arg) => {expectedAddArg = arg;});
    spyOn(testView, 'doChromeDTC');
    spyOn(View, 'extend').and.callFake((extendArg) => {
      return extendArg;
    });

    doChallenge(testView);

    expect(testView.getDeviceChallengePayload).toHaveBeenCalled();
    expect(testView.title).toBe(loc('deviceTrust.sso.redirectText', 'login'));
    expect(expectedAddArg.className).toBe('chrome-dtc-content');
    expect(expectedAddArg.template.call()).toBe(hbs`
            <div class="spinner"></div>
          `.call());
    expect(testView.doChromeDTC).toHaveBeenCalledWith(deviceChallenge);
  });

  describe('getBiometricsErrorOptions', function() {
    describe('with HTTP 400 error response (isMessageObj=false)', function() {
      it('returns null for non-biometrics error', function() {
        const error = {
          responseJSON: {
            errorSummaryKeys: ['some.other.error.key']
          }
        };
        const result = getBiometricsErrorOptions(error, false);
        expect(result).toBeNull();
        expect(_.isEmpty(result)).toBe(true);
      });

      it('returns formatted options for mobile biometrics error', function() {
        const error = {
          responseJSON: {
            errorSummaryKeys: ['oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.mobile']
          }
        };
        const result = getBiometricsErrorOptions(error, false);
        expect(result.type).toBe('error');
        expect(result.className).toBe('okta-verify-uv-callout-content');
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.title', 'login'));
        expect(result.subtitle).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.description', 'login'));
        expect(result.bullets).toHaveLength(3);
      });

      it.each([
        ['mobile', 'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.mobile'],
        ['desktop', 'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.desktop'],
      ])('returns screen lock options with 2 bullet points for %s biometrics_or_pin error', function(_name, key) {
        const error = {
          responseJSON: {
            errorSummaryKeys: [key]
          }
        };
        const result = getBiometricsErrorOptions(error, false);
        expect(result.type).toBe('error');
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.title', 'login'));
        expect(result.subtitle).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.description', 'login'));
        expect(result.bullets).toHaveLength(2);
      });

      it('gives the Windows copy precedence when a windows key and an or_pin key both arrive', function() {
        const error = {
          responseJSON: {
            errorSummaryKeys: [
              'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.desktop',
              'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows',
            ]
          }
        };
        const result = getBiometricsErrorOptions(error, false);
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows.title', 'login'));
      });

      it('returns formatted options for desktop biometrics error with 4 bullet points', function() {
        const error = {
          responseJSON: {
            errorSummaryKeys: ['oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.desktop']
          }
        };
        const result = getBiometricsErrorOptions(error, false);
        expect(result.type).toBe('error');
        expect(result.className).toBe('okta-verify-uv-callout-content');
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.title', 'login'));
        expect(result.bullets).toHaveLength(4);
      });

      it('returns Windows-specific formatted options for windows biometrics error', function() {
        const error = {
          responseJSON: {
            errorSummaryKeys: ['oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows']
          }
        };
        const result = getBiometricsErrorOptions(error, false);
        expect(result.type).toBe('error');
        expect(result.className).toBe('okta-verify-uv-callout-content');
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows.title', 'login'));
        expect(result.subtitle).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows.description', 'login'));
        expect(result.bullets).toHaveLength(2);
      });
    });

    describe('with global message object (isMessageObj=true)', function() {
      it('returns formatted options for mobile biometrics global message', function() {
        const messages = {
          value: [{
            message: 'biometrics error',
            i18n: {
              key: 'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.mobile',
            },
            class: 'ERROR'
          }]
        };
        const result = getBiometricsErrorOptions(messages, true);
        expect(result.type).toBe('error');
        expect(result.className).toBe('okta-verify-uv-callout-content');
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.title', 'login'));
        expect(result.bullets).toHaveLength(3);
      });

      it('returns formatted options for desktop biometrics global message with 4 bullet points', function() {
        const messages = {
          value: [{
            message: 'biometrics error',
            i18n: {
              key: 'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.desktop',
            },
            class: 'ERROR'
          }]
        };
        const result = getBiometricsErrorOptions(messages, true);
        expect(result.type).toBe('error');
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.title', 'login'));
        expect(result.bullets).toHaveLength(4);
      });

      it('returns Windows-specific formatted options for windows biometrics global message', function() {
        const messages = {
          value: [{
            message: 'windows hello error',
            i18n: {
              key: 'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows',
            },
            class: 'ERROR'
          }]
        };
        const result = getBiometricsErrorOptions(messages, true);
        expect(result.type).toBe('error');
        expect(result.className).toBe('okta-verify-uv-callout-content');
        expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows.title', 'login'));
        expect(result.subtitle).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics.windows.description', 'login'));
        expect(result.bullets).toHaveLength(2);
      });

      it.each([
        ['mobile', 'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.mobile'],
        ['desktop', 'oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.desktop'],
      ])('returns screen lock options with 2 bullet points for %s biometrics_or_pin global message',
        function(_name, key) {
          const messages = {
            value: [{
              message: 'screen lock error',
              i18n: {
                key,
              },
              class: 'ERROR'
            }]
          };
          const result = getBiometricsErrorOptions(messages, true);
          expect(result.type).toBe('error');
          expect(result.className).toBe('okta-verify-uv-callout-content');
          expect(result.title).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.title', 'login'));
          expect(result.subtitle).toBe(loc('oie.authenticator.oktaverify.method.fastpass.verify.enable.biometrics_or_pin.description', 'login'));
          expect(result.bullets).toHaveLength(2);
        });

      it('returns null for non-biometrics global message', function() {
        const messages = {
          value: [{
            message: 'some other error',
            i18n: {
              key: 'some.other.key',
            },
            class: 'ERROR'
          }]
        };
        const result = getBiometricsErrorOptions(messages, true);
        expect(result).toBeNull();
        expect(_.isEmpty(result)).toBe(true);
      });
    });
  });

  describe('getFastPassEnrollmentOnOtherDeviceErrorOptions', function() {
    it('returns callout options rendering the description and numbered steps', function() {
      const error = {
        responseJSON: {
          errorSummary: 'To continue, ... 1. ... 2. ... 3. ...',
          errorSummaryKeys: ['idx.only.fastpass.enrollment.on.other.device.error'],
        },
      };
      const result = getFastPassEnrollmentOnOtherDeviceErrorOptions(error);
      expect(result.type).toBe('error');
      expect(result.className).toBe('okta-verify-uv-callout-content');

      const content = result.content.render();
      expect(content.$('p').text()).toBe(
        loc('idx.only.fastpass.enrollment.on.other.device.error.description', 'login'));
      expect(content.$('ol li').map((i, el) => el.textContent).get()).toEqual([
        loc('idx.only.fastpass.enrollment.on.other.device.error.step1', 'login'),
        loc('idx.only.fastpass.enrollment.on.other.device.error.step2', 'login'),
        loc('idx.only.fastpass.enrollment.on.other.device.error.step3', 'login'),
      ]);
    });

    it('returns null for other errors', function() {
      const error = {
        responseJSON: {
          errorSummary: 'some other error',
          errorSummaryKeys: ['some.other.key'],
        },
      };
      expect(getFastPassEnrollmentOnOtherDeviceErrorOptions(error)).toBeNull();
      expect(getFastPassEnrollmentOnOtherDeviceErrorOptions({})).toBeNull();
    });

    it('returns callout options when the key is in IDX messages', function() {
      const messages = {
        value: [{
          message: 'To continue, ... 1. ... 2. ... 3. ...',
          i18n: { key: 'idx.only.fastpass.enrollment.on.other.device.error' },
          class: 'ERROR',
        }],
      };
      const result = getFastPassEnrollmentOnOtherDeviceErrorOptions(messages, true);
      expect(result.type).toBe('error');
      expect(result.content.render().$('ol li').length).toBe(3);
    });

    it('returns null when IDX messages do not contain the key', function() {
      const messages = { value: [{ message: 'other', i18n: { key: 'some.other.key' }, class: 'ERROR' }] };
      expect(getFastPassEnrollmentOnOtherDeviceErrorOptions(messages, true)).toBeNull();
      expect(getFastPassEnrollmentOnOtherDeviceErrorOptions(undefined, true)).toBeNull();
    });
  });

});
