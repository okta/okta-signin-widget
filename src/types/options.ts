// Minimum TypeScript Version: 3.8

import { OktaAuthOptions } from '@okta/okta-auth-js';
import {
  SimpleCallback,
  RenderResult,
  RenderError,
} from './results';
import { RegistrationOptions } from './registration';
import { WidgetOktaAuthInterface } from './authClient';

export interface WidgetOptions
  extends Partial<
    Pick<OktaAuthOptions,
      'issuer' | 
      'clientId' | 
      'redirectUri' |
      'state' | 
      'scopes' |
      'codeChallenge' |
      'codeChallengeMethod' |
      'flow'
    >
  > 
{
  el?: string;
  
  // OIDC
  nonce?: string;     // nonce is not a member of OktaAuthOptions
  oAuthTimeout?: number;

  // Auth client
  authParams?: AuthParams;
  authClient?: WidgetOktaAuthInterface;

  // Basic config options
  baseUrl?: string;
  logo?: string;
  logoText?: string;
  helpSupportNumber?: string;
  brandName?: string;
  // Username and password
  username?: string;
  transformUsername?: (username: string, operation: UserOperation) => string;
  processCreds?: (creds: Creds, callback?: SimpleCallback) => void;
  // Language and text
  language?: LanguageCode | LanguageCallback | string;
  i18n?: any; // TODO
  // {
  //   [languageCode in LanguageCode]?: {
  //     [propertyKey: string]: string;
  //   };
  // };
  assets?: {
    baseUrl?: string;
    rewrite?: (assetPath: string) => string;
  };
  // Colors
  colors?: any; // TODO
  // {
  //   [colorKey in ColorKey]?: string;
  // };
  // Links
  helpLinks?: {
    help?: string;
    forgotPassword?: string;
    factorPage?: Link;
    unlock?: string;
    custom?: Array<Link>;
    gracePeriodRequiredSoon?: Link;
  };
  signOutLink?: string;
  // Buttons
  customButtons?: Array<CustomButton>;
  // Registration
  registration?: RegistrationOptions;
  policyId?: string;
  // Feature flags
  features?: any; // TODO
  // {
  //   [featureKey in Feature]?: boolean;
  // };

  // IdP
  idps?: Array<SocialIdp | CustomIdp>;
  idpDisplay?: IdpDisplay;
  idpDiscovery?: {
    requestContext?: string;
  };
  // Smart Card IdP (X509)
  piv?: Piv;
  // Bootstrapping
  recoveryToken?: string;
  stateToken?: string;
  relayState?: string;
  // Callbacks
  globalSuccessFn?: (res: RenderResult) => void;
  globalErrorFn?: (res: RenderError) => void;
  // IDX
  apiVersion?: string;
  // Consent
  consent?: {
    cancel?: SimpleCallback;
  };
  useClassicEngine?: boolean;
  hooks?: HooksOptions;
  proxyIdxResponse?: any;
  // hCaptcha options
  hcaptcha?: {
    // script source URI
    scriptSource?: string;
    // query params for script source URI
    scriptParams?: Record<string, string>;
  };
  // reCAPTCHA options
  recaptcha?: {
    scriptSource?: string;
  };
  // User feedback -> Okta (Gen3 only). For the Okta-hosted sign-in page only: the
  // feedback UI renders only when `enabled` is true AND the page runs Okta's own
  // Sentry wrapper (`@okta/sentry-wrapper`, configured by Okta via
  // `window.okta.sentry`). Setting it on an embedded widget has no effect, so
  // feedback can never be sent to a host page's own Sentry project.
  feedback?: {
    enabled?: boolean;
  };
  // Auth-flow latency tracing -> Okta (Gen3 only). Okta-hosted sign-in page
  // only, like `feedback`: has no effect without Okta's Sentry wrapper.
  tracing?: {
    enabled?: boolean;
    // fraction of sign-in flows traced (0..1), default 0
    sampleRate?: number;
  };

  /**
   * @deprecated since version 7.0
   */
  useInteractionCodeFlow?: boolean;
}

// Auth params
export interface AuthParams extends OktaAuthOptions {
  display?: Display;
  nonce?: string;
  authScheme?: string;
}
type Display =
  'popup' |
  'page';

// Render options
export type RenderOptions = Omit<WidgetOptions,
  'authClient' |
  'hooks'
>

// IdPs
interface SocialIdp {
  type: string;
  id: string;
}
interface CustomIdp {
  text: string;
  id: string;
  className?: string;
}
type IdpDisplay =
  'PRIMARY' |
  'SECONDARY';
interface Piv {
  certAuthUrl: string;
  text?: string;
  className?: string;
  isCustomDomain?: boolean;
}

// Types for config
export type UserOperation =
  'PRIMARY_AUTH' |
  'FORGOT_PASSWORD' |
  'UNLOCK_ACCOUNT';

interface Creds {
  username: string;
  password: string;
}

export type LanguageCode =
  'cs' | // Czech
  'da' | // Danish
  'de' | // German
  'el' | // Greek
  'en' | // English
  'es' | // Spanish
  'eu' | // Basque
  'fi' | // Finnish
  'fr' | // French
  'ht' | // Haitian Creole
  'hu' | // Hungarian
  'id' | // Indonesian
  'it' | // Italian
  'ja' | // Japanese
  'ko' | // Korean
  'ms' | // Malaysian
  'nb' | // Norwegian
  'nl-NL' | // Dutch
  'pl' | // Polish
  'pt-BR' | // Portuguese (Brazil)
  'ro' | // Romanian
  'ru' | // Russian
  'sv' | // Swedish
  'th' | // Thai
  'tr' | // Turkish
  'uk' | // Ukrainian
  'zh-CN' | // Chinese (PRC)
  'zh-TW'; // Chinese

export type LanguageCallback = (supportedLanguages: Array<LanguageCode>, userLanguages: Array<string>) => LanguageCode;

export type ColorKey = 'brand';

export type LinkTarget =
  '_blank' |
  '_self' |
  '_parent' |
  '_top';
export interface Link {
  text: string;
  href: string;
  target?: LinkTarget;
}

export interface CustomButton {
  click: SimpleCallback;
  title?: string;
  i18nKey?: string;
  className?: string;
}

export type Feature =
  'router' |
  'securityImage' |
  'rememberMe' |
  'autoPush' |
  'smsRecovery' |
  'callRecovery' |
  'emailRecovery' |
  'webauthn' |
  'selfServiceUnlock' |
  'multiOptionalFactorEnroll' |
  'deviceFingerprinting' |
  'hideSignOutLinkInMFA' |
  'hideBackToSignInForReset' |
  'customExpiredPassword' |
  'registration' |
  'idpDiscovery' |
  'passwordlessAuth' |
  'showPasswordToggleOnSignInPage' |
  'trackTypingPattern' |
  'redirectByFormSubmit' |
  'sameDeviceOVEnrollmentEnabled' |
  'useDeviceFingerprintForSecurityImage' |
  'showPasswordRequirementsAsHtmlList' |
  'mfaOnlyFlow';

export type HookFunction = () => Promise<void> | void;
export interface HookDefinition {
  before?: HookFunction[];
  after?: HookFunction[];
}
export type HookType = keyof HookDefinition;
export interface HooksOptions {
  [name: string]: HookDefinition;
}

type SignIn = {
  stateToken: string,
}
export interface OktaData {
  signIn: SignIn
}
