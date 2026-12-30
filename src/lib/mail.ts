import "server-only";
import nodemailer from "nodemailer";
import { env } from "./env";
import { BRAND } from "./brand";

// ---------------------------------------------------------------------------
// Hostinger SMTP — verified reachable on port 465 (SSL) during setup.
// ---------------------------------------------------------------------------

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    pool: true,
    maxConnections: 3,
    maxMessages: 20,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
  });
  return transporter;
}

export interface MailInput {
  to: string | string[];
  subject: string;
  heading: string;
  intro: string;
  body?: string; // extra HTML paragraphs
  action?: { label: string; href: string };
  meta?: Array<{ label: string; value: string }>;
  footerNote?: string;
}

// ---------------------------------------------------------------------------
// Template — dark chrome + Optima orange, matching the brand.
// ---------------------------------------------------------------------------

function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderEmail(input: MailInput): string {
  const url = env.APP_URL;
  const action = input.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;">
         <tr><td style="border-radius:8px;background:#FF9C08;">
           <a href="${escapeHtml(input.action.href)}"
              style="display:inline-block;padding:14px 30px;font-size:15px;font-weight:700;
                     color:#000000;text-decoration:none;letter-spacing:.02em;">
              ${escapeHtml(input.action.label)}
           </a>
         </td></tr>
       </table>`
    : "";

  const meta = input.meta?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0"
             style="width:100%;border-collapse:collapse;margin:24px 0;
                    border:1px solid #E8E8E8;border-radius:8px;overflow:hidden;">
         ${input.meta
           .map(
             (m) => `<tr>
               <td style="padding:12px 16px;font-size:13px;color:#6B6B6B;
                          border-bottom:1px solid #F0F0F0;background:#FAFAFA;width:38%;">
                      ${escapeHtml(m.label)}</td>
               <td style="padding:12px 16px;font-size:14px;color:#111111;font-weight:600;
                          border-bottom:1px solid #F0F0F0;background:#FFFFFF;">
                      ${escapeHtml(m.value)}</td>
             </tr>`,
           )
           .join("")}
       </table>`
    : "";

  const body = input.body
    ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#333333;">${input.body}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(input.subject)}</title></head>
<body style="margin:0;padding:0;background:#F4F4F4;
             font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F4F4;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
             style="max-width:600px;width:100%;background:#FFFFFF;border-radius:12px;overflow:hidden;
                    box-shadow:0 2px 12px rgba(0,0,0,.07);">

        <!-- Header -->
        <tr><td style="background:#000000;padding:26px 32px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
            <td align="left" style="vertical-align:middle;">
              <span style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-.02em;">
                optima<span style="color:#FF9C08;">.</span>
              </span>
              <span style="display:block;font-size:11px;color:#9A9A9A;letter-spacing:.18em;
                           text-transform:uppercase;margin-top:4px;">
                Energy Resources
              </span>
            </td>
            <td align="right" style="vertical-align:middle;">
              <span style="display:inline-block;width:34px;height:34px;border-radius:50%;
                           background:#FF9C08;"></span>
            </td>
          </tr></table>
        </td></tr>

        <!-- Accent rule -->
        <tr><td style="height:4px;background:#FF9C08;font-size:0;line-height:0;">&nbsp;</td></tr>

        <!-- Body -->
        <tr><td style="padding:34px 32px 8px;">
          <h1 style="margin:0 0 14px;font-size:23px;line-height:1.3;color:#000000;font-weight:700;">
            ${escapeHtml(input.heading)}
          </h1>
          <p style="margin:0 0 4px;font-size:15px;line-height:1.65;color:#333333;">
            ${escapeHtml(input.intro)}
          </p>
          ${body}
          ${meta}
          ${action}
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:24px 32px 30px;border-top:1px solid #EEEEEE;margin-top:18px;">
          <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#6B6B6B;">
            ${escapeHtml(input.footerNote ??
              "This message was sent from the Optima Energy Resources Document Management System. " +
              "If you did not expect it, please ignore this email and contact your administrator.")}
          </p>
          <p style="margin:0;font-size:12px;color:#9A9A9A;line-height:1.7;">
            <a href="${url}" style="color:#FF9C08;text-decoration:none;font-weight:600;">${escapeHtml(BRAND.name)}</a>
            &nbsp;·&nbsp; Document Management &amp; e-Filing<br>
            <a href="${env.SUPPORT_EMAIL}" style="color:#9A9A9A;text-decoration:none;">${escapeHtml(env.SUPPORT_EMAIL)}</a>
            &nbsp;·&nbsp; <a href="${url}/login" style="color:#9A9A9A;text-decoration:none;">Sign in</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export interface SendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

/** Send a branded transactional email. Never throws to the caller. */
export async function sendEmail(input: MailInput): Promise<SendResult> {
  // Dev safety: never email real inboxes while running locally.
  if (env.NODE_ENV !== "production" && !process.env.ALLOW_REAL_EMAIL) {
    console.log("\n────────── [email suppressed — development] ──────────");
    console.log("To:      ", Array.isArray(input.to) ? input.to.join(", ") : input.to);
    console.log("Subject: ", input.subject);
    console.log("Action:  ", input.action?.href ?? "—");
    console.log("──────────────────────────────────────────────────────\n");
    return { ok: true, messageId: "dev-suppressed" };
  }

  try {
    const info = await getTransporter().sendMail({
      from: env.SMTP_FROM,
      to: Array.isArray(input.to) ? input.to.join(", ") : input.to,
      subject: input.subject,
      html: renderEmail(input),
      text: stripHtml(renderEmail(input)),
      headers: {
        "X-Mailer": "Optima-DMS",
        "X-Priority": "3",
        "List-Unsubscribe": `<${env.APP_URL}/login>`,
      },
    });
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[mail] send failed:", message);
    return { ok: false, error: message };
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Notification helpers
// ---------------------------------------------------------------------------

const appUrl = () => env.APP_URL;

export const notifications = {
  accountCreated: (to: string, name: string, tempPassword: string, department: string, role: string) =>
    sendEmail({
      to,
      subject: "Your Optima DMS account is ready",
      heading: `Welcome, ${name.split(" ")[0]} 👋`,
      intro:
        `An account has been created for you on the Optima Energy Resources ` +
        `Document Management & e-Filing System.`,
      meta: [
        { label: "Email address", value: to },
        { label: "Department", value: department },
        { label: "Role", value: role },
        { label: "Temporary password", value: tempPassword },
      ],
      action: { label: "Sign in & set password", href: `${appUrl()}/login` },
      body:
        `For your security you will be asked to choose a new password the first ` +
        `time you sign in. Please change it before sharing your screen or device.`,
      footerNote:
        `Your temporary password was issued by an Optima administrator. ` +
        `Never share your password — Optima staff will never ask for it.`,
    }),

  passwordChanged: (to: string, name: string) =>
    sendEmail({
      to,
      subject: "Your password was changed",
      heading: "Password updated",
      intro: `Hello ${name.split(" ")[0]}, the password for your Optima DMS account was just changed.`,
      meta: [{ label: "Time", value: new Date().toLocaleString("en-GB") }],
      action: { label: "Review account activity", href: `${appUrl()}/settings` },
      footerNote:
        `If you did not make this change, contact your administrator immediately — ` +
        `your account may be compromised.`,
    }),

  passwordReset: (to: string, name: string, tempPassword: string) =>
    sendEmail({
      to,
      subject: "Your password has been reset",
      heading: "Password reset by administrator",
      intro: `An administrator reset the password for your account, ${name}.`,
      meta: [
        { label: "New temporary password", value: tempPassword },
        { label: "Time", value: new Date().toLocaleString("en-GB") },
      ],
      action: { label: "Sign in", href: `${appUrl()}/login` },
      footerNote: `You will be asked to choose a new password on your next sign-in.`,
    }),

  documentUploaded: (
    to: string[],
    uploader: string,
    docTitle: string,
    reference: string,
    department: string,
    year: number,
  ) =>
    sendEmail({
      to,
      subject: `New document filed — ${reference}`,
      heading: "A new document was filed",
      intro: `${uploader} filed a new document in ${department}.`,
      meta: [
        { label: "Reference", value: reference },
        { label: "Title", value: docTitle },
        { label: "Department", value: department },
        { label: "Filing year", value: String(year) },
        { label: "Filed", value: new Date().toLocaleString("en-GB") },
      ],
      action: { label: "View document", href: `${appUrl()}/documents?ref=${encodeURIComponent(reference)}` },
    }),

  userCreated: (to: string, name: string, department: string, role: string) =>
    sendEmail({
      to,
      subject: "You have been added to Optima DMS",
      heading: `You're in, ${name.split(" ")[0]}`,
      intro: `Your account on the Optima Document Management System has been created.`,
      meta: [
        { label: "Department", value: department },
        { label: "Role", value: role },
      ],
      action: { label: "Open the system", href: `${appUrl()}/login` },
    }),

  departmentCreated: (to: string[], deptName: string, deptCode: string, by: string) =>
    sendEmail({
      to,
      subject: `New department created — ${deptName}`,
      heading: `Department “${deptName}” is live`,
      intro: `${by} created a new department in the Document Management System.`,
      meta: [
        { label: "Department", value: deptName },
        { label: "Code", value: deptCode },
      ],
      action: { label: "Open departments", href: `${appUrl()}/departments` },
    }),

  loginAlert: (to: string, name: string, ip: string, device: string) =>
    sendEmail({
      to,
      subject: "New sign-in to your Optima DMS account",
      heading: "New sign-in detected",
      intro: `Hello ${name.split(" ")[0]}, your account was just accessed from a new session.`,
      meta: [
        { label: "IP address", value: ip },
        { label: "Device", value: device },
        { label: "Time", value: new Date().toLocaleString("en-GB") },
      ],
      action: { label: "This wasn't me", href: `${appUrl()}/settings/security` },
      footerNote: `If this was you, no action is needed. Otherwise reset your password immediately.`,
    }),
};
