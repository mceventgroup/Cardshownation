// Loaded only by the isolated test process. No email interception ships in the app.
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const dbUrl = new URL(process.env.DATABASE_URL);
if (process.env.RESEND_API_KEY !== 're_isolated_test_no_delivery' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(dbUrl.hostname) || dbUrl.pathname !== '/csn_e2e') {
  throw new Error('Email capture requires the disposable account E2E environment.');
}
const originalFetch = globalThis.fetch;
globalThis.fetch = async function(input, init) {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname === 'api.resend.com') {
    if (url.pathname !== '/emails' || init?.method?.toUpperCase() !== 'POST') {
      throw new Error('Unexpected Resend request in account E2E.');
    }
    const message = JSON.parse(init.body);
    const recipients = Array.isArray(message.to) ? message.to : [message.to];
    if (!recipients.every(email => email.endsWith('@example.test'))) throw new Error('Unexpected test recipient.');
    const id = randomUUID();
    mkdirSync(process.env.E2E_MAIL_DIR, { recursive: true });
    writeFileSync(join(process.env.E2E_MAIL_DIR, `${id}.json`), JSON.stringify(message));
    return new Response(JSON.stringify({ id }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  return originalFetch(input, init);
};
