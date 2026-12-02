import { sendGmail, GmailNotConfiguredError, type GmailAttachment } from "@/lib/gmail.server";
import { sendSmtp, SmtpNotConfiguredError } from "@/lib/smtp.server";

/**
 * Sends one email as "Alcor North Star <admin@alcorgetaways.com>" through the linked
 * Gmail connector (owner decision: Gmail, not Resend). The old Hostinger SMTP path
 * (smtp.server.ts) and the Resend path stay in the repo, disabled — not deleted.
 * Throws EmailNotConfiguredError while the Gmail connector secrets are missing — the
 * worker then leaves rows pending without counting an attempt.
 *
 * Self-hosted (off Lovable, decision D3 26 Nov): when SMTP_USER and SMTP_PASSWORD are set,
 * mail goes through Hostinger SMTP (smtp.hostinger.com:465, SSL) instead of the Lovable
 * Gmail gateway. Without them the Lovable path below is unchanged.
 */
export class EmailNotConfiguredError extends Error {
  constructor() {
    super("Email sending is not set up yet");
    this.name = "EmailNotConfiguredError";
  }
}

export async function sendEmail(opts: { to: string; cc?: string[]; subject: string; body: string; html?: string; attachments?: GmailAttachment[] }): Promise<void> {
  if (!opts.to) throw new Error("No recipient address on the message");
  if (smtpConfigured()) {
    try {
      await sendSmtp({ to: opts.to, ...(opts.cc ? { cc: opts.cc } : {}), subject: opts.subject, text: opts.body, ...(opts.html ? { html: opts.html } : {}), ...(opts.attachments?.length ? { attachments: opts.attachments } : {}) });
      return;
    } catch (e) {
      if (e instanceof SmtpNotConfiguredError) throw new EmailNotConfiguredError();
      throw e;
    }
  }
  try {
    await sendGmail({ to: opts.to, ...(opts.cc ? { cc: opts.cc } : {}), subject: opts.subject, text: opts.body, ...(opts.attachments ? { attachments: opts.attachments } : {}) });
  } catch (e) {
    if (e instanceof GmailNotConfiguredError) throw new EmailNotConfiguredError();
    throw e;
  }
}

function smtpConfigured(): boolean {
  return Boolean(process.env["SMTP_USER"] && process.env["SMTP_PASSWORD"]);
}
