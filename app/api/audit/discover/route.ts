import { NextResponse } from 'next/server';
import { discoverPages } from '@/lib/audit/discover';
import { requireAuditEnvironment, sameOrigin } from '@/lib/audit/server';
import { consumeSignalRateLimit } from '@/lib/signals/server';

export async function POST(req: Request) {
  try {
    requireAuditEnvironment(); sameOrigin(req);
    if (await consumeSignalRateLimit(req) !== 'allowed') return NextResponse.json({ error: 'Please wait and try again.' }, { status: 429 });
    const body = await req.json();
    if (typeof body.url !== 'string' || body.url.length > 2048) throw new Error('Enter a valid homepage address.');
    const pages = await discoverPages(body.url);
    return NextResponse.json({ pages });
  } catch {
    return NextResponse.json({ error: 'We could not find pages from this address. You can still enter them manually.' }, { status: 422 });
  }
}
