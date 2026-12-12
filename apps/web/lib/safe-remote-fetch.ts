import { lookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch as remoteFetch, type RequestInit as RemoteInit, type Response as RemoteResponse } from "undici";
import { normalizeExternalUrl } from "@/lib/url";

const BLOCKED_HOSTS = new Set(["localhost", "metadata", "metadata.google.internal"]);
const restricted = new BlockList();
for (const cidr of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16",
  "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
  "2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20",
]) {
  const [network, prefix] = cidr.split("/");
  restricted.addSubnet(network, Number(prefix), isIP(network) === 6 ? "ipv6" : "ipv4");
}
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

function isPublicAddress(address: string) {
  switch (isIP(address)) {
    case 4: return !restricted.check(address, "ipv4");
    case 6: return globalV6.check(address, "ipv6") && !restricted.check(address, "ipv6");
    default: return false;
  }
}

async function resolvePublicUrl(value: string) {
  const url = normalizeExternalUrl(value);
  if (!url) throw new Error("URL must use http or https without credentials.");
  const raw = new URL(url).hostname;
  const hostname = raw.startsWith("[") ? raw.slice(1, -1) : raw;
  const name = hostname.replace(/\.+$/, "");
  if (!name || BLOCKED_HOSTS.has(name) || /\.(localhost|local|internal)$/.test(name)) {
    throw new Error("URL host is not allowed.");
  }
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await lookup(hostname, { all: true });
  if (!addresses.length || !addresses.every(({ address }) => isPublicAddress(address))) {
    throw new Error("URL host is not allowed because it resolves to a private or reserved network.");
  }
  return { url, hostname, addresses };
}

export async function assertPublicHttpUrl(value: string) {
  return (await resolvePublicUrl(value)).url;
}

export async function fetchPublicUrl(
  value: string,
  init: Pick<RemoteInit, "method" | "headers"> = {},
  timeoutMs = 10_000,
) {
  const { url, hostname, addresses } = await resolvePublicUrl(value);
  // Use only the approved DNS answers for this connection. The URL hostname
  // remains intact for TLS verification and the HTTP Host header.
  const pinnedLookup: LookupFunction = (host, options, callback) => {
    const matches = addresses.filter((entry) => !options.family || options.family === entry.family);
    if (host !== hostname || !matches.length) {
      callback(new Error("Unapproved remote address."), "");
    } else if (options.all) {
      callback(null, matches);
    } else {
      callback(null, matches[0].address, matches[0].family);
    }
  };
  const dispatcher = new Agent({ connect: { lookup: pinnedLookup }, autoSelectFamily: true });
  try {
    return await remoteFetch(url, {
      method: init.method ?? "GET",
      headers: init.headers,
      dispatcher,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } finally {
    // Graceful close lets the caller stream the current response to completion.
    void dispatcher.close().catch(() => dispatcher.destroy());
  }
}

export async function readResponseTextLimited(response: Response | RemoteResponse, maxBytes: number) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new Error("Remote response is too large.");
  }
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let result = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Remote response is too large.");
    }
    result += decoder.decode(value, { stream: true });
  }
  return result + decoder.decode();
}
