import assert from "node:assert/strict";
import test from "node:test";

process.env.EMAIL_SUPPRESSION_CHECK_DISABLED = "1";
import {
  getEmailConfigStatus,
  getFromAddress,
  isSignupEmailVerificationRequired,
  sendFanEmailChangeNotice,
  sendFanEmailChangeVerificationEmail,
  sendAdminCreatedAccountEmail,
  sendPasswordResetEmail,
} from "./email";

const TEST_RESEND_CREDENTIAL = ["re", "test", "key"].join("_");

test("account setup and admin reset emails explain access and password setup", async () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFrom = process.env.RESEND_FROM_EMAIL;
  const originalFetch = global.fetch;
  const requests: any[] = [];
  process.env.RESEND_API_KEY = TEST_RESEND_CREDENTIAL;
  process.env.RESEND_FROM_EMAIL = "Card Show Nation <noreply@cardshownation.com>";
  global.fetch = async (input, init) => {
    assert.equal(input, "https://api.resend.com/emails");
    assert.equal(init?.method, "POST");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), `Bearer ${TEST_RESEND_CREDENTIAL}`);
    assert.equal(headers.get("content-type"), "application/json");
    assert.ok(typeof init?.body === "string");
    requests.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: "email_test" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await sendAdminCreatedAccountEmail("test@example.com", "https://cardshownation.com/promoter/reset-password?token=test", "ORGANIZER", { name: "Test <Person>", floorplannerAccess: true });
    assert.match(requests[0].html, /Test &lt;Person&gt;/);
    assert.match(requests[0].text, /Floorplanner access is enabled/);
    assert.match(requests[0].text, /promoter\/forgot-password/);
    assert.match(requests[0].text, /promoter\/login/);
    assert.match(requests[0].text, /expires in 1 hour/);
    await sendAdminCreatedAccountEmail("member@example.com", "https://cardshownation.com/account/reset-password?token=test", "FAN");
    assert.doesNotMatch(requests[1].text, /Floorplanner access is enabled/);
    await sendPasswordResetEmail("test@example.com", "https://cardshownation.com/promoter/reset-password?token=test", "ORGANIZER", { adminRequested: true });
    assert.match(requests[2].text, /admin sent you a password reset link/);
    assert.match(requests[2].html, /admin sent you this link/);
  } finally {
    process.env.RESEND_API_KEY = originalApiKey;
    process.env.RESEND_FROM_EMAIL = originalFrom;
    global.fetch = originalFetch;
  }
});

test("public signup email verification is on unless explicitly disabled", () => {
  const originalSetting = process.env.SIGNUP_EMAIL_VERIFICATION_REQUIRED;

  delete process.env.SIGNUP_EMAIL_VERIFICATION_REQUIRED;
  assert.equal(isSignupEmailVerificationRequired(), true);

  process.env.SIGNUP_EMAIL_VERIFICATION_REQUIRED = "false";
  assert.equal(isSignupEmailVerificationRequired(), false);

  process.env.SIGNUP_EMAIL_VERIFICATION_REQUIRED = originalSetting;
});

test("getFromAddress prefers explicit Resend sender env vars", () => {
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;
  const originalFromAddress = process.env.RESEND_FROM_ADDRESS;

  process.env.RESEND_FROM_EMAIL = "Card Show Nation <noreply@cardshownation.com>";
  process.env.RESEND_FROM_ADDRESS = "Card Show Nation <ignored@example.com>";

  assert.equal(getFromAddress(), "Card Show Nation <noreply@cardshownation.com>");

  process.env.RESEND_FROM_EMAIL = "";
  assert.equal(getFromAddress(), "Card Show Nation <ignored@example.com>");

  process.env.RESEND_FROM_EMAIL = originalFromEmail;
  process.env.RESEND_FROM_ADDRESS = originalFromAddress;
});

test("getFromAddress falls back to Resend onboarding sender", () => {
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;
  const originalFromAddress = process.env.RESEND_FROM_ADDRESS;

  delete process.env.RESEND_FROM_EMAIL;
  delete process.env.RESEND_FROM_ADDRESS;

  assert.equal(getFromAddress(), "Card Show Nation <onboarding@resend.dev>");

  process.env.RESEND_FROM_EMAIL = originalFromEmail;
  process.env.RESEND_FROM_ADDRESS = originalFromAddress;
});

test("getEmailConfigStatus reports missing Resend API keys", () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;

  process.env.RESEND_API_KEY = "";
  process.env.RESEND_FROM_EMAIL = "Card Show Nation <noreply@cardshownation.com>";

  assert.deepEqual(getEmailConfigStatus(), {
    ready: false,
    error: "Email sending is not configured: set RESEND_API_KEY.",
  });

  process.env.RESEND_API_KEY = originalApiKey;
  process.env.RESEND_FROM_EMAIL = originalFromEmail;
});

test("getEmailConfigStatus requires an explicit verified-domain sender", () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;
  const originalFromAddress = process.env.RESEND_FROM_ADDRESS;

  process.env.RESEND_API_KEY = TEST_RESEND_CREDENTIAL;
  delete process.env.RESEND_FROM_EMAIL;
  delete process.env.RESEND_FROM_ADDRESS;

  assert.deepEqual(getEmailConfigStatus(), {
    ready: false,
    error:
      "Email sending is not configured: set RESEND_FROM_EMAIL to an address on your verified sending domain.",
  });

  process.env.RESEND_API_KEY = originalApiKey;
  process.env.RESEND_FROM_EMAIL = originalFromEmail;
  process.env.RESEND_FROM_ADDRESS = originalFromAddress;
});

test("getEmailConfigStatus rejects the Resend onboarding sender for customer delivery", () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;

  process.env.RESEND_API_KEY = TEST_RESEND_CREDENTIAL;
  process.env.RESEND_FROM_EMAIL = "Card Show Nation <onboarding@resend.dev>";

  assert.deepEqual(getEmailConfigStatus(), {
    ready: false,
    error:
      "Email sending is not configured for customer delivery: replace the Resend onboarding sender with an address on your verified sending domain.",
  });

  process.env.RESEND_API_KEY = originalApiKey;
  process.env.RESEND_FROM_EMAIL = originalFromEmail;
});

test("getEmailConfigStatus rejects personal inbox senders", () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;

  process.env.RESEND_API_KEY = TEST_RESEND_CREDENTIAL;
  process.env.RESEND_FROM_EMAIL = "Card Show Nation <cardshownation@gmail.com>";

  assert.deepEqual(getEmailConfigStatus(), {
    ready: false,
    error:
      "Email sending is not configured: RESEND_FROM_EMAIL must use a verified sending domain, not a personal inbox address.",
  });

  process.env.RESEND_API_KEY = originalApiKey;
  process.env.RESEND_FROM_EMAIL = originalFromEmail;
});

test("sendFanEmailChangeVerificationEmail uses the configured sender", async () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;
  const originalFetch = global.fetch;
  const requests: any[] = [];

  process.env.RESEND_API_KEY = TEST_RESEND_CREDENTIAL;
  process.env.RESEND_FROM_EMAIL = "Card Show Nation <noreply@cardshownation.com>";
  global.fetch = async (_input: any, init?: any) => {
    requests.push(JSON.parse(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "email_123" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  await sendFanEmailChangeVerificationEmail(
    "new@example.com",
    "old@example.com",
    "https://cardshownation.com/account/verify?token=abc"
  );

  assert.equal(requests[0]?.to, "new@example.com");
  assert.match(requests[0]?.subject ?? "", /confirm your new/i);
  assert.match(requests[0]?.html ?? "", /old@example.com/i);

  process.env.RESEND_API_KEY = originalApiKey;
  process.env.RESEND_FROM_EMAIL = originalFromEmail;
  global.fetch = originalFetch;
});

test("sendFanEmailChangeNotice uses the configured sender", async () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFromEmail = process.env.RESEND_FROM_EMAIL;
  const originalFetch = global.fetch;
  const requests: any[] = [];

  process.env.RESEND_API_KEY = TEST_RESEND_CREDENTIAL;
  process.env.RESEND_FROM_EMAIL = "Card Show Nation <noreply@cardshownation.com>";
  global.fetch = async (_input: any, init?: any) => {
    requests.push(JSON.parse(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "email_123" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  await sendFanEmailChangeNotice("old@example.com", "new@example.com");

  assert.equal(requests[0]?.to, "old@example.com");
  assert.match(requests[0]?.subject ?? "", /email was changed/i);
  assert.match(requests[0]?.html ?? "", /new@example.com/i);

  process.env.RESEND_API_KEY = originalApiKey;
  process.env.RESEND_FROM_EMAIL = originalFromEmail;
  global.fetch = originalFetch;
});
