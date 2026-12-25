/** Shared by Next's headers and metadata so previews cannot opt into indexing. */
/** @param {Record<string, string | undefined>} [env] */
function isSiteIndexable(env = process.env) {
  if (env.CSN_STAGING === "1" || env.NODE_ENV !== "production" || env.CSN_DATA_MODE === "fixture" ||
      env.CSN_INDEXING_ENABLED === "false" ||
      (env.VERCEL_ENV && env.VERCEL_ENV !== "production")) return false;
  try {
    const url = new URL(env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.cardshownation.com");
    return url.protocol === "https:" &&
      ["cardshownation.com", "www.cardshownation.com"].includes(url.hostname) &&
      !url.port && !url.username && !url.password;
  } catch {
    return false;
  }
}

module.exports = { isSiteIndexable };
