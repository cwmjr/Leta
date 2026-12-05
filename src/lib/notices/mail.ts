import "server-only";
import type { Email } from "./compose";

/**
 * Sends one email through Resend. Needs RESEND_API_KEY and EMAIL_FROM (a sender on a domain verified in Resend).
 * Only production sends: elsewhere, or without the settings, the email is written to the log instead, so trying
 * things out never mails a real person. EMAIL_SEND_IN_DEV=1 sends from anywhere.
 */
export async function sendEmail(to: string, email: Email, unsubscribeUrl: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const live = process.env.VERCEL_ENV === "production" || process.env.EMAIL_SEND_IN_DEV === "1";
  if (!key || !from || !live) {
    console.info(`[email not sent${!key || !from ? ": RESEND_API_KEY or EMAIL_FROM isn't set" : ""}] ${email.subject} → ${to.replace(/(.).*@/, "$1…@")}`);
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: email.subject, text: email.text, html: email.html, headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.error(`Couldn't send "${email.subject}": ${res.status} ${(await res.text()).slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`Couldn't send "${email.subject}"`, error);
    return false;
  }
}
