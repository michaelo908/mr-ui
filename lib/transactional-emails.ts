const SUPPORT_EMAIL = "support@multirrupt.ai";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

export function readerAuditReadyEmail(appUrl: string, auditId: string, summary: string) {
  if (!/^[\da-f-]{36}$/i.test(auditId)) throw new Error("Invalid audit identifier.");
  const next = `/audit?report=${encodeURIComponent(auditId)}`;
  const login = new URL("/login", appUrl);
  login.searchParams.set("next", next);
  const link = login.toString();
  const safeLink = escapeHtml(link);
  const sentences = summary.trim().match(/[^.!?]+(?:[.!?]+|$)/g) || [];
  const excerpt = sentences.slice(0, 2).join(" ").trim().slice(0, 500);
  const introduction = excerpt || "Your Reader Side findings are ready to explore.";
  return {
    subject: "Your Reader Side results are ready",
    html: `<!doctype html><html><body style="font-family:Arial,sans-serif;background:#151813;color:#eeeae0;padding:32px"><div style="max-width:600px;margin:auto"><h1>Your Reader Side results are ready</h1><p>${escapeHtml(introduction)}</p><p>Explore the full findings and saved page views.</p><p><a href="${safeLink}" style="display:inline-block;background:#dbfb71;color:#15170e;text-decoration:none;font-weight:bold;padding:14px 20px;border-radius:8px">Open your saved report</a></p><p>Sign in using the Multirrupt account you were signed into when you purchased your Reader Side assessment. This may be different from your payment email. There is no need to purchase again.</p><p>Need help? <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p></div></body></html>`,
    text: `Your Reader Side results are ready.\n\n${introduction}\n\nExplore the full findings and saved page views: ${link}\n\nSign in using the Multirrupt account you were signed into when you purchased your Reader Side assessment. This may be different from your payment email. There is no need to purchase again.\n\nNeed help? ${SUPPORT_EMAIL}`,
  };
}

function accessEmail(input: {
  heading: string;
  introduction: string;
  appUrl: string;
}) {
  const loginUrl = new URL("/login", input.appUrl).toString();
  const safeLoginUrl = escapeHtml(loginUrl);
  const html = `<!doctype html>
<html><body style="margin:0;background:#0b1015;color:#e8edf2;font-family:Arial,sans-serif">
  <div style="max-width:600px;margin:0 auto;padding:32px 22px">
    <h1 style="font-size:24px;margin:0 0 18px">${escapeHtml(input.heading)}</h1>
    <p style="line-height:1.6">${escapeHtml(input.introduction)}</p>
    <p style="line-height:1.6">Use the same email address you used at checkout. Multirrupt will send you a secure magic login link.</p>
    <p style="margin:28px 0"><a href="${safeLoginUrl}" style="display:inline-block;background:#d4ae57;color:#111820;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:8px">Open Multirrupt</a></p>
    <p style="line-height:1.6">If the button does not work, open:<br><a href="${safeLoginUrl}" style="color:#69aefc">${safeLoginUrl}</a></p>
    <p style="line-height:1.6">Need help? <a href="mailto:${SUPPORT_EMAIL}" style="color:#69aefc">${SUPPORT_EMAIL}</a></p>
  </div>
</body></html>`;
  const text = `${input.heading}\n\n${input.introduction}\n\nUse the same email address you used at checkout. Multirrupt will send you a secure magic login link.\n\nOpen Multirrupt: ${loginUrl}\n\nNeed help? ${SUPPORT_EMAIL}`;
  return { html, text, loginUrl };
}

function formatDate(value: string | Date) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function dayPassAccessEmail(appUrl: string, expiresAt?: string | Date | null) {
  const expiry = expiresAt ? ` It now runs until ${formatDate(expiresAt)} UTC.` : "";
  return {
    subject: "Your Multirrupt Day Pass is ready",
    ...accessEmail({
      heading: "Your Multirrupt Day Pass is active",
      introduction: `Your Multirrupt Day Pass is active.${expiry}`,
      appUrl,
    }),
  };
}

export function subscriptionActivationEmail(appUrl: string) {
  return {
    subject: "Your Multirrupt subscription is active",
    ...accessEmail({
      heading: "Your Multirrupt subscription is active",
      introduction: "Your Multirrupt subscription access is now active.",
      appUrl,
    }),
  };
}

function billingEmail(input: {
  appUrl: string;
  subject: string;
  heading: string;
  introduction: string;
}) {
  const billingUrl = new URL("/billing", input.appUrl).toString();
  const safeBillingUrl = escapeHtml(billingUrl);
  const html = `<!doctype html>
<html><body style="margin:0;background:#0b1015;color:#e8edf2;font-family:Arial,sans-serif">
  <div style="max-width:600px;margin:0 auto;padding:32px 22px">
    <h1 style="font-size:24px;margin:0 0 18px">${escapeHtml(input.heading)}</h1>
    <p style="line-height:1.6">${escapeHtml(input.introduction)}</p>
    <p style="margin:28px 0"><a href="${safeBillingUrl}" style="display:inline-block;background:#d4ae57;color:#111820;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:8px">Manage billing</a></p>
    <p style="line-height:1.6">If the button does not work, open:<br><a href="${safeBillingUrl}" style="color:#69aefc">${safeBillingUrl}</a></p>
    <p style="line-height:1.6">Need help? <a href="mailto:${SUPPORT_EMAIL}" style="color:#69aefc">${SUPPORT_EMAIL}</a></p>
  </div>
</body></html>`;
  const text = `${input.heading}\n\n${input.introduction}\n\nManage billing: ${billingUrl}\n\nNeed help? ${SUPPORT_EMAIL}`;
  return { subject: input.subject, html, text, billingUrl };
}

export function paymentFailedEmail(appUrl: string, graceEndsAt: string | Date) {
  return billingEmail({
    appUrl,
    subject: "Action required for your Multirrupt subscription",
    heading: "Your subscription payment needs attention",
    introduction: `Your Multirrupt access remains available until ${formatDate(graceEndsAt)} UTC while you update your billing details.`,
  });
}

export function cancellationScheduledEmail(appUrl: string, paidThrough: string | Date) {
  return billingEmail({
    appUrl,
    subject: "Your Multirrupt subscription is scheduled to end",
    heading: "Your subscription cancellation is scheduled",
    introduction: `Your Multirrupt subscription remains active until ${formatDate(paidThrough)} UTC. You can manage or resume it before then.`,
  });
}
