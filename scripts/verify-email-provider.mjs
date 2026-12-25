import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(resolve('apps/web/package.json'));
require('@next/env').loadEnvConfig(resolve('apps/web'), false, { info() {}, error() {} });
const { Resend } = require('resend');
if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not available.');
const resend = new Resend(process.env.RESEND_API_KEY);
const domains = await resend.domains.list();
const webhooks = await resend.webhooks.list();
console.log(JSON.stringify({
  checkedAt: new Date().toISOString(),
  domainAccess: domains.error ? { error: domains.error.name, message: domains.error.message } : 'ok',
  domains: domains.data?.data.filter(domain => domain.name === 'cardshownation.com').map(domain => ({ name: domain.name, status: domain.status, region: domain.region })),
  webhookAccess: webhooks.error ? { error: webhooks.error.name, message: webhooks.error.message } : 'ok',
  webhooks: webhooks.data?.data.filter(hook => new URL(hook.endpoint).hostname.endsWith('cardshownation.com')).map(hook => ({ endpoint: hook.endpoint, status: hook.status, events: hook.events })),
}, null, 2));
