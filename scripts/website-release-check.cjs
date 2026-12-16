// Source regression checks only. See RELEASE-REVIEW.md for the browser and business review.
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const read = path => readFileSync(resolve(__dirname, '..', path), 'utf8');
function expect(path, ...markers) {
  const source = read(path);
  for (const marker of markers) assert(source.includes(marker), path + ': missing ' + marker);
  const checked = source.replace(/allowOptional && <Script\s+src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-\d+"/, 'approved-ad');
  assert(!/<iframe\b|<script\b[^>]*\ssrc=["']https?:/i.test(checked), path + ': review direct embed');
  for (const [image] of source.matchAll(/<(?:img|Image)\s[^>]*>/g)) {
    assert(/\salt\s*=/.test(image), path + ': missing image alt');
  }
}
expect('apps/web/app/layout.tsx', 'lang="en"', 'consent === "optional"', '!globalPrivacyControl',
  '!hasAuthenticatedSession', '!isPrivateBrowserRoute(pathname)', '<CookieConsent',
  'allowOptional && <Analytics', 'allowOptional && META_PIXEL_ID', 'allowOptional && GOOGLE_TAG_ID');
expect('apps/web/components/layout/footer.tsx', 'href="/privacy"', 'href="/terms"',
  'href="/cookies#choices"', 'href="/billing-terms"');
for (const route of ['privacy', 'terms', 'billing-terms', 'cookies']) {
  expect('apps/web/app/' + route + '/page.tsx', '<LegalPage', '<LegalSection');
}
console.log('Public policy and tracking checks passed. Review RELEASE-REVIEW.md before rollout.');
