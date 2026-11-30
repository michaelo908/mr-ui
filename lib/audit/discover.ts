import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { isIP } from "node:net";

// Resolve and pin a public IPv4 address for every request and redirect. This
// prevents DNS rebinding between address validation and the actual fetch.
function publicIPv4(ip: string) {
  if (isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

async function fetchPage(url: URL): Promise<{ status: number; location?: string; html: string }> {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.port && !['80', '443'].includes(url.port) || url.hostname === 'localhost' || url.hostname.endsWith('.local')) throw new Error('Enter a public webpage address.');
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some(({ address }) => !publicIPv4(address))) throw new Error('Enter a public webpage address.');
  const address = addresses[0].address;
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      lookup: (_host, options, callback) => {
        if (options.all) callback(null, [{ address, family: 4 }]);
        else callback(null, address, 4);
      },
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'Mozilla/5.0 (compatible; ReaderSide/1.0)' },
    }, res => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400) { res.resume(); resolve({ status, location: res.headers.location, html: '' }); return; }
      if (status !== 200 || !/text\/html|application\/xhtml\+xml/i.test(res.headers['content-type'] || '')) { res.resume(); reject(new Error('Could not read this page.')); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 1_000_000) { req.destroy(new Error('Page is too large.')); return; } chunks.push(chunk); });
      res.on('end', () => resolve({ status, html: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.setTimeout(8000, () => req.destroy(new Error('Page request timed out.')));
    req.on('error', reject); req.end();
  });
}

export async function discoverPages(input: string) {
  let url = new URL(/^[a-z][a-z\d+.-]*:/i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  let html = '';
  for (let i = 0; i < 4; i++) {
    const response = await fetchPage(url);
    if (response.status === 200) { html = response.html; break; }
    if (!response.location || i === 3) throw new Error('The page redirected too many times.');
    url = new URL(response.location, url);
  }
  const site = url.hostname.toLowerCase().replace(/^www\./, '');
  const seen = new Set<string>([url.origin + url.pathname.replace(/\/$/, '')]);
  const pages: { url: string; label: string }[] = [];
  const clean = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  for (const match of clean.matchAll(/<a\b([^>]{0,4000})>([\s\S]{0,4000}?)<\/a\s*>/gi)) {
    const href = match[1].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)?.slice(1).find(Boolean);
    if (!href || href.startsWith('#') || /&(?:amp|#38);/i.test(href)) continue;
    try {
      const link = new URL(href, url);
      if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password || link.hostname.toLowerCase().replace(/^www\./, '') !== site) continue;
      // Query strings can carry tracking, personal tokens, or change the page.
      // Leave those links for manual entry rather than silently altering them.
      if (link.search) continue;
      link.hash = '';
      if (/\.(?:pdf|jpe?g|png|gif|webp|zip|docx?|xlsx?)$/i.test(link.pathname)) continue;
      const key = link.origin + link.pathname.replace(/\/$/, '');
      if (seen.has(key)) continue;
      const label = match[2].replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ').replace(/&amp;/gi, '&').replace(/&[^;\s]{1,12};/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
      if (!label) continue;
      seen.add(key); pages.push({ url: link.toString(), label });
      if (pages.length >= 40) break;
    } catch { /* Ignore malformed links. */ }
  }
  return pages;
}
