import assert from "node:assert/strict";
import test from "node:test";
import { normalizeExternalUrl, sanitizeLocalRedirectTarget } from "./url";

test("return URLs reject alternate separators and control characters", () => {
  for (const value of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example"]) {
    assert.equal(sanitizeLocalRedirectTarget(value, "/account"), "/account");
  }
  assert.equal(sanitizeLocalRedirectTarget("/card-shows?q=Kansas", "/account"), "/card-shows?q=Kansas");
});

test("external links reject embedded credentials and executable protocols", () => {
  for (const value of ["https://user:credential@example.com", "javascript:alert(1)", "data:text/html,test"]) {
    assert.equal(normalizeExternalUrl(value), null);
  }
  assert.equal(normalizeExternalUrl("example.com/shows"), "https://example.com/shows");
});
