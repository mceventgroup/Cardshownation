import assert from "node:assert/strict";
import test from "node:test";
import { isSiteIndexable } from "../site-indexing";

test("only the live production site is indexable", () => {
  const live = { NODE_ENV: "production", VERCEL_ENV: "production", NEXT_PUBLIC_APP_URL: "https://www.cardshownation.com" };
  assert.equal(isSiteIndexable(live), true);
  assert.equal(isSiteIndexable({ NODE_ENV: "production" }), true);
  for (const override of [
    { CSN_STAGING: "1" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }, { CSN_DATA_MODE: "fixture" },
    { CSN_INDEXING_ENABLED: "false" }, { NODE_ENV: "development" },
    { NEXT_PUBLIC_APP_URL: "https://staging.cardshownation.com" },
    { NEXT_PUBLIC_APP_URL: "http://localhost:3100" }, { NEXT_PUBLIC_APP_URL: "invalid" },
  ]) assert.equal(isSiteIndexable({ ...live, ...override }), false, JSON.stringify(override));
});
