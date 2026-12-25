import { expect, test, type Page } from '@playwright/test';
import { randomUUID, createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '../packages/db/generated/prisma-client';
import { hashPassword } from '../apps/web/lib/passwords';

const databaseUrl = new URL(process.env.DATABASE_URL!);
if (!['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname) || databaseUrl.pathname !== '/csn_e2e') {
  throw new Error('Account tests require the guarded isolated configuration.');
}
const db = new PrismaClient();
const password = 'Disposable-test-password-123!';
const nextPassword = 'Disposable-replacement-456!';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

async function login(page: Page, email: string, secret = password, path = '/login?from=/account') {
  await page.goto(path);
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function mailLink(email: string, pathname: string) {
  let link = '';
  await expect.poll(() => {
    for (const file of readdirSync(process.env.E2E_MAIL_DIR!)) {
      const mail = JSON.parse(readFileSync(join(process.env.E2E_MAIL_DIR!, file), 'utf8'));
      if (!(Array.isArray(mail.to) ? mail.to : [mail.to]).includes(email)) continue;
      const links = `${mail.html ?? ''} ${mail.text ?? ''}`.match(/http:\/\/127\.0\.0\.1:3101\/[^\s"<>]+/g) ?? [];
      link = links.find((value: string) => new URL(value).pathname === pathname) ?? link;
    }
    return Boolean(link);
  }).toBe(true);
  return link;
}

test.afterAll(async () => { await db.$disconnect(); });
test.beforeAll(async () => { await db.rateLimitBucket.deleteMany(); });
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) console.log('Failed page:', page.url(), (await page.locator('body').innerText({ timeout: 5000 })).slice(-6000));
});

test('signup, captured verification email, single-use reset, session invalidation, unsubscribe and deletion', async ({ page, browser }) => {
  const email = `member-${randomUUID()}@example.test`;
  await page.goto('/account/signup');
  await page.locator('input[name=name]').fill('Disposable Test Member');
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.locator('input[name=confirmPassword]').fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/sent=1/);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  expect(user.emailVerifiedAt).toBeNull();
  expect(user.passwordHash).not.toBe(password);
  const verifyLink = await mailLink(email, '/account/verify');
  const rawToken = new URL(verifyLink).searchParams.get('token')!;
  expect(await db.emailVerificationToken.findUnique({ where: { token: rawToken } })).toBeNull();
  expect(await db.emailVerificationToken.findUnique({ where: { token: hash(rawToken) } })).not.toBeNull();
  await login(page, email);
  await expect(page).toHaveURL(/error=unverified/);
  await page.goto(verifyLink);
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  const oldContext = await browser.newContext({ storageState: await page.context().storageState() });
  try {
    await page.goto(verifyLink);
    await page.getByRole('button', { name: 'Verify email', exact: true }).click();
    await expect(page).toHaveURL(/error=invalid/);
    await page.goto('/account/forgot-password');
    await page.locator('input[name=email]').fill(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page).toHaveURL(/sent=1/);
    const resetLink = await mailLink(email, '/account/reset-password');
    const resetToken = new URL(resetLink).searchParams.get('token')!;
    expect(await db.passwordResetToken.findUnique({ where: { token: resetToken } })).toBeNull();
    expect(await db.passwordResetToken.findUnique({ where: { token: hash(resetToken) } })).not.toBeNull();
    await page.goto(resetLink);
    await page.locator('input[name=password]').fill(nextPassword);
    await page.locator('input[name=confirmPassword]').fill(nextPassword);
    await page.locator('button[type=submit]').click();
    await expect(page).toHaveURL(/reset=1/);
    expect((await db.user.findUniqueOrThrow({ where: { email } })).sessionVersion).toBe(user.sessionVersion + 1);
    const oldPage = await oldContext.newPage();
    await oldPage.goto('http://127.0.0.1:3101/account');
    await expect(oldPage.getByRole('heading', { name: 'Save the states you want email alerts for' })).toBeVisible();
    await page.goto(resetLink);
    await page.locator('input[name=password]').fill(password);
    await page.locator('input[name=confirmPassword]').fill(password);
    await page.locator('button[type=submit]').click();
    await expect(page).toHaveURL(/error=expired/);
    await login(page, email, nextPassword);
    await expect(page).toHaveURL(/\/account$/);
    await db.userStateSubscription.create({ data: { userId: user.id, stateCode: 'KS', emailEnabled: true } });
    await page.reload();
    await page.getByRole('button', { name: 'Unsubscribe from alerts' }).click();
    await expect(page).toHaveURL(/unsubscribed=1/);
    expect(await db.userStateSubscription.count({ where: { userId: user.id, emailEnabled: true } })).toBe(0);
    for (const [confirmation, secret] of [['WRONG', nextPassword], ['DELETE', password], ['DELETE', nextPassword]]) {
      await page.locator('summary').filter({ hasText: 'Delete account' }).click();
      await page.locator('#delete-confirmation').fill(confirmation);
      await page.locator('#delete-password').fill(secret);
      await page.getByRole('button', { name: 'Permanently delete account' }).click();
      await expect(page).toHaveURL(confirmation === 'DELETE' && secret === nextPassword ? /accountDeleted=1/ : /error=delete/);
    }
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    expect(await db.userStateSubscription.count({ where: { userId: user.id } })).toBe(0);
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Save the states you want email alerts for' })).toBeVisible();
  } finally { await oldContext.close(); }
});

test('unknown reset requests have the same success screen; expired reset tokens cannot change a password', async ({ page }) => {
  await page.goto('/account/forgot-password');
  await page.locator('input[name=email]').fill(`unknown-${randomUUID()}@example.test`);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page).toHaveURL(/sent=1/);
  await expect(page.getByRole('heading', { name: 'Reset link sent' })).toBeVisible();
  const user = await db.user.create({ data: { email: `expired-${randomUUID()}@example.test`, passwordHash: await hashPassword(password) } });
  const token = randomUUID();
  await db.passwordResetToken.create({ data: { userId: user.id, token: hash(token), expiresAt: new Date(Date.now() - 60_000) } });
  await page.goto(`/account/reset-password?token=${token}`);
  await page.locator('input[name=password]').fill(nextPassword);
  await page.locator('input[name=confirmPassword]').fill(nextPassword);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/error=expired/);
  expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash).toBe(user.passwordHash);
});

test('admin approval requires authentication and records reviewer, audit, public show and decision email', async ({ page }) => {
  const id = randomUUID();
  const email = `submitter-${id}@example.test`;
  const admin = await db.user.create({ data: { email: `admin-${id}@example.test`, role: 'ADMIN', emailVerifiedAt: new Date(), passwordHash: await hashPassword(password) } });
  const submission = await db.showSubmission.create({ data: {
    submitterName: 'Disposable Submitter',
    submitterEmail: email,
    payloadJson: { showName: `Isolated Show ${id}`, startDate: '2030-06-01', endDate: '2030-06-01',
      city: 'Wichita', state: 'KS', venueName: `Test Venue ${id}`, venueAddress: '123 Test Street',
      organizerName: `Test Organizer ${id}`, organizerEmail: email, categories: ['Sports Cards'], isFree: true },
  } });
  await page.goto(`/admin/submissions/${submission.id}`);
  await expect(page).toHaveURL(/\/admin\/login/);
  expect((await db.showSubmission.findUniqueOrThrow({ where: { id: submission.id } })).status).toBe('PENDING');
  await login(page, admin.email, password, `/admin/login?from=/admin/submissions/${submission.id}`);
  await expect(page).toHaveURL(new RegExp(`/admin/submissions/${submission.id}$`));
  await page.getByRole('button', { name: 'Approve and Publish Show' }).click();
  await expect(page).toHaveURL(/\/admin\/shows\//);
  const reviewed = await db.showSubmission.findUniqueOrThrow({ where: { id: submission.id } });
  expect(reviewed.status).toBe('APPROVED');
  expect(reviewed.reviewerId).toBe(admin.id);
  expect(reviewed.reviewerRole).toBe('ADMIN');
  expect(await db.auditLog.count({ where: { targetId: submission.id, action: 'submission.approved' } })).toBe(1);
  const show = await db.show.findUniqueOrThrow({ where: { id: reviewed.reviewedShowId! } });
  expect(show.status).toBe('APPROVED');
  await mailLink(email, `/shows/${show.slug}`);
  await page.goto(`/admin/submissions/${submission.id}`);
  await expect(page.getByRole('button', { name: 'Approve and Publish Show' })).toHaveCount(0);
  expect(await db.show.count({ where: { title: show.title } })).toBe(1);
});
