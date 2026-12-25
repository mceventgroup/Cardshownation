import assert from "node:assert/strict";
import test from "node:test";
import { serializeJsonLd } from "./safe-json-ld";
import { assertPublicHttpUrl, isPrivateAddress } from "./safe-remote-fetch";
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

test("remote URL guard blocks encoded, reserved and non-global IP addresses", async () => {
  for (const address of [
    "::ffff:7f00:1", "::ffff:169.254.169.254", "0:0:0:0:0:ffff:ac10:1",
    "fe90::1", "febf::1", "ff02::1", "100::1", "64:ff9b::a00:1",
    "2002:7f00:1::", "2001:db8::1", "3fff::1", "192.0.2.1", "198.51.100.1",
  ]) assert.equal(isPrivateAddress(address), true, address);
  for (const address of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "2001:4860:4860::8888"]) {
    assert.equal(isPrivateAddress(address), false, address);
  }
  await assert.rejects(() => assertPublicHttpUrl("http://[::ffff:169.254.169.254]/"), /private|reserved/i);
});

test("limited JSON reader rejects oversized request bodies", async () => {
  const request = new Request("https://cardshownation.com/api/test", {
    method: "POST",
    body: JSON.stringify({ value: "x".repeat(100) }),
  });
  await assert.rejects(() => readJsonBodyLimited(request, 32), RequestTooLargeError);
});

test("JSON request bodies reject null, arrays and scalar roots", async () => {
  for (const body of ["null", "[]", "true", '"text"']) {
    const request = new Request("https://cardshownation.com/api/test", { method: "POST", body });
    await assert.rejects(() => readJsonBodyLimited(request, 1024), /JSON object/);
  }
});
