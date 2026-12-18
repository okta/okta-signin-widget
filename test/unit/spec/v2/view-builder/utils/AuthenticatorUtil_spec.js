import {
  removeRequirementsFromError,
  getAuthenticatorDisplayName,
  getAuthenticatorDataForVerification,
  getAuthenticatorDataForEnroll,
  getIconClassNameForBeacon,
  getWebAuthnTitle,
  getWebAuthnAdditionalInstructions,
  isPhishingResistantMethod,
  partitionPhishingResistant,
} from 'v2/view-builder/utils/AuthenticatorUtil';
import {
  getWebAuthnI18nKey,
  WEBAUTHN_DISPLAY_NAMES,
} from 'util/webauthnDisplayNameUtils';

describe('v2/utils/AuthenticatorUtil', function() {
  it('filters requirements from password error', function() {
    const errorJSON = {
      'errorCauses': [
        {
          'property': 'credentials.passcode',
          'errorKey': ['password.passwordRequirementsNotMet'],
          'errorSummary': [
            'Password requirements were not met. Password requirements: at least 8 characters, a lowercase letter, an uppercase letter, a number, a symbol, no parts of your username, does not include your first name, does not include your last name. Your password cannot be any of your last 4 passwords. At least 2 hour(s) must have elapsed since you last changed your password.'
          ]
        }
      ],
      'errorSummary': ''
    };
    const result = removeRequirementsFromError(errorJSON);
    expect(result).toEqual({
      'errorCauses': [
        {
          'property': 'credentials.passcode',
          'errorKey': ['password.passwordRequirementsNotMet'],
          'errorSummary': 'Password requirements were not met'
        }
      ],
      'errorSummary': ''
    });
  });

  it('does not change anything if the error is not "requirements missing" error message', function() {
    const errorJSON = {
      'errorCauses': [
        {
          'property': 'credentials.passcode',
          'errorSummary': [
            'This password was found in a list of commonly used passwords. Please try another password.'
          ]
        }
      ],
      'errorSummary': ''
    };
    const result = removeRequirementsFromError(errorJSON);
    expect(result).toEqual({
      'errorCauses': [
        {
          'property': 'credentials.passcode',
          'errorSummary': 'This password was found in a list of commonly used passwords. Please try another password.'
        }
      ],
      'errorSummary': ''
    });
  });

  it('getAuthenticatorDisplayName returns displayName from remediation', function() {
    const remediation = {
      'relatesTo': {
        'value': {
          'displayName': 'authenticator name'
        }
      }
    };
    expect(getAuthenticatorDisplayName(remediation)).toEqual('authenticator name');
  });

  it('shows nickname when available from remediation', function() {
    const authenticator = {
      'authenticatorKey': 'phone_number',
      'relatesTo': {
        'nickname': 'authenticator nickname'
      }
    };
    expect(getAuthenticatorDataForVerification(authenticator).nickname).toEqual('authenticator nickname');
  });

  describe('WebAuthn displayName-based i18n key mapping', function() {
    describe('getWebAuthnI18nKey', function() {
      const mockKeyMap = {
        DEFAULT: 'default.key',
        PASSKEYS: 'passkeys.key',
        CUSTOM: 'custom.key',
      };

      it('returns DEFAULT key when displayName is undefined', function() {
        expect(getWebAuthnI18nKey(mockKeyMap, undefined)).toBe('default.key');
      });

      it('returns DEFAULT key when displayName is null', function() {
        expect(getWebAuthnI18nKey(mockKeyMap, null)).toBe('default.key');
      });

      it('returns DEFAULT key when displayName matches DEFAULT constant', function() {
        expect(getWebAuthnI18nKey(mockKeyMap, WEBAUTHN_DISPLAY_NAMES.DEFAULT)).toBe('default.key');
      });

      it('returns PASSKEYS key when displayName matches PASSKEYS constant', function() {
        expect(getWebAuthnI18nKey(mockKeyMap, WEBAUTHN_DISPLAY_NAMES.PASSKEYS)).toBe('passkeys.key');
      });

      it('returns CUSTOM key when displayName is a custom value', function() {
        expect(getWebAuthnI18nKey(mockKeyMap, 'My Custom Authenticator')).toBe('custom.key');
      });
    });

    describe('getWebAuthnTitle', function() {
      it('returns correct title for DEFAULT displayName in enroll flow', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              displayName: WEBAUTHN_DISPLAY_NAMES.DEFAULT,
            }
          }
        };
        const title = getWebAuthnTitle(currentViewState, false);
        expect(title).toBe('Set up security key or biometric authenticator');
      });

      it('returns correct title for PASSKEYS displayName in enroll flow', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              displayName: WEBAUTHN_DISPLAY_NAMES.PASSKEYS,
            }
          }
        };
        const title = getWebAuthnTitle(currentViewState, false);
        expect(title).toBe('Set up a passkey');
      });

      it('returns correct title with custom displayName in enroll flow', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              displayName: 'YubiKey',
            }
          }
        };
        const title = getWebAuthnTitle(currentViewState, false);
        expect(title).toBe('Set up YubiKey');
      });

      it('returns correct title for DEFAULT displayName in verify flow', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              displayName: WEBAUTHN_DISPLAY_NAMES.DEFAULT,
            }
          }
        };
        const title = getWebAuthnTitle(currentViewState, true);
        expect(title).toBe('Verify with Security Key or Biometric Authenticator');
      });

      it('returns correct title for PASSKEYS displayName in verify flow', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              displayName: WEBAUTHN_DISPLAY_NAMES.PASSKEYS,
            }
          }
        };
        const title = getWebAuthnTitle(currentViewState, true);
        expect(title).toBe('Verify with a passkey');
      });

      it('returns correct title with custom displayName in verify flow', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              displayName: 'TouchID',
            }
          }
        };
        const title = getWebAuthnTitle(currentViewState, true);
        expect(title).toBe('Verify with TouchID');
      });

      it('handles missing displayName gracefully', function() {
        const currentViewState = {
          relatesTo: {
            value: {}
          }
        };
        const title = getWebAuthnTitle(currentViewState, false);
        expect(title).toBe('Set up security key or biometric authenticator');
      });
    });

    describe('getWebAuthnAdditionalInstructions', function() {
      it('returns description when description is present', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              description: 'Some description',
            }
          }
        };
        expect(getWebAuthnAdditionalInstructions(currentViewState)).toBe('Some description');
      });

      it('returns null when description is not present', function() {
        const currentViewState = {
          relatesTo: {
            value: {
              displayName: 'My Custom Authenticator',
            }
          }
        };
        expect(getWebAuthnAdditionalInstructions(currentViewState)).toBeNull();
      });

      it('returns null when currentViewState is empty', function() {
        expect(getWebAuthnAdditionalInstructions({})).toBeNull();
      });
    });

    describe('getAuthenticatorDataForEnroll - WebAuthn cases', function() {
      it('returns correct data for DEFAULT displayName', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: WEBAUTHN_DISPLAY_NAMES.DEFAULT,
          }
        };
        const data = getAuthenticatorDataForEnroll(authenticator);
        expect(data.description).toBe('Use a security key or a biometric authenticator to sign in');
        expect(data.iconClassName).toBe('mfa-webauthn');
        expect(data.ariaLabel).toBe('Set up Security Key or Biometric Authenticator.');
      });

      it('returns correct data for PASSKEYS displayName', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: WEBAUTHN_DISPLAY_NAMES.PASSKEYS,
          }
        };
        const data = getAuthenticatorDataForEnroll(authenticator);
        expect(data.description).toBe('Use a passkey to sign in with biometrics or a security key.');
        expect(data.iconClassName).toBe('mfa-passkeys');
        expect(data.ariaLabel).toBe('Set up a passkey.');
      });

      it('returns correct data for custom displayName without description', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: 'YubiKey',
          }
        };
        const data = getAuthenticatorDataForEnroll(authenticator);
        // Falls back to DEFAULT description
        expect(data.description).toBe('Use a security key or a biometric authenticator to sign in');
        expect(data.iconClassName).toBe('mfa-webauthn');
        expect(data.ariaLabel).toBe('Set up YubiKey.');
      });

      it('returns correct data for custom displayName with description', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: 'YubiKey',
            description: 'Insert your YubiKey to authenticate.',
          }
        };
        const data = getAuthenticatorDataForEnroll(authenticator);
        expect(data.description).toBe('Insert your YubiKey to authenticate.');
        expect(data.iconClassName).toBe('mfa-webauthn');
        expect(data.ariaLabel).toBe('Set up YubiKey.');
      });
    });

    describe('getAuthenticatorDataForEnroll - NFC cases', function() {
      it('returns the default description when no custom description is set', function() {
        const authenticator = {
          authenticatorKey: 'nfc_pin',
          label: 'NFC',
          relatesTo: {
            displayName: 'NFC',
          }
        };
        const data = getAuthenticatorDataForEnroll(authenticator);
        expect(data.description).toBe('Add your NFC device and create a PIN.');
        expect(data.noTranslateClassName).toBe('');
        expect(data.iconClassName).toBe('mfa-nfc-pin');
        expect(data.ariaLabel).toBe('Set up NFC.');
      });

      it('returns the custom description when one is set', function() {
        const authenticator = {
          authenticatorKey: 'nfc_pin',
          label: 'Badge',
          relatesTo: {
            displayName: 'Badge',
            description: 'Tap your badge',
          }
        };
        const data = getAuthenticatorDataForEnroll(authenticator);
        expect(data.description).toBe('Tap your badge');
        expect(data.noTranslateClassName).toBe('no-translate');
        expect(data.ariaLabel).toBe('Set up Badge.');
      });
    });

    describe('getAuthenticatorDataForVerification - NFC cases', function() {
      it('returns the default description when no custom description is set', function() {
        const authenticator = {
          authenticatorKey: 'nfc_pin',
          label: 'NFC',
          relatesTo: {
            displayName: 'NFC',
          }
        };
        const data = getAuthenticatorDataForVerification(authenticator);
        expect(data.description).toBe('Tap your NFC device and enter your PIN');
        expect(data.noTranslateClassName).toBe('');
        expect(data.ariaLabel).toBe('Select NFC.');
      });

      it('returns the custom description when one is set', function() {
        const authenticator = {
          authenticatorKey: 'nfc_pin',
          label: 'Badge',
          relatesTo: {
            displayName: 'Badge',
            description: 'Tap your badge',
          }
        };
        const data = getAuthenticatorDataForVerification(authenticator);
        expect(data.description).toBe('Tap your badge');
        expect(data.noTranslateClassName).toBe('no-translate');
        expect(data.ariaLabel).toBe('Select Badge.');
      });
    });

    describe('getAuthenticatorDataForVerification - WebAuthn cases', function() {
      it('returns empty description for verify flow regardless of displayName', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: WEBAUTHN_DISPLAY_NAMES.DEFAULT,
          }
        };
        const data = getAuthenticatorDataForVerification(authenticator);
        expect(data.description).toBe('');
      });

      it('returns correct ariaLabel for DEFAULT displayName in verify', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: WEBAUTHN_DISPLAY_NAMES.DEFAULT,
          }
        };
        const data = getAuthenticatorDataForVerification(authenticator);
        expect(data.ariaLabel).toBe('Select Security Key or Biometric Authenticator.');
      });

      it('returns correct ariaLabel for PASSKEYS displayName in verify', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: WEBAUTHN_DISPLAY_NAMES.PASSKEYS,
          }
        };
        const data = getAuthenticatorDataForVerification(authenticator);
        expect(data.ariaLabel).toBe('Select a passkey.');
      });

      it('returns correct ariaLabel for custom displayName in verify', function() {
        const authenticator = {
          authenticatorKey: 'webauthn',
          relatesTo: {
            displayName: 'TouchID',
          }
        };
        const data = getAuthenticatorDataForVerification(authenticator);
        expect(data.ariaLabel).toBe('Select TouchID.');
      });
    });

    describe('getIconClassNameForBeacon - WebAuthn displayName', function() {
      it('returns mfa-passkeys when authenticator is webauthn and displayName is Passkeys', function() {
        expect(getIconClassNameForBeacon('webauthn', undefined, WEBAUTHN_DISPLAY_NAMES.PASSKEYS)).toBe('mfa-passkeys');
      });

      it('returns mfa-webauthn when authenticator is webauthn and displayName is DEFAULT', function() {
        expect(getIconClassNameForBeacon('webauthn', undefined, WEBAUTHN_DISPLAY_NAMES.DEFAULT)).toBe('mfa-webauthn');
      });

      it('returns mfa-webauthn when authenticator is webauthn and displayName is undefined', function() {
        expect(getIconClassNameForBeacon('webauthn', undefined, undefined)).toBe('mfa-webauthn');
      });

      it('returns mfa-webauthn when authenticator is webauthn and displayName is custom', function() {
        expect(getIconClassNameForBeacon('webauthn', undefined, 'YubiKey')).toBe('mfa-webauthn');
      });

      it('does not affect non-webauthn authenticators', function() {
        expect(getIconClassNameForBeacon('okta_email', undefined, WEBAUTHN_DISPLAY_NAMES.PASSKEYS)).toBe('mfa-okta-email');
      });
    });
  });

  describe('phishing resistant helpers', () => {
    const authenticators = [
      { id: 'aut_webauthn', methods: [{ type: 'webauthn', phishingResistantCapable: true }] },
      { id: 'okta_verify', methods: [
        { type: 'push' }, { type: 'totp' }, { type: 'signed_nonce', phishingResistantCapable: true },
      ] },
    ];

    it('joins on the authenticator id, not an enrollment id', () => {
      expect(isPhishingResistantMethod({ authenticators, authenticatorId: 'aut_webauthn' })).toBe(true);
      expect(isPhishingResistantMethod({ authenticators, authenticatorId: 'enrollment_id_1' })).toBe(false);
    });

    it('matches on method type', () => {
      const args = { authenticators, authenticatorId: 'okta_verify' };
      expect(isPhishingResistantMethod({ ...args, methodType: 'push' })).toBe(false);
      expect(isPhishingResistantMethod({ ...args, methodType: 'signed_nonce' })).toBe(true);
    });

    it('ignores deviceKnown for FastPass', () => {
      [true, false, undefined].forEach((deviceKnown) => {
        expect(isPhishingResistantMethod({
          authenticators, authenticatorId: 'okta_verify', methodType: 'signed_nonce', deviceKnown,
        })).toBe(true);
      });
    });

    it('returns false without authenticators', () => {
      expect(isPhishingResistantMethod({ authenticatorId: 'x' })).toBe(false);
    });

    it('partitions mixed lists, keeping order', () => {
      const a = { id: 'a', phishingResistant: true };
      const b = { id: 'b' };
      const c = { id: 'c', phishingResistant: true };
      expect(partitionPhishingResistant([b, a, c])).toEqual({ items: [a, c], moreItems: [b] });
    });

    it('keeps a flat list when only one kind is present', () => {
      const b = { id: 'b' };
      expect(partitionPhishingResistant([b])).toEqual({ items: [b] });
      const a = { id: 'a', phishingResistant: true };
      expect(partitionPhishingResistant([a])).toEqual({ items: [a] });
    });
  });
});
