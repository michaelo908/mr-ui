// Run only after the draw and after confirming each winner's account.
// Dry run by default; --apply writes. --audit and --pass may be used separately.
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const get = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const userId = get('--user');
const draw = get('--draw');
const expectedUrl = get('--project');
const url = process.env.PRIZE_SUPABASE_URL;
const secret = process.env.PRIZE_SUPABASE_SERVICE_ROLE_KEY;
const grantAudit = args.includes('--audit');
const grantPass = args.includes('--pass');
const apply = args.includes('--apply');
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId || '') || !/^[a-z0-9-]{1,60}$/.test(draw || '') || !url || !secret || expectedUrl !== url || (!grantAudit && !grantPass)) {
  throw new Error('Provide --user UUID --draw ID --project EXACT_URL and --audit and/or --pass, with PRIZE_SUPABASE_URL and PRIZE_SUPABASE_SERVICE_ROLE_KEY. Add --apply to write.');
}
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const account = await db.auth.admin.getUserById(userId);
if (account.error || !account.data.user?.email) throw new Error('Winner account not found or has no email.');
// Existing subscribers require individual handling; do not change their access level.
if (grantPass) {
  const sub = await db.from('subscriptions').select('status').eq('user_id', userId).maybeSingle();
  if (sub.error) throw new Error('Could not check subscription status.');
  if (sub.data) throw new Error('A subscription record exists; review this account manually before granting a pass.');
}
const digest = createHash('sha256').update(`reader-side-prize:${draw}:${userId}`).digest('hex');
const entitlementKey = `gift:${digest}`;
const eventId = `reader-side-prize:${draw}:${userId}`;
console.log(`Account verified: ${userId}; audit=${grantAudit}; pass=${grantPass}; mode=${apply ? 'APPLY' : 'DRY RUN'}`);
if (!apply) process.exit(0);
if (grantAudit) {
  const { error } = await db.from('reader_audit_entitlements').upsert(
    { entitlement_key: entitlementKey, user_id: userId, kind: 'comprehensive' },
    { onConflict: 'entitlement_key', ignoreDuplicates: true },
  );
  if (error) throw new Error('Audit grant failed.');
  console.log('Comprehensive audit grant recorded.');
}
if (grantPass) {
  const { data, error } = await db.rpc('grant_gravitas_day_pass', { p_user_id: userId, p_event_id: eventId, p_purchase_time: new Date().toISOString() });
  if (error || !data?.[0]?.expires_at) throw new Error('Pass grant failed; retry with the same draw and user ID.');
  console.log(`48-hour pass expires: ${data[0].expires_at}; applied=${data[0].applied}`);
}
