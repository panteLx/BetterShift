/**
 * Fetching of user-supplied URLs (external calendar sync) without giving the
 * user a way into the server's own network.
 *
 * The address check runs inside the socket's DNS lookup, so the address that is
 * checked is the address that is connected to -- a name cannot resolve to a
 * public address for the check and to a private one for the request.
 *
 * `EXTERNAL_SYNC_ALLOWED_HOSTS` exempts named hosts, for self-hosters who sync
 * from a calendar server on their own network.
 */

import { lookup, type LookupAddress } from "node:dns";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

const MAX_REDIRECTS = 5;
const MAX_BYTES = 10 * 1024 * 1024;

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  nonPublic.addSubnet(network, prefix, "ipv4");
}
// Inside global unicast, but tunnelling or documentation ranges
nonPublic.addSubnet("2001::", 32, "ipv6");
nonPublic.addSubnet("2001:db8::", 32, "ipv6");
nonPublic.addSubnet("2002::", 16, "ipv6");

// IPv6 is an allowlist: only global unicast, plus NAT64, which DNS64 networks
// return for every IPv4-only host and whose embedded address is checked above.
const globalUnicast = new BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");
const nat64 = new BlockList();
nat64.addSubnet("64:ff9b::", 96, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !nonPublic.check(address, "ipv4");
  if (family !== 6) return false;

  if (nat64.check(address, "ipv6")) {
    // The URL parser yields the canonical hex form: 64:ff9b::a00:1
    const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
    const [high, low] = canonical
      .split(":")
      .slice(-2)
      .map((part) => parseInt(part || "0", 16));
    return isPublicAddress(
      [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".")
    );
  }

  return (
    globalUnicast.check(address, "ipv6") && !nonPublic.check(address, "ipv6")
  );
}

function isExemptHost(hostname: string): boolean {
  return (process.env.EXTERNAL_SYNC_ALLOWED_HOSTS || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .includes(hostname.toLowerCase());
}

const blocked = () =>
  new Error("Calendar host resolves to a non-public address");

const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    const list = addresses as LookupAddress[];
    if (
      !isExemptHost(hostname) &&
      !list.every(({ address }) => isPublicAddress(address))
    ) {
      return callback(blocked(), "");
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

function get(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    // An IP literal never reaches the lookup, so it is checked here
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !isExemptHost(host) && !isPublicAddress(host)) {
      return reject(blocked());
    }

    request(
      url,
      {
        lookup: publicLookup,
        signal,
        // A pooled socket would skip the lookup
        agent: false,
        headers: {
          "User-Agent": "BetterShift",
          Accept: "text/calendar, */*",
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      resolve
    )
      .on("error", reject)
      .end();
  });
}

async function readBody(response: IncomingMessage): Promise<string> {
  const encoding = response.headers["content-encoding"];
  const decoder =
    encoding === "gzip"
      ? createGunzip()
      : encoding === "deflate"
      ? createInflate()
      : encoding === "br"
      ? createBrotliDecompress()
      : null;

  if (decoder) response.on("error", (error) => decoder.destroy(error));
  const stream = decoder ? response.pipe(decoder) : response;

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    // Counted after decompression, so a small compressed body cannot expand
    if (size > MAX_BYTES) {
      response.destroy();
      throw new Error("Calendar file is too large");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** GET an https URL on a public address and return its body as text. */
export async function fetchPublicText(
  rawUrl: string,
  signal: AbortSignal
): Promise<string> {
  let url = new URL(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== "https:") {
      throw new Error("Calendar URL must use https");
    }

    const response = await get(url, signal);
    const status = response.statusCode ?? 0;

    if ([301, 302, 303, 307, 308].includes(status)) {
      response.destroy();
      if (!response.headers.location) break;
      url = new URL(response.headers.location, url);
      continue;
    }

    if (status < 200 || status >= 300) {
      response.destroy();
      throw new Error(`Failed to fetch calendar: ${response.statusMessage}`);
    }

    return readBody(response);
  }

  throw new Error("Failed to fetch calendar: too many redirects");
}
