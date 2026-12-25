import { resolveTxt } from 'node:dns/promises';

const origin = 'https://www.cardshownation.com';
async function get(path) {
  const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}
const report = { checkedAt: new Date().toISOString(), origin, checks: {}, eventSample: [] };
for (const [name, host] of [['dmarc', '_dmarc.cardshownation.com'], ['dkim', 'resend._domainkey.cardshownation.com'], ['sendingSpf', 'send.cardshownation.com']]) {
  try { report.checks[name] = (await resolveTxt(host)).map(record => record.join('')); }
  catch (error) {
    try {
      const response = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=TXT`, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`DNS-over-HTTPS returned ${response.status}`);
      const result = await response.json();
      report.checks[name] = { resolver: 'Google DNS over HTTPS', status: result.Status, records: (result.Answer ?? []).filter(record => record.type === 16).map(record => record.data) };
    } catch (fallback) { report.checks[name] = { error: error.code, fallbackError: fallback.message }; }
  }
}
for (const path of ['/api/health', '/robots.txt']) {
  try { report.checks[path] = await get(path); }
  catch (error) { report.checks[path] = { error: error.message }; }
}
try {
  const sitemap = await get('/sitemap.xml');
  const showUrls = [...sitemap.matchAll(/<loc>([^<]+\/shows\/[^<]+)<\/loc>/g)].map(match => match[1]);
  report.sitemapShowCount = showUrls.length;
  // Bound traffic; the report describes a sample, never the entire directory.
  for (const url of showUrls.slice(0, 20)) {
    try {
      const html = await get(url);
      const schemas = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
        .flatMap(match => { const value = JSON.parse(match[1]); return Array.isArray(value) ? value : value['@graph'] ?? [value]; });
      const event = schemas.find(schema => schema['@type'] === 'Event');
      report.eventSample.push({ url, missing: event ? ['image', 'organizer', 'offers'].filter(field => !event[field]) : ['Event schema'],
        hasTicketSaleDate: Boolean(event?.offers?.validFrom) });
    } catch (error) { report.eventSample.push({ url, error: error.message }); }
  }
} catch (error) { report.checks.sitemap = { error: error.message }; }
console.log(JSON.stringify(report, null, 2));
