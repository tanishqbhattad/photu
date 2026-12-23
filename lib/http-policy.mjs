import { isIP } from "node:net";

const publicFiles = new Set(["/index.html", "/app.js", "/lib/media-metadata.js", "/styles.css", "/share.html", "/share.js", "/share.css", "/assets/photu-logo.svg"]);

export function staticAsset(pathname) {
  return pathname === "/" ? "index.html" : publicFiles.has(pathname) ? pathname.slice(1) : null;
}

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function assertDesktopRequest(request) {
  const host = new URL(`http://${request.headers.host || "localhost"}`);
  const hostname = host.hostname.replace(/^\[|\]$/g, "");
  if (hostname !== "localhost" && !isIP(hostname)) throw httpError(403, "Untrusted host");
  const address = request.socket.remoteAddress;
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address)) {
    throw httpError(403, "Desktop API is only available on this computer");
  }
  if (request.headers.origin && request.headers.origin !== host.origin) throw httpError(403, "Untrusted origin");
  if (request.headers["sec-fetch-site"] === "cross-site") throw httpError(403, "Cross-site request blocked");
}

export async function readJsonBody(request, limit = 1024 * 1024) {
  if (!String(request.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
    throw httpError(415, "Expected application/json");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw httpError(413, "Request body is too large");
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw httpError(400, "Invalid JSON object");
  }
}

export function parseByteRange(value, size) {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2]) || size === 0) return false;
  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return false;
    end = Math.min(end, size - 1);
  }
  return { start, end };
}

export function responseHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Frame-Options", "DENY");
}
