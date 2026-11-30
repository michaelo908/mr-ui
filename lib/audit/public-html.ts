import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]] as const) blocked.addSubnet(address, prefix, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
  return false;
}

export async function fetchPublicHtml(url: URL, maxBytes: number, timeoutMs: number, userAgent: string): Promise<{status: number; location?: string; contentType: string; html: string}> {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.port && !['80', '443'].includes(url.port)) || url.hostname === 'localhost' || url.hostname.endsWith('.local')) throw new Error('Enter a public webpage address.');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({address}) => !isPublicAddress(address))) throw new Error('Enter a public webpage address.');
  const selected = addresses[0];
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      lookup: (_host, options, callback) => {
        if (options.all) callback(null, [selected]);
        else callback(null, selected.address, selected.family);
      },
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': userAgent, 'accept-language': 'en-AU,en;q=0.9' },
    }, res => {
      const status = res.statusCode || 0;
      const contentType = res.headers['content-type'] || '';
      if (status >= 300 && status < 400) { res.resume(); resolve({ status, location: res.headers.location, html: '', contentType }); return; }
      if (status < 200 || status >= 300 || !/text\/html|application\/xhtml\+xml/i.test(contentType)) { res.resume(); reject(new Error('Could not read this page.')); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on('data', (chunk: Buffer) => { size += chunk.length; if (size > maxBytes) { req.destroy(new Error('Page is too large.')); return; } chunks.push(chunk); });
      res.on('end', () => resolve({ status, html: Buffer.concat(chunks).toString('utf8'), contentType }));
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('Page request timed out.')), timeoutMs);
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end();
  });
}
