import assert from "node:assert/strict";
import test from "node:test";
import { normalizeExternalUrl, sanitizeLocalRedirectTarget } from "./url";
import { serializeJsonLd } from "./safe-json-ld";
import { assertPublicHttpUrl } from "./safe-remote-fetch";
import { readJsonBodyLimited, RequestTooLargeError } from "./request-json";

test("serializeJsonLd prevents closing the script element", () => {
  const output = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
  assert.equal(output.includes("</script>"), false);
  assert.match(output, /\\u003c\/script/);
});

test("remote URL validation rejects private network addresses", async () => {
  await assert.rejects(() => assertPublicHttpUrl("http://127.0.0.1/admin"), /private|reserved/i);
  await assert.rejects(() => assertPublicHttpUrl("http://169.254.169.254/latest/meta-data"), /private|reserved/i);
  await assert.rejects(() => assertPublicHttpUrl("http://[::1]/"), /not allowed|private|reserved/i);
});

test("limited JSON reader rejects oversized request bodies", async () => {
  const request = new Request("https://cardshownation.com/api/test", {
    method: "POST",
    body: JSON.stringify({ value: "x".repeat(100) }),
  });
  await assert.rejects(() => readJsonBodyLimited(request, 32), RequestTooLargeError);
});

test("sign-in return paths stay local after URL normalization", () => {
  for (const path of ["https://example.org", "//example.org", "/\\example.org", "/\n/example.org",
    "/a/..//example.org", "/%2fexample.org", "/%5Cexample.org", "/other/../admin/login"]) {
    assert.equal(sanitizeLocalRedirectTarget(path, "/account"), "/account");
  }
  const local = "/floorplanner/workspace?from=%2Faccount#table";
  assert.equal(sanitizeLocalRedirectTarget(local), local);
  assert.equal(normalizeExternalUrl("https://user@example.org/"), null);
});

test("import URLs must use public addresses without embedded credentials", async () => {
  for (const host of ["localhost.", "host.internal.", "192.0.2.1", "[::ffff:7f00:1]",
    "[fe90::1]", "[fc00::1]", "[ff02::1]", "[2001:db8::1]"]) {
    await assert.rejects(assertPublicHttpUrl("https://" + host), /not allowed|private|reserved/i);
  }
  for (const url of ["https://1.1.1.1/", "https://[2606:4700:4700::1111]/"]) {
    assert.equal(await assertPublicHttpUrl(url), url);
  }
});
