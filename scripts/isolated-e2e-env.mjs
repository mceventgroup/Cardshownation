import { resolve } from "node:path";

export function configureIsolatedE2E() {
  const value = process.env.E2E_DATABASE_URL;
  if (!value) throw new Error("Set E2E_DATABASE_URL to a disposable loopback Postgres database named csn_e2e.");
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/csn_e2e' || url.search || url.hash) {
    throw new Error("Account E2E refuses non-loopback databases, alternate database names, and URL options.");
  }
  if (process.env.E2E_BASE_URL) throw new Error("Account E2E must start its own isolated local server.");
  Object.assign(process.env, {
    DATABASE_URL: value, DIRECT_URL: value, DATABASE_TRANSPORT: 'postgres',
    CSN_DATA_MODE: 'live', NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3101',
    USER_SESSION_SECRET: 'isolated-e2e-member-secret-at-least-32-characters',
    ADMIN_SESSION_SECRET: 'isolated-e2e-admin-secret-at-least-32-characters',
    PROMOTER_SESSION_SECRET: 'isolated-e2e-promoter-secret-at-least-32-characters',
    MODERATOR_SESSION_SECRET: 'isolated-e2e-moderator-secret-at-least-32-characters',
    SIGNUP_EMAIL_VERIFICATION_REQUIRED: 'true', EMAIL_SUPPRESSION_CHECK_DISABLED: '0',
    RESEND_API_KEY: 're_isolated_test_no_delivery', RESEND_FROM_EMAIL: 'Test <noreply@example.test>',
    E2E_MAIL_DIR: resolve('test-results/isolated-mail'),
    NEXT_DIST_DIR: '.next-accounts-e2e',
  });
}
