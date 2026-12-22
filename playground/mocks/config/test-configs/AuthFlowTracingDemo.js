// Mock flows for the gen3 auth-flow tracing (`tracing` option, see
// src/v3/src/util/sentryAuthTrace.ts). Each flow reaches SUCCESS, so the trace has
// a root `auth.flow` (introspect), `auth.step` children, and `auth.flow.total`.
//
// Usage: set `tracing: { enabled: true, sampleRate: 1 }` and `sentryWrapper.dsn`
// in .widgetrc.js, then replace `mocks: idx` at the bottom of ../responseConfig.js
// with one of:
//   mocks: Test.AuthFlowTracingDemo.passwordSuccessMock    // factor okta_password
//   mocks: Test.AuthFlowTracingDemo.oktaVerifyPushMfaMock  // password, then OV push (polls merged)
//
// Ends on the plain `success` mock (redirect), which works with the playground's
// stateToken bootstrap; `success-with-interaction-code` needs the OAuth flow.

// username -> password -> success
const passwordSuccessMock = {
  '/idp/idx/introspect': [
    'identify'
  ],
  '/idp/idx/identify': [
    'authenticator-verification-password'
  ],
  '/idp/idx/challenge/answer': [
    'success'
  ],
};

// username -> password -> pick Okta Verify -> push (polls "waiting" twice, then
// approved) -> success. The polls become one `auth.step` with pollCount 3.
const oktaVerifyPushMfaMock = {
  '/idp/idx/introspect': [
    'identify'
  ],
  '/idp/idx/identify': [
    'authenticator-verification-password'
  ],
  '/idp/idx/challenge/answer': [
    'authenticator-verification-select-authenticator'
  ],
  '/idp/idx/challenge': [
    'authenticator-verification-okta-verify-push'
  ],
  '/idp/idx/challenge/poll': [
    'authenticator-verification-okta-verify-push',
    'authenticator-verification-okta-verify-push',
    'success'
  ],
};

module.exports = {
  passwordSuccessMock,
  oktaVerifyPushMfaMock,
};
