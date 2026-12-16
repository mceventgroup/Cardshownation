import type { UserRole } from "@csn/db";
import { db } from "@/lib/db";

const DEFAULT_FROM_ADDRESS = "Card Show Nation <onboarding@resend.dev>";
const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
]);

export function isSignupEmailVerificationRequired() {
  return process.env.SIGNUP_EMAIL_VERIFICATION_REQUIRED !== "false";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function extractEmailAddress(input: string) {
  const trimmed = input.trim();
  const match = trimmed.match(/<([^>]+)>/);
  return (match?.[1] ?? trimmed).trim().toLowerCase();
}

function getSenderConfigError() {
  const configuredFromAddress =
    process.env.RESEND_FROM_EMAIL?.trim() || process.env.RESEND_FROM_ADDRESS?.trim() || "";

  if (!configuredFromAddress) {
    return "Email sending is not configured: set RESEND_FROM_EMAIL to an address on your verified sending domain.";
  }

  const emailAddress = extractEmailAddress(configuredFromAddress);
  const atIndex = emailAddress.lastIndexOf("@");
  if (atIndex === -1) {
    return "Email sending is not configured: RESEND_FROM_EMAIL must be a valid sender address.";
  }

  if (emailAddress === "onboarding@resend.dev") {
    return "Email sending is not configured for customer delivery: replace the Resend onboarding sender with an address on your verified sending domain.";
  }

  const domain = emailAddress.slice(atIndex + 1);
  if (PERSONAL_EMAIL_DOMAINS.has(domain)) {
    return "Email sending is not configured: RESEND_FROM_EMAIL must use a verified sending domain, not a personal inbox address.";
  }

  return null;
}

export function getEmailConfigStatus() {
  const apiKey = process.env.RESEND_API_KEY?.trim() || "";
  if (!apiKey) {
    return {
      ready: false as const,
      error: "Email sending is not configured: set RESEND_API_KEY.",
    };
  }

  const senderError = getSenderConfigError();
  if (senderError) {
    return {
      ready: false as const,
      error: senderError,
    };
  }

  return {
    ready: true as const,
    error: null,
  };
}

export function getFromAddress() {
  return (
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.RESEND_FROM_ADDRESS?.trim() ||
    DEFAULT_FROM_ADDRESS
  );
}

async function sendEmail(input: { from: string; to: string | string[]; subject: string; html: string; text?: string }) {
  const recipients = (Array.isArray(input.to) ? input.to : [input.to]).map((value) => value.toLowerCase());
  if (process.env.EMAIL_SUPPRESSION_CHECK_DISABLED !== "1") {
    const suppressed = await db.emailSuppression.findFirst({ where: { email: { in: recipients } } });
    if (suppressed) throw new Error("Email recipient is suppressed.");
  }
  const config = getEmailConfigStatus();
  if (!config.ready) {
    throw new Error(config.error);
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  const result = await response.json().catch(() => null) as { id?: string; message?: string } | null;

  if (!response.ok) {
    throw new Error(`Email send failed for ${input.to}: ${result?.message || `HTTP ${response.status}`}`);
  }

  if (!result?.id) {
    throw new Error("Email send failed: provider did not return a message id.");
  }

  console.info("[email] sent", {
    id: result.id,
    subject: input.subject,
  });

  return result;
}

function getResetAudienceLabel(role: UserRole) {
  switch (role) {
    case "MODERATOR":
      return "moderator";
    case "ORGANIZER":
      return "promoter";
    default:
      return "account";
  }
}

function getAccountAudienceLabel(role: UserRole) {
  switch (role) {
    case "MODERATOR":
      return "moderator";
    case "ORGANIZER":
      return "promoter";
    default:
      return "member";
  }
}

export async function sendPasswordResetEmail(to: string, resetUrl: string, role: UserRole, options: { adminRequested?: boolean } = {}) {
  const audienceLabel = getResetAudienceLabel(role);
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: "Reset your Card Show Nation password",
    text: `${options.adminRequested ? "A Card Show Nation admin sent you a password reset link." : "You requested a password reset."} Reset your ${audienceLabel} password: ${resetUrl}\nThis link expires in 1 hour. Your password changes only after you choose a new one.`,
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Reset your password
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:24px">
          ${options.adminRequested ? "A Card Show Nation admin sent you this link to change your password." : "You requested a password reset."}
          Click the button below to reset your Card Show Nation ${audienceLabel} password.
          This link expires in 1 hour.
        </p>
        <a href="${escapeHtml(resetUrl)}"
           style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;
                  font-weight:600;padding:12px 24px;border-radius:9999px;
                  text-decoration:none">
          Reset password
        </a>
        <p style="color:#94a3b8;font-size:13px;margin-top:24px">
          If you didn't request this, you can ignore this email.
          Your password won't change.
        </p>
      </div>
    `,
  });
}

export async function sendAdminCreatedAccountEmail(to: string, setupUrl: string, role: UserRole, options: { name?: string | null; floorplannerAccess?: boolean } = {}) {
  const audienceLabel = getAccountAudienceLabel(role);
  const appUrl = new URL(setupUrl).origin;
  const loginUrl = `${appUrl}${role === "ORGANIZER" ? "/promoter/login" : role === "MODERATOR" ? "/moderator/login" : "/account/login"}`;
  const recoveryUrl = loginUrl.replace("/login", "/forgot-password");
  const accessText = options.floorplannerAccess ? "Floorplanner access is enabled for your account without a paid subscription." : "";

  return sendEmail({
    from: getFromAddress(),
    to,
    subject: "Your Card Show Nation account is ready",
    text: `${options.name ? `Hi ${options.name},\n\n` : ""}Your Card Show Nation ${audienceLabel} account is ready.\nEmail: ${to}\n${accessText}\nSet your password: ${setupUrl}\nThis link expires in 1 hour. If it expires, request a new link: ${recoveryUrl}\nSign in: ${loginUrl}${options.floorplannerAccess ? `\nOpen Floorplanner after signing in: ${appUrl}/floorplanner/workspace` : ""}`,
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Your account is ready
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:24px">
          ${options.name ? `Hi ${escapeHtml(options.name)},<br><br>` : ""}
          An admin created a Card Show Nation ${audienceLabel} account for this email address.
          ${escapeHtml(accessText)}
          Click the button below to set your password and finish activating your account.
          This link expires in 1 hour.
        </p>
        <a href="${escapeHtml(setupUrl)}"
           style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;
                  font-weight:600;padding:12px 24px;border-radius:9999px;
                  text-decoration:none">
          Set password
        </a>
        <p style="color:#475569;font-size:14px;line-height:1.6">
          Sign in with ${escapeHtml(to)} at <a href="${escapeHtml(loginUrl)}">your account login</a>.
          ${options.floorplannerAccess ? `After signing in, <a href="${escapeHtml(appUrl)}/floorplanner/workspace">open Floorplanner</a>.` : ""}
          If your setup link expires, <a href="${escapeHtml(recoveryUrl)}">request a new password link</a>.
        </p>
        <p style="color:#94a3b8;font-size:13px;margin-top:24px">
          If you were not expecting this account, you can ignore this email.
        </p>
      </div>
    `,
  });
}

export async function sendPromoterPasswordResetEmail(to: string, resetUrl: string) {
  await sendPasswordResetEmail(to, resetUrl, "ORGANIZER");
}

export async function sendFanVerificationEmail(to: string, verifyUrl: string) {
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: "Verify your Card Show Nation account",
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Verify your email
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:24px">
          Click the button below to verify your email and activate your
          Card Show Nation member account. This link expires in 24 hours.
        </p>
        <a href="${verifyUrl}"
           style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;
                  font-weight:600;padding:12px 24px;border-radius:9999px;
                  text-decoration:none">
          Verify email
        </a>
        <p style="color:#94a3b8;font-size:13px;margin-top:24px">
          If you didn't create this account, you can ignore this email.
        </p>
      </div>
    `,
  });
}

export async function sendFanEmailChangeVerificationEmail(
  to: string,
  previousEmail: string,
  verifyUrl: string
) {
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: "Confirm your new Card Show Nation email",
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Confirm your new email
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:24px">
          We received a request to change your Card Show Nation member email from
          ${escapeHtml(previousEmail)} to this address. Verify this email to finish the update.
          This link expires in 24 hours.
        </p>
        <a href="${verifyUrl}"
           style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;
                  font-weight:600;padding:12px 24px;border-radius:9999px;
                  text-decoration:none">
          Verify new email
        </a>
      </div>
    `,
  });
}

export async function sendFanEmailChangeNotice(to: string, newEmail: string) {
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: "Your Card Show Nation email was changed",
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Your email was updated
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:24px">
          Your Card Show Nation member account email was changed to ${escapeHtml(newEmail)}.
          If you made this change, no further action is required.
        </p>
        <p style="color:#94a3b8;font-size:13px;margin-top:24px">
          If you did not make this change, reset your password immediately and contact support.
        </p>
      </div>
    `,
  });
}

export async function sendModeratorVerificationEmail(to: string, verifyUrl: string) {
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: "Verify your Card Show Nation moderator account",
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Verify your email
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:24px">
          Click the button below to verify your email and activate your
          Card Show Nation moderator account. This link expires in 24 hours.
        </p>
        <a href="${verifyUrl}"
           style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;
                  font-weight:600;padding:12px 24px;border-radius:9999px;
                  text-decoration:none">
          Verify email
        </a>
        <p style="color:#94a3b8;font-size:13px;margin-top:24px">
          If you weren't expecting moderator access, you can ignore this email.
        </p>
      </div>
    `,
  });
}

export async function sendPromoterVerificationEmail(
  to: string,
  verifyUrl: string
) {
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: "Verify your Card Show Nation promoter account",
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Verify your email
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:24px">
          Click the button below to verify your email and activate your
          Card Show Nation promoter account. This link expires in 24 hours.
        </p>
        <a href="${verifyUrl}"
           style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;
                  font-weight:600;padding:12px 24px;border-radius:9999px;
                  text-decoration:none">
          Verify email
        </a>
        <p style="color:#94a3b8;font-size:13px;margin-top:24px">
          If you didn't create this account, you can ignore this email.
        </p>
      </div>
    `,
  });
}

export async function sendModerationDigestEmail(
  to: string,
  input: {
    pendingCount: number;
    newOrganizerCount: number;
    queueUrl: string;
    submissions: Array<{
      title: string;
      city: string;
      state: string;
      organizerName: string;
    }>;
  }
) {
  const rows = input.submissions
    .map(
      (submission) => `
        <tr>
          <td style="padding:10px;border-bottom:1px solid #e2e8f0;color:#0f172a">${escapeHtml(submission.title)}</td>
          <td style="padding:10px;border-bottom:1px solid #e2e8f0;color:#475569">${escapeHtml(submission.city)}, ${escapeHtml(submission.state)}</td>
          <td style="padding:10px;border-bottom:1px solid #e2e8f0;color:#475569">${escapeHtml(submission.organizerName)}</td>
        </tr>
      `
    )
    .join("");

  await sendEmail({
    from: getFromAddress(),
    to,
    subject: `Card Show Nation: ${input.pendingCount} show${input.pendingCount === 1 ? "" : "s"} awaiting review`,
    html: `
      <div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:32px 16px">
        <h1 style="font-size:22px;font-weight:600;color:#020617;margin-bottom:8px">
          Moderation digest
        </h1>
        <p style="color:#475569;font-size:15px;line-height:1.6;margin-bottom:20px">
          ${input.pendingCount} show${input.pendingCount === 1 ? " is" : "s are"} waiting for review.
          ${input.newOrganizerCount} ${input.newOrganizerCount === 1 ? "comes" : "come"} from a New organizer.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:24px">
          <thead>
            <tr style="background:#f8fafc;text-align:left">
              <th style="padding:10px;color:#64748b">Show</th>
              <th style="padding:10px;color:#64748b">Location</th>
              <th style="padding:10px;color:#64748b">Organizer</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <a href="${escapeHtml(input.queueUrl)}"
           style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;font-weight:600;padding:12px 24px;border-radius:9999px;text-decoration:none">
          Review pending shows
        </a>
        <p style="color:#94a3b8;font-size:13px;line-height:1.5;margin-top:24px">
          This digest replaces per-submission moderator alerts and is scheduled twice daily.
        </p>
      </div>
    `,
  });
}

export async function sendSubmissionDecisionEmail(to: string, input: { decision: "approved" | "rejected" | "corrections"; showName: string; notes?: string | null; showUrl?: string | null }) {
  const approved = input.decision === "approved";
  const corrections = input.decision === "corrections";
  const heading = approved ? "Your show is live" : corrections ? "A few details need updating" : "Your show submission was not approved";
  const subject = approved ? `${input.showName} is live on Card Show Nation` : corrections ? `Updates requested for ${input.showName}` : `Update on ${input.showName}`;
  const notes = input.notes ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:20px 0;color:#334155"><strong>Reviewer note:</strong><br>${escapeHtml(input.notes)}</div>` : "";
  const button = approved && input.showUrl ? `<a href="${escapeHtml(input.showUrl)}" style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;font-weight:600;padding:12px 24px;border-radius:9999px;text-decoration:none">View your listing</a>` : "";
  await sendEmail({ from: getFromAddress(), to, subject, html: `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 16px"><h1 style="font-size:22px;color:#020617">${escapeHtml(heading)}</h1><p style="color:#475569;line-height:1.6">${approved ? "Thanks for helping collectors find your show." : corrections ? "Please resubmit the corrected details and our team will review them." : "Thank you for taking the time to submit it."}</p>${notes}${button}</div>` });
}

export async function sendImportHealthAlertEmail(to: string, input: { sourceLabel: string; status: "attention" | "stale" | "empty" | "healthy"; message: string; dashboardUrl: string }) {
  const recovered = input.status === "healthy";
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: recovered ? `Recovered: ${input.sourceLabel} show scan` : `Import alert: ${input.sourceLabel} needs attention`,
    html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 16px"><p style="font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${recovered ? "#047857" : "#b45309"};margin:0 0 10px">${recovered ? "Source recovered" : "Source health alert"}</p><h1 style="font-size:22px;font-weight:600;color:#020617;margin:0 0 10px">${escapeHtml(input.sourceLabel)}</h1><p style="color:#475569;font-size:15px;line-height:1.6;margin:0 0 24px">${escapeHtml(input.message)}</p><a href="${escapeHtml(input.dashboardUrl)}" style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;font-weight:600;padding:12px 24px;border-radius:9999px;text-decoration:none">Open rerun controls</a><p style="color:#94a3b8;font-size:13px;line-height:1.5;margin-top:24px">Card Show Nation sends another alert only if this source changes state.</p></div>`,
  });
}

export async function sendImportHealthWeeklySummaryEmail(to: string, input: { dashboardUrl: string; healthyCount: number; problemSources: Array<{ label: string; status: string; message: string }> }) {
  const problemRows = input.problemSources.length
    ? input.problemSources.map((source) => `<li style="margin:0 0 10px"><strong>${escapeHtml(source.label)}</strong> · ${escapeHtml(source.status)}<br><span style="color:#64748b">${escapeHtml(source.message)}</span></li>`).join("")
    : '<li style="color:#047857">Every monitored source is healthy.</li>';
  await sendEmail({
    from: getFromAddress(),
    to,
    subject: `Weekly import health: ${input.healthyCount} healthy, ${input.problemSources.length} need attention`,
    html: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:32px 16px"><h1 style="font-size:22px;font-weight:600;color:#020617;margin:0 0 10px">Weekly import health</h1><p style="color:#475569;font-size:15px;line-height:1.6;margin:0 0 20px">${input.healthyCount} source${input.healthyCount === 1 ? " is" : "s are"} healthy and ${input.problemSources.length} ${input.problemSources.length === 1 ? "needs" : "need"} attention.</p><ul style="padding-left:20px;color:#334155;font-size:14px;line-height:1.5;margin-bottom:24px">${problemRows}</ul><a href="${escapeHtml(input.dashboardUrl)}" style="display:inline-block;background:#0284c7;color:#fff;font-size:14px;font-weight:600;padding:12px 24px;border-radius:9999px;text-decoration:none">View source dashboard</a></div>`,
  });
}
