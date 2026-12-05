import { after, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { addMailchimpLead, describeMailchimpFailure } from "@/lib/mailchimp";
import { consumeSignalRateLimit, recordSignal, signalContextFromRequest } from "@/lib/signals/server";
import { sanitizeAttribution } from "@/lib/signals/contracts";

const CONSENT = "By selecting Send me the guide, you agree to receive occasional Reader Side ideas, examples and offers by email. Unsubscribe anytime.";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  const limit = await consumeSignalRateLimit(req);
  if (limit !== "allowed") return NextResponse.json({ error: "Please try again shortly." }, { status: 429 });
  const body = await req.json().catch(() => null);
  const firstName = typeof body?.firstName === "string" ? body.firstName.trim().slice(0, 60) : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
  if (!firstName || !EMAIL.test(email) || body?.consent !== true) return NextResponse.json({ error: "Please enter your name and a valid email address." }, { status: 400 });
  const context = signalContextFromRequest(req);
  const report = (name: "guide.signup_completed" | "guide.delivery_failed", outcome: string) => {
    after(() => recordSignal(name, { ...context, surface: "acquisition", firstTouch: sanitizeAttribution(body.firstTouch), lastTouch: sanitizeAttribution(body.lastTouch), properties: { outcome }, verified: true }));
  };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !process.env.RESEND_API_KEY) { report("guide.delivery_failed", "configuration"); return NextResponse.json({ error: "We couldn't send the guide just now. Please try again." }, { status: 503 }); }
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: signup, error } = await db.from("reader_guide_signups").insert({ email, first_name: firstName, consent_version: "reader-guide-v1", consent_text: CONSENT }).select("id").single();
  if (error || !signup) { report("guide.delivery_failed", "signup_save"); return NextResponse.json({ error: "We couldn't send the guide just now. Please try again." }, { status: 503 }); }
  const guideUrl = `${url}/storage/v1/object/public/reader-side-guides/7-mind-reading-tricks-for-landing-pages.pdf`;
  const check = await fetch(guideUrl, { method: "HEAD", cache: "no-store" }).catch(() => null);
  if (!check?.ok) {
    report("guide.delivery_failed", "file_unavailable");
    await db.from("reader_guide_signups").update({ delivery_outcome: "file_unavailable" }).eq("id", signup.id);
    return NextResponse.json({ error: "We couldn't send the guide just now. Please try again." }, { status: 503 });
  }
  const sent = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: "Reader Side <support@multirrupt.ai>", replyTo: "support@multirrupt.ai", to: email,
    subject: "Your 7 Mind-Reading Tricks for Landing Pages",
    text: `Your guide is ready!\n\nDownload it here: ${guideUrl}\n\nReader Side, powered by Multirrupt`,
  }).catch(() => null);
  if (!sent || sent.error) {
    report("guide.delivery_failed", "send_failed");
    await db.from("reader_guide_signups").update({ delivery_outcome: "send_failed" }).eq("id", signup.id);
    return NextResponse.json({ error: "We couldn't send the guide just now. Please try again." }, { status: 503 });
  }
  let outcome = "failed";
  try {
    const result = await addMailchimpLead({ email, firstName, tag: "reader_side_mind_reading_guide", consentTag: "reader_guide_consent_v1", doorway: "reader-side" });
    outcome = result.outcome;
  } catch (error) {
    console.warn("Guide Mailchimp capture failed", describeMailchimpFailure(error));
  }
  await db.from("reader_guide_signups").update({ delivery_outcome: "sent", mailchimp_outcome: outcome }).eq("id", signup.id);
  report("guide.signup_completed", outcome);
  return NextResponse.json({ ok: true, guideUrl });
}
