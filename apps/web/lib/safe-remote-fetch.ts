import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { normalizeExternalUrl } from "@/lib/url";

const BLOCKED_HOSTS = new Set(["localhost", "metadata", "metadata.google.internal"]);

const nonPublicIpv4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
  ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) nonPublicIpv4.addSubnet(network, prefix, "ipv4");

const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");
const nonPublicIpv6 = new BlockList();
for (const [network, prefix] of [
  ["2001::", 23], // Protocol assignments, including Teredo and benchmarking.
  ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) nonPublicIpv6.addSubnet(network, prefix, "ipv6");

export function isPrivateAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return nonPublicIpv4.check(address, "ipv4");
  if (family !== 6) return true;
  // Numeric subnet comparisons cover compressed/expanded IPv6 and hex-encoded
  // IPv4-mapped addresses. Only global unicast may be fetched.
  return !globalIpv6.check(address, "ipv6") || nonPublicIpv6.check(address, "ipv6");
}

export async function assertPublicHttpUrl(value: string) {
  const normalized = normalizeExternalUrl(value);
  if (!normalized) throw new Error("URL must use http or https.");
  const parsedHostname = new URL(normalized).hostname.toLowerCase();
  const hostname =
    parsedHostname.startsWith("[") && parsedHostname.endsWith("]")
      ? parsedHostname.slice(1, -1)
      : parsedHostname;
  if (!hostname || BLOCKED_HOSTS.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new Error("URL host is not allowed.");
  }
  const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("URL resolves to a private or reserved network.");
  }
  return normalized;
}

export async function fetchPublicUrl(value: string, init: RequestInit = {}, timeoutMs = 10_000) {
  const url = await assertPublicHttpUrl(value);
  // The Vercel/Next.js fetch runtime does not expose reliable socket address
  // pinning, so we pair DNS preflight with no redirects and bounded reads.
  return fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
}

export async function readResponseTextLimited(response: Response, maxBytes: number) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("Remote response is too large.");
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
