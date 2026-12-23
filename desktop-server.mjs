import { createServer } from "node:http";
import { get as httpsGet } from "node:https";
import { createReadStream, createWriteStream, existsSync, watch } from "node:fs";
import { readMediaMetadata } from "./lib/media-metadata.js";
import { generateQrSvg } from "./lib/qr.mjs";
import { open, mkdir, readdir, readFile, rename, stat, unlink } from "node:fs/promises";
import { basename, dirname, extname, join, parse, resolve, sep } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import { pipeline } from "node:stream/promises";
import { staticAsset, assertDesktopRequest, httpError, readJsonBody, parseByteRange, responseHeaders } from "./lib/http-policy.mjs";
import { createLibraryStore } from "./lib/library-store.mjs";
import { createWorkQueue } from "./lib/work-queue.mjs";
import { mergeScan, isWithin } from "./lib/scan-merge.mjs";
import { pruneThumbnails } from "./lib/thumbnail-storage.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const dataDir = process.env.PHOTU_DATA_DIR ? resolve(process.env.PHOTU_DATA_DIR) : join(root, "data");
const thumbDir = join(dataDir, "thumbs");
const libraryPath = join(dataDir, "library.json");
const libraryStore = createLibraryStore(libraryPath);
const thumbnailQueue = createWorkQueue();
const thumbnailFailures = new Map();
let generatedThumbnails = 0;
let thumbnailPruning = null;
let itemById = new Map();
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "0.0.0.0";
const localHost = host === "0.0.0.0" ? "127.0.0.1" : host;
const CLOUDFLARED_WINDOWS_URL = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "heic", "heif", "avif"]);
const RAW_EXTENSIONS = new Set(["dng", "cr2", "cr3", "nef", "arw", "raf", "orf", "rw2", "raw"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "m4v", "webm", "avi", "mkv"]);
const SKIP_DIRECTORIES = new Set(["$RECYCLE.BIN", "System Volume Information", "node_modules", ".git", ".Spotlight-V100", ".Trashes"]);
const SIGNATURE_CHUNK_BYTES = 128 * 1024;

const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".avif", "image/avif"],
  [".bmp", "image/bmp"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".svg", "image/svg+xml"],
  [".mp4", "video/mp4"],
  [".mov", "video/quicktime"],
  [".m4v", "video/x-m4v"],
  [".webm", "video/webm"]
]);

const watchers = new Map();
const rescanTimers = new Map();
const activeShares = new Map();
const internetShare = {
  server: null,
  process: null,
  status: "idle",
  provider: "Cloudflare Quick Tunnel",
  publicBaseUrl: "",
  localPort: 0,
  shareId: "",
  startedAt: 0,
  lastError: "",
  output: ""
};
const scanStatus = {
  active: false,
  queueDepth: 0,
  currentSourceId: "",
  currentSourceName: "",
  visited: 0,
  media: 0,
  startedAt: 0,
  finishedAt: 0,
  lastError: ""
};
let cancelRequested = false;
let knownDrivePaths = new Set();
let library = createEmptyLibrary();
let scanning = Promise.resolve();

await mkdir(dataDir, { recursive: true });
await mkdir(thumbDir, { recursive: true });
library = await loadLibrary();
annotateLibraryInsights();
startWatchers();
startDriveMonitor().catch(() => {});

const server = createServer(async (request, response) => {
  responseHeaders(response);
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/share/")) {
      await handleShare(request, response, url);
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      assertDesktopRequest(request);
      await handleApi(request, response, url);
      return;
    }
    await serveStatic(response, url);
  } catch (error) {
    sendJson(response, error.status || (error.code === "ENOENT" ? 404 : 500), { error: error.status ? error.message : "Request could not be completed" });
  }
});

server.listen(port, host, () => {
  const actualPort = server.address().port;
  console.log(`Photu Desktop is running at http://${localHost}:${actualPort}`);
  process.send?.({ type: "ready", port: actualPort });
  if (host === "0.0.0.0") console.log(`LAN sharing is available on port ${actualPort}`);
  console.log(`Portable data: ${dataDir}`);
});

setInterval(cleanExpiredShares, 10000).unref();

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  cancelRequested = true;
  closeWatchers();
  server.close();
  server.closeAllConnections();
  await stopInternetShare();
  await scanning.catch(() => {});
  await libraryStore.flush();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
process.on("disconnect", shutdown);
process.on("message", message => { if (message?.type === "shutdown") shutdown(); });

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/capabilities") {
    sendJson(response, 200, {
      desktop: true,
      portable: true,
      dataDir,
      platform: process.platform,
      sharing: true,
      internetSharing: true
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/share/status") {
    cleanExpiredShares();
    sendJson(response, 200, {
      shares: Array.from(activeShares.values()).map(share => publicShare(share)),
      internetShare: publicInternetShare()
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/share/start") {
    const share = createShare(await readJsonBody(request, 16 * 1024 * 1024));
    sendJson(response, 200, { share: publicShare(share) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/share/stop") {
    const body = await readJsonBody(request);
    if (body.id) {
      activeShares.delete(body.id);
      if (internetShare.shareId === body.id) {
        await stopInternetShare();
      }
    } else {
      activeShares.clear();
      await stopInternetShare();
    }
    sendJson(response, 200, {
      shares: Array.from(activeShares.values()).map(share => publicShare(share)),
      internetShare: publicInternetShare()
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/internet-share/status") {
    sendJson(response, 200, { internetShare: publicInternetShare() });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/internet-share/start") {
    const body = await readJsonBody(request);
    const share = getShare(body.shareId);
    const status = await startInternetShare(share);
    sendJson(response, 200, { internetShare: status, share: publicShare(share) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/internet-share/stop") {
    await stopInternetShare();
    sendJson(response, 200, { internetShare: publicInternetShare() });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/share/qr") {
    const share = getShare(url.searchParams.get("id"));
    sendSvg(response, generateQrSvg(publicShare(share).primaryUrl));
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/library") {
    refreshSourceStatuses();
    const etag = `"${library.updatedAt}"`;
    response.setHeader("ETag", etag);
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304);
      response.end();
      return;
    }
    sendJson(response, 200, publicLibrary());
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/scan/status") {
    sendJson(response, 200, { scan: publicScanStatus(), thumbnails: thumbnailQueue.status() });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/scan/cancel") {
    cancelRequested = true;
    sendJson(response, 200, { scan: publicScanStatus() });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/albums") {
    sendJson(response, 200, { albums: publicAlbums() });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/albums") {
    const album = saveAlbum(await readJsonBody(request, 16 * 1024 * 1024));
    await saveLibrary();
    sendJson(response, 200, { album, albums: publicAlbums() });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/album/delete") {
    const body = await readJsonBody(request);
    library.albums = library.albums.filter(album => album.id !== body.id);
    await saveLibrary();
    sendJson(response, 200, { albums: publicAlbums() });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/drives") {
    sendJson(response, 200, { drives: await listDrives() });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/browse") {
    sendJson(response, 200, await browsePath(url.searchParams.get("path") || ""));
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/sources") {
    const body = await readJsonBody(request);
    const paths = Array.isArray(body.paths) ? body.paths : [];
    if (!paths.length) {
      sendJson(response, 400, { error: "No paths supplied" });
      return;
    }
    await enqueueScan(() => addSources(paths, Boolean(body.replace)));
    sendJson(response, 200, publicLibrary());
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/rescan") {
    await enqueueScan(() => rescanSources());
    sendJson(response, 200, publicLibrary());
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/source/rescan") {
    const { id } = await readJsonBody(request);
    await enqueueScan(async () => {
      const source = findSource(id);
      if (existsSync(source.path)) {
        await scanSource(source);
      } else {
        source.status = "Offline";
        await saveLibrary();
      }
    });
    sendJson(response, 200, publicLibrary());
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/source/watch") {
    const body = await readJsonBody(request);
    const source = findSource(body.id);
    source.watching = Boolean(body.watching);
    await saveLibrary();
    startWatchers();
    sendJson(response, 200, publicLibrary());
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/source/open") {
    const source = findSource((await readJsonBody(request)).id);
    if (!existsSync(source.path)) {
      sendJson(response, 404, { error: "Source is offline" });
      return;
    }
    openPath(source.path);
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/source/reveal") {
    const source = findSource((await readJsonBody(request)).id);
    if (!existsSync(source.path)) {
      sendJson(response, 404, { error: "Source is offline" });
      return;
    }
    revealPath(source.path);
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/favorites") {
    const { ids, favorite } = await readJsonBody(request, 16 * 1024 * 1024);
    if (!Array.isArray(ids) || !ids.length || typeof favorite !== "boolean") throw httpError(400, "Select items to update");
    const items = unique(ids).map(id => itemById.get(id));
    if (items.some(item => !item)) throw httpError(404, "Some items are no longer in the library");
    for (const item of items) item.favorite = favorite;
    await saveLibrary();
    sendJson(response, 200, { count: items.length });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/favorite") {
    const body = await readJsonBody(request);
    const item = itemById.get(body.id);
    if (!item) {
      sendJson(response, 404, { error: "Item not found" });
      return;
    }
    item.favorite = Boolean(body.favorite);
    await saveLibrary();
    sendJson(response, 200, { item: publicItem(item) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/open") {
    const item = findLiveItem((await readJsonBody(request)).id);
    openPath(item.path);
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/reveal") {
    const item = findLiveItem((await readJsonBody(request)).id);
    revealPath(item.path);
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "GET" && (url.pathname === "/api/media" || url.pathname === "/api/thumb")) {
    const item = findLiveItem(url.searchParams.get("id"));
    if (url.pathname === "/api/thumb" && (item.kind !== "photo" || item.isRaw)) {
      sendJson(response, 404, { error: "No thumbnail available" });
      return;
    }
    const streamPath = url.pathname === "/api/thumb" && canGenerateServerThumbnail(item) ? await ensureThumbnail(item) : item.path;
    if (!streamPath) throw httpError(404, "Thumbnail unavailable for this format");
    await streamFile(request, response, streamPath);
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

async function handleShare(request, response, url, publishedId = null) {
  function resolveShare(id) {
    if (publishedId !== null && publishedId !== id) throw httpError(404, "Share not found");
    return getShare(id);
  }
  if (request.method === "GET" && url.pathname === "/share/media") {
    const share = resolveShare(url.searchParams.get("share"));
    requireShareAccess(share, request, url);
    const item = await findSharedLiveItem(share, url.searchParams.get("item"));
    const download = url.searchParams.get("download") === "1";
    if (download && !share.allowDownloads) {
      sendJson(response, 403, { error: "Downloads are disabled for this share" });
      return;
    }
    if (url.searchParams.get("thumb") && (item.kind !== "photo" || item.isRaw)) {
      sendJson(response, 404, { error: "No thumbnail available" });
      return;
    }
    const streamPath = url.searchParams.get("thumb") && canGenerateServerThumbnail(item) ? await ensureThumbnail(item) : item.path;
    resolveShare(share.id);
    if (!streamPath) throw httpError(404, "Thumbnail unavailable for this format");
    await streamFile(request, response, streamPath, {
      cacheControl: "no-store",
      attachment: download,
      filename: sharedDownloadName(share, item)
    });
    return;
  }

  const apiMatch = url.pathname.match(/^\/share\/api\/([a-z0-9-]+)\/(library|auth)$/i);
  if (apiMatch) {
    const share = resolveShare(apiMatch[1]);
    if (request.method === "POST" && apiMatch[2] === "auth") {
      const body = await readJsonBody(request, 1024);
      sendJson(response, 200, authenticateShare(share, body.pin));
      return;
    }
    if (request.method === "GET" && apiMatch[2] === "library") {
      requireShareAccess(share, request, url);
      sendJson(response, 200, publicSharedLibrary(share));
      return;
    }
  }

  const pageMatch = url.pathname.match(/^\/share\/(share-[a-z0-9-]+)$/i);
  if (request.method === "GET" && pageMatch) {
    resolveShare(pageMatch[1]);
    await serveStaticFile(response, join(root, "share.html"), "text/html; charset=utf-8");
    return;
  }

  sendJson(response, 404, { error: "Share route not found" });
}

async function serveStatic(response, url) {
  const asset = staticAsset(url.pathname);
  if (!asset) throw httpError(404, "Not found");
  const filePath = join(root, asset);
  await serveStaticFile(response, filePath, contentTypes.get(extname(filePath).toLowerCase()) || "application/octet-stream");
}

async function serveStaticFile(response, filePath, contentType) {
  const body = await readFile(filePath);
  response.writeHead(200, {
    "content-type": contentType,
    "cache-control": "no-store"
  });
  response.end(body);
}

async function addSources(paths, replaceLibrary) {
  const validatedPaths = unique(paths.filter(value => typeof value === "string" && value.trim()).map(normalizeUserPath));
  if (!validatedPaths.length) throw httpError(400, "No paths supplied");
  for (const path of validatedPaths) {
    if (!(await stat(path)).isDirectory()) throw httpError(400, "Select folders or drives");
  }
  const staged = [];
  for (const sourcePath of validatedPaths) {
    if (staged.some(entry => samePath(entry.source.path, sourcePath))) continue;
    const existing = !replaceLibrary && library.sources.find(entry => samePath(entry.path, sourcePath));
    const source = existing || {
      id: createId("source", sourcePath),
      name: basename(sourcePath) || sourcePath,
      path: sourcePath,
      kind: "desktop",
      addedAt: Date.now(),
      watching: true
    };
    const result = await collectSource(source);
    if (!result || cancelRequested) return;
    staged.push(result);
  }
  // Keep the live catalog available until all selected roots have been read.
  if (replaceLibrary) {
    const updatedAt = library.updatedAt;
    library = { ...createEmptyLibrary(), updatedAt };
  }
  await commitSources(staged);
  startWatchers();
}

async function commitSources(staged) {
  const changed = new Set(staged.map(entry => entry.source.id));
  const items = library.items.filter(item => !changed.has(item.sourceId));
  for (const { source, metadata, scanned } of staged) {
    if (!library.sources.includes(source)) library.sources.push(source);
    Object.assign(source, metadata);
    for (const item of scanned) {
      item.favorite = itemById.get(item.id)?.favorite ?? item.favorite;
      items.push(item);
    }
  }
  library.items = items;
  annotateLibraryInsights();
  await saveLibrary();
}

async function rescanSources() {
  const staged = [];
  for (const source of library.sources) {
    if (existsSync(source.path)) {
      const result = await collectSource(source);
      if (!result || cancelRequested) return;
      staged.push(result);
    } else {
      source.status = "Offline";
    }
  }
  await commitSources(staged);
  startWatchers();
}

async function scanSource(source) {
  const result = await collectSource(source);
  if (result && !cancelRequested) await commitSources([result]);
}

async function collectSource(source) {
  const previousByRelative = new Map(library.items.filter(item => item.sourceId === source.id).map(item => [item.relativePath, item]));
  const nextItems = [];
  const unreadablePaths = [];
  scanStatus.active = true;
  scanStatus.currentSourceId = source.id;
  scanStatus.currentSourceName = source.name || basename(source.path) || "Source";
  scanStatus.visited = 0;
  scanStatus.media = 0;
  scanStatus.skipped = 0;
  scanStatus.startedAt = Date.now();
  scanStatus.finishedAt = 0;
  scanStatus.lastError = "";

  try {
    for await (const filePath of walkFiles(source.path, unreadablePaths, true)) {
      if (cancelRequested) return;
      scanStatus.visited += 1;
      const relativePath = relativeFromSource(source.path, filePath);
      try {
        const fileStat = await stat(filePath);
        const previous = previousByRelative.get(relativePath);
        if (previous && previous.size === fileStat.size && previous.lastModified === fileStat.mtimeMs) {
          const contentSignature = previous.contentSignature || await createContentSignature(filePath, fileStat);
          nextItems.push({ ...previous, path: filePath, sourceName: source.name, contentSignature, live: true });
        } else {
          nextItems.push(await createMediaItem(source, filePath, relativePath, fileStat));
        }
        scanStatus.media = nextItems.length;
      } catch {
        unreadablePaths.push(filePath);
        scanStatus.skipped++;
      }
    }

    if (cancelRequested) return;
    if (!existsSync(source.path)) throw httpError(409, "Drive disconnected during scan");
    const scanned = mergeScan(previousByRelative.values(), nextItems, unreadablePaths);
    return {
      source,
      scanned,
      metadata: {
        status: unreadablePaths.length ? "Needs attention" : "Ready",
        lastScanned: Date.now(),
        itemCount: scanned.length,
        scanWarnings: unreadablePaths.length,
        profile: createDriveProfile(source.path)
      }
    };
  } catch (error) {
    scanStatus.lastError = error.message || "Scan failed";
    throw error;
  } finally {
    scanStatus.active = false;
    scanStatus.currentSourceId = "";
    scanStatus.currentSourceName = "";
    scanStatus.finishedAt = Date.now();
  }
}

async function* walkFiles(directory, unreadablePaths, isRoot = false) {
  if (cancelRequested) return;
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isRoot) throw httpError(409, "Cannot read the selected folder");
    unreadablePaths.push(directory);
    scanStatus.skipped++;
    return;
  }
  for (const entry of entries) {
    if (cancelRequested) return;
    const fullPath = join(directory, entry.name);
    if (isWithin(dataDir, fullPath) || isWithin(join(root, "dist"), fullPath)) continue;
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) {
        yield* walkFiles(fullPath, unreadablePaths);
      }
    } else if (entry.isFile() && isSupportedFile(entry.name)) {
      yield fullPath;
    }
  }
}

async function createMediaItem(source, filePath, relativePath, fileStat) {
  const name = basename(filePath);
  const extension = getExtension(name);
  const kind = VIDEO_EXTENSIONS.has(extension) ? "video" : "photo";
  const metadata = await extractDesktopMetadata(filePath, name, fileStat);
  const date = metadata.date || fileStat.mtime;
  const id = stableItemId(source.id, relativePath);
  return {
    id,
    sourceId: source.id,
    sourceName: source.name,
    name,
    path: filePath,
    relativePath,
    kind,
    size: fileStat.size,
    lastModified: fileStat.mtimeMs,
    contentSignature: await createContentSignature(filePath, fileStat),
    type: contentTypes.get(extname(filePath).toLowerCase()) || "",
    extension,
    isRaw: RAW_EXTENSIONS.has(extension),
    isScreenshot: isScreenshotName(name, relativePath),
    favorite: false,
    takenAt: date.getTime(),
    dateSource: metadata.source || "Modified",
    camera: metadata.camera || "",
    gps: metadata.gps || null,
    color: colorFromString(id),
    live: true
  };
}

async function createContentSignature(filePath, fileStat) {
  const hash = createHash("sha1");
  const size = Number(fileStat.size || 0);
  hash.update(`${size}:`);
  if (!size) {
    return hash.digest("hex");
  }
  const firstEnd = Math.min(size - 1, SIGNATURE_CHUNK_BYTES - 1);
  await hashFileRange(filePath, 0, firstEnd, hash);
  if (size > SIGNATURE_CHUNK_BYTES) {
    const secondStart = Math.max(SIGNATURE_CHUNK_BYTES, size - SIGNATURE_CHUNK_BYTES);
    await hashFileRange(filePath, secondStart, size - 1, hash);
  }
  return hash.digest("hex");
}

function hashFileRange(filePath, start, end, hash) {
  if (end < start) {
    return Promise.resolve();
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const stream = createReadStream(filePath, { start, end });
    stream.on("data", chunk => hash.update(chunk));
    stream.on("error", rejectPromise);
    stream.on("end", resolvePromise);
  });
}

async function extractDesktopMetadata(filePath, name, fileStat) {
  let file;
  try {
    return await readMediaMetadata(name, fileStat.size, fileStat.mtimeMs, async (position, length) => {
      file ??= await open(filePath, "r");
      const buffer = Buffer.allocUnsafe(length);
      const { bytesRead } = await file.read(buffer, 0, length, position);
      return buffer.subarray(0, bytesRead);
    });
  } finally {
    await file?.close();
  }
}

function publicLibrary() {
  return {
    ...library,
    sources: library.sources.map(source => ({ ...source })),
    albums: publicAlbums(),
    scan: publicScanStatus(),
    items: library.items.map(publicItem)
  };
}

function publicScanStatus() {
  return {
    ...scanStatus,
    queueDepth: Math.max(0, scanStatus.queueDepth),
    active: Boolean(scanStatus.active),
    elapsedMs: scanStatus.startedAt
      ? (scanStatus.active ? Date.now() : scanStatus.finishedAt || Date.now()) - scanStatus.startedAt
      : 0
  };
}

function publicAlbums() {
  const liveIds = new Set(library.items.map(item => item.id));
  return (library.albums || []).map(album => ({
    ...album,
    itemIds: (album.itemIds || []).filter(id => liveIds.has(id)),
    itemCount: (album.itemIds || []).filter(id => liveIds.has(id)).length
  }));
}

function publicItem(item) {
  return {
    ...item,
    date: new Date(item.takenAt).toISOString(),
    desktop: true,
    mediaUrl: `/api/media?id=${encodeURIComponent(item.id)}&v=${item.lastModified}-${item.size}`,
    thumbUrl: `/api/thumb?id=${encodeURIComponent(item.id)}&v=${item.lastModified}-${item.size}`
  };
}

function saveAlbum(options = {}) {
  const itemIds = unique(Array.isArray(options.itemIds) ? options.itemIds.map(String) : []);
  const name = String(options.name || "Untitled album").trim().slice(0, 80) || "Untitled album";
  const liveIds = new Set(library.items.map(item => item.id));
  const album = {
    id: options.id || createId("album", name),
    name,
    itemIds: itemIds.filter(id => liveIds.has(id)),
    createdAt: options.createdAt || Date.now(),
    updatedAt: Date.now()
  };
  const existingIndex = library.albums.findIndex(entry => entry.id === album.id);
  if (existingIndex >= 0) {
    library.albums[existingIndex] = {
      ...library.albums[existingIndex],
      ...album
    };
  } else {
    library.albums.push(album);
  }
  return album;
}

function annotateLibraryInsights() {
  itemById = new Map(library.items.map(item => [item.id, item]));
  annotateDuplicateGroups();
  pruneAlbums();
}

function annotateDuplicateGroups() {
  const exact = new Map();
  const similar = new Map();
  for (const item of library.items) {
    delete item.duplicateGroup;
    delete item.duplicateCount;
    delete item.similarGroup;
    delete item.similarCount;
    const exactKey = `${item.kind}:${item.extension}:${item.size}:${item.contentSignature || item.lastModified || ""}`;
    if (item.size > 0 && item.contentSignature) {
      pushGroup(exact, exactKey, item);
    }
    const fiveMinuteBucket = Math.floor((item.takenAt || 0) / (5 * 60 * 1000));
    const sizeBucket = Math.round((item.size || 0) / (256 * 1024));
    pushGroup(similar, `${item.kind}:${fiveMinuteBucket}:${sizeBucket}`, item);
  }
  applyGroupMetadata(exact, "duplicate");
  applyGroupMetadata(similar, "similar");
}

function pushGroup(map, key, item) {
  if (!map.has(key)) {
    map.set(key, []);
  }
  map.get(key).push(item);
}

function applyGroupMetadata(groups, type) {
  let index = 1;
  for (const items of groups.values()) {
    if (items.length < 2) {
      continue;
    }
    const key = `${type}-${index}`;
    for (const item of items) {
      item[`${type}Group`] = key;
      item[`${type}Count`] = items.length;
    }
    index += 1;
  }
}

function pruneAlbums() {
  const liveIds = new Set(library.items.map(item => item.id));
  library.albums = (library.albums || []).map(album => ({
    ...album,
    itemIds: (album.itemIds || []).filter(id => liveIds.has(id))
  }));
}

function createShare(options = {}) {
  cleanExpiredShares();
  const requestedIds = Array.isArray(options.itemIds) ? new Set(options.itemIds.map(String)) : null;
  const mediaType = String(options.mediaType || "all");
  const favoriteOnly = Boolean(options.favoriteOnly);
  const fromTime = options.dateFrom ? new Date(`${options.dateFrom}T00:00:00`).getTime() : null;
  const toTime = options.dateTo ? new Date(`${options.dateTo}T23:59:59.999`).getTime() : null;
  if (Number.isNaN(fromTime) || Number.isNaN(toTime) || (fromTime && toTime && fromTime > toTime)) {
    throw httpError(400, "Select a valid date range");
  }
  const available = new Set(library.sources.filter(source => existsSync(source.path)).map(source => source.id));
  const liveItems = library.items.filter(item => {
    if (item.live === false || !available.has(item.sourceId)) return false;
    if (requestedIds && !requestedIds.has(item.id)) return false;
    if (mediaType === "photos" && item.kind !== "photo") return false;
    if (mediaType === "videos" && item.kind !== "video") return false;
    if (favoriteOnly && !item.favorite) return false;
    if (fromTime && item.takenAt < fromTime) return false;
    if (toTime && item.takenAt > toTime) return false;
    return true;
  });
  if (!liveItems.length) throw httpError(400, "No available items match these filters");
  const expiresInMinutes = clamp(Number(options.expiresInMinutes || 60), 5, 24 * 60);
  const pin = String(options.pin || "").trim();
  const id = `share-${randomBytes(12).toString("hex")}`;
  const share = {
    id,
    createdAt: Date.now(),
    expiresAt: Date.now() + expiresInMinutes * 60 * 1000,
    itemIds: liveItems.map(item => item.id),
    allowDownloads: Boolean(options.allowDownloads),
    privacy: {
      hideFileNames: Boolean(options.hideFileNames),
      hideSourceNames: Boolean(options.hideSourceNames),
      hideCamera: Boolean(options.hideCamera),
      hideGps: Boolean(options.hideGps),
      hideRelativePaths: Boolean(options.hideRelativePaths || options.hideSourceNames)
    },
    scope: {
      mediaType,
      favoriteOnly,
      dateFrom: options.dateFrom || "",
      dateTo: options.dateTo || "",
      selectedOnly: Boolean(requestedIds)
    },
    pinHash: pin ? hashSharePin(id, pin) : "",
    failedAttempts: 0,
    blockedUntil: 0,
    publicIds: new Map(liveItems.map(item => [randomBytes(16).toString("hex"), { id: item.id, size: item.size, lastModified: item.lastModified }])),
    accessTokens: new Map()
  };
  activeShares.set(id, share);
  return share;
}

function publicShare(share) {
  const localUrls = shareUrls(`/share/${share.id}`);
  const internetUrl = internetShareUrlFor(share);
  const urls = internetUrl ? [internetUrl, ...localUrls] : localUrls;
  const primaryUrl = internetUrl || urls.find(url => !url.includes("127.0.0.1")) || urls[0] || `http://${localHost}:${port}/share/${share.id}`;
  return {
    id: share.id,
    createdAt: new Date(share.createdAt).toISOString(),
    expiresAt: new Date(share.expiresAt).toISOString(),
    expiresInSeconds: Math.max(0, Math.floor((share.expiresAt - Date.now()) / 1000)),
    itemCount: share.itemIds.length,
    hasPin: Boolean(share.pinHash),
    allowDownloads: Boolean(share.allowDownloads),
    privacy: share.privacy || {},
    scope: share.scope || {},
    internetUrl,
    internetActive: Boolean(internetUrl),
    primaryUrl,
    urls,
    qrUrl: `/api/share/qr?id=${encodeURIComponent(share.id)}`
  };
}

function internetShareUrlFor(share) {
  if (
    share &&
    internetShare.status === "running" &&
    internetShare.publicBaseUrl &&
    internetShare.shareId === share.id
  ) {
    return `${internetShare.publicBaseUrl}/share/${share.id}`;
  }
  return "";
}

function publicSharedLibrary(share) {
  const available = new Set(library.sources.filter(source => existsSync(source.path)).map(source => source.id));
  const items = Array.from(share.publicIds, ([publicId, snapshot]) => ({ publicId, item: sharedSnapshot(snapshot) }))
    .filter(({ item }) => item && item.live !== false && available.has(item.sourceId))
    .map(({ item, publicId }, index) => publicSharedItem(share, item, index, publicId));
  return {
    share: viewerShare(share),
    library: {
      name: share.privacy.hideSourceNames ? "Photu Share" : unique(items.map(item => item.sourceName)).join(", "),
      itemCount: items.length,
      photoCount: items.filter(item => item.kind === "photo").length,
      videoCount: items.filter(item => item.kind === "video").length,
      items
    }
  };
}

function publicSharedItem(share, item, index = 0, publicId) {
  const privacy = share.privacy || {};
  return {
    id: publicId,
    name: privacy.hideFileNames ? sharedDisplayName(item, index) : item.name,
    kind: item.kind,
    type: item.type,
    size: item.size,
    sourceName: privacy.hideSourceNames ? "" : item.sourceName,
    relativePath: privacy.hideRelativePaths || privacy.hideFileNames ? "" : item.relativePath,
    date: new Date(item.takenAt).toISOString(),
    takenAt: item.takenAt,
    dateSource: privacy.hideCamera ? "" : item.dateSource,
    camera: privacy.hideCamera ? "" : item.camera || "",
    gps: privacy.hideGps ? null : item.gps || null,
    isRaw: Boolean(item.isRaw),
    isScreenshot: Boolean(item.isScreenshot),
    color: item.color,
    mediaUrl: `/share/media?share=${share.id}&item=${publicId}`,
    thumbUrl: `/share/media?share=${share.id}&item=${publicId}&thumb=1`,
    downloadUrl: share.allowDownloads ? `/share/media?share=${share.id}&item=${publicId}&download=1` : ""
  };
}

function sharedDisplayName(item, index) {
  const number = String(index + 1).padStart(3, "0");
  if (item.kind === "video") {
    return `Video ${number}`;
  }
  if (item.isRaw) {
    return `RAW ${number}`;
  }
  return `Photo ${number}`;
}

function sharedDownloadName(share, item) {
  if (!share.privacy || !share.privacy.hideFileNames) {
    return item.name;
  }
  const extension = item.extension ? `.${item.extension}` : extname(item.name);
  return `${item.kind === "video" ? "video" : "photo"}${extension}`;
}

function findLiveItem(id) {
  const item = itemById.get(id);
  if (!item) {
    const error = new Error("Item not found");
    error.status = 404;
    throw error;
  }
  if (!existsSync(item.path)) {
    const error = new Error("Original file is offline");
    error.status = 404;
    throw error;
  }
  return item;
}

function sharedSnapshot(snapshot) {
  const item = snapshot && itemById.get(snapshot.id);
  return item && item.size === snapshot.size && item.lastModified === snapshot.lastModified ? item : null;
}

async function findSharedLiveItem(share, id) {
  const item = sharedSnapshot(share.publicIds.get(id));
  if (!item) throw httpError(404, "Item is not in this share");
  const info = await stat(item.path);
  if (info.size !== item.size || info.mtimeMs !== item.lastModified) throw httpError(404, "Shared file changed");
  return item;
}

function findSource(id) {
  const source = library.sources.find(entry => entry.id === id);
  if (!source) {
    const error = new Error("Source not found");
    error.status = 404;
    throw error;
  }
  return source;
}

function getShare(id) {
  const share = activeShares.get(id);
  if (!share) {
    const error = new Error("Share link not found");
    error.status = 404;
    throw error;
  }
  if (Date.now() >= share.expiresAt) {
    activeShares.delete(id);
    if (internetShare.shareId === id) void stopInternetShare();
    const error = new Error("Share link expired");
    error.status = 410;
    throw error;
  }
  return share;
}

function authenticateShare(share, pin) {
  if (share.blockedUntil > Date.now()) throw httpError(429, "Too many attempts. Try again in five minutes.");
  if (!share.pinHash || hashSharePin(share.id, String(pin || "").trim()) === share.pinHash) {
    share.failedAttempts = 0;
    if (share.accessTokens.size >= 64) share.accessTokens.delete(share.accessTokens.keys().next().value);
    const accessToken = randomBytes(18).toString("base64url");
    share.accessTokens.set(accessToken, share.expiresAt);
    return {
      accessToken,
      expiresAt: new Date(share.expiresAt).toISOString(),
      share: viewerShare(share)
    };
  }
  share.failedAttempts++;
  if (share.failedAttempts >= 10) {
    share.blockedUntil = Date.now() + 5 * 60 * 1000;
    share.failedAttempts = 0;
  }
  const error = new Error("Incorrect PIN");
  error.status = 401;
  throw error;
}

function viewerShare(share) {
  return { id: share.id, expiresAt: new Date(share.expiresAt).toISOString(), allowDownloads: share.allowDownloads, hasPin: Boolean(share.pinHash), privacy: share.privacy };
}

function requireShareAccess(share, request, url) {
  if (!share.pinHash) {
    return;
  }
  const token = url.searchParams.get("access") || request.headers["x-photu-access"];
  if (token && share.accessTokens.get(token) > Date.now()) {
    return;
  }
  const error = new Error("PIN required");
  error.status = 401;
  throw error;
}

async function startInternetShare(share) {
  if (!share) {
    const error = new Error("Start a Phone Share first");
    error.status = 400;
    throw error;
  }
  if (!share.pinHash) {
    const error = new Error("Internet Share needs a PIN. Set a PIN and regenerate the share.");
    error.status = 400;
    throw error;
  }
  if (
    internetShare.status === "running" &&
    internetShare.process &&
    internetShare.publicBaseUrl &&
    internetShare.shareId === share.id
  ) {
    return publicInternetShare();
  }

  await stopInternetShare();
  internetShare.status = "starting";
  internetShare.shareId = share.id;
  internetShare.startedAt = Date.now();
  internetShare.lastError = "";
  internetShare.output = "";

  getShare(share.id);
  const tunnelServer = createInternetShareServer(share.id);
  internetShare.server = tunnelServer;
  await listenOnLoopback(tunnelServer);
  internetShare.localPort = tunnelServer.address().port;

  try {
    const cloudflaredPath = await ensureCloudflared();
    if (internetShare.server !== tunnelServer) throw httpError(409, "Share stopped");
    getShare(share.id);
    const tunnel = spawn(cloudflaredPath, [
      "tunnel",
      "--no-autoupdate",
      "--url",
      `http://127.0.0.1:${internetShare.localPort}`
    ], {
      cwd: root,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    internetShare.process = tunnel;
    tunnel.stdout.on("data", chunk => appendInternetShareOutput(chunk));
    tunnel.stderr.on("data", chunk => appendInternetShareOutput(chunk));
    tunnel.on("exit", code => {
      if (internetShare.process === tunnel) {
        internetShare.process = null;
        internetShare.publicBaseUrl = "";
        internetShare.status = code === 0 ? "stopped" : "error";
        internetShare.lastError = code === 0 ? "" : "Cloudflare tunnel stopped unexpectedly";
        closeInternetShareServer();
      }
    });
    const base = await waitForCloudflareUrl(tunnel);
    if (internetShare.process !== tunnel) throw httpError(409, "Share stopped");
    internetShare.publicBaseUrl = base;
    internetShare.status = "running";
    return publicInternetShare();
  } catch (error) {
    if (internetShare.server !== tunnelServer) throw error;
    internetShare.status = "error";
    internetShare.lastError = error.message || "Could not start Internet Share";
    await stopInternetShare({ keepError: true });
    throw error;
  }
}

async function stopInternetShare(options = {}) {
  const processToStop = internetShare.process;
  const serverToClose = internetShare.server;
  internetShare.process = null;
  internetShare.server = null;
  internetShare.publicBaseUrl = "";
  internetShare.localPort = 0;
  internetShare.shareId = "";
  internetShare.startedAt = 0;
  internetShare.output = "";
  internetShare.status = options.keepError ? "error" : "idle";
  if (!options.keepError) {
    internetShare.lastError = "";
  }
  if (processToStop) {
    processToStop.kill();
  }
  if (serverToClose) {
    await closeServer(serverToClose);
  }
  return publicInternetShare();
}

function createInternetShareServer(shareId) {
  return createServer(async (request, response) => {
    responseHeaders(response);
    try {
      if (internetShare.shareId !== shareId) throw httpError(404, "Share stopped");
      getShare(shareId);
      const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
      if (url.pathname === "/" && internetShare.shareId) {
        response.writeHead(302, { location: `/share/${internetShare.shareId}` });
        response.end();
        return;
      }
      if (url.pathname.startsWith("/share/")) {
        await handleShare(request, response, url, shareId);
        return;
      }
      if (request.method === "GET" && url.pathname === "/share.css") {
        await serveStaticFile(response, join(root, "share.css"), "text/css; charset=utf-8");
        return;
      }
      if (request.method === "GET" && url.pathname === "/share.js") {
        await serveStaticFile(response, join(root, "share.js"), "text/javascript; charset=utf-8");
        return;
      }
      if (request.method === "GET" && url.pathname === "/assets/photu-logo.svg") {
        await serveStaticFile(response, join(root, "assets", "photu-logo.svg"), "image/svg+xml");
        return;
      }
      sendJson(response, 404, { error: "Only temporary Photu Share links are available here" });
    } catch (error) {
      sendJson(response, error.status || 500, { error: error.status ? error.message : "Share server error" });
    }
  });
}

function listenOnLoopback(tunnelServer) {
  return new Promise((resolvePromise, rejectPromise) => {
    tunnelServer.once("error", rejectPromise);
    tunnelServer.listen(0, "127.0.0.1", () => {
      tunnelServer.off("error", rejectPromise);
      resolvePromise();
    });
  });
}

function closeInternetShareServer() {
  const serverToClose = internetShare.server;
  internetShare.server = null;
  if (serverToClose) {
    closeServer(serverToClose).catch(() => {});
  }
}

function closeServer(serverToClose) {
  return new Promise(resolvePromise => {
    serverToClose.close(() => resolvePromise());
    serverToClose.closeAllConnections();
  });
}

async function ensureCloudflared() {
  const configured = process.env.PHOTU_CLOUDFLARED_PATH;
  if (configured && existsSync(configured)) {
    return configured;
  }
  const toolsDir = join(dataDir, "tools");
  const localName = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
  const localPath = join(toolsDir, localName);
  if (existsSync(localPath)) {
    return localPath;
  }
  const bundledPath = join(root, "tools", localName);
  if (existsSync(bundledPath)) {
    return bundledPath;
  }
  const pathCommand = await findCloudflaredOnPath();
  if (pathCommand) {
    return pathCommand;
  }
  if (process.platform !== "win32") {
    throw new Error("Install cloudflared and make it available on PATH to use Internet Share.");
  }
  await mkdir(toolsDir, { recursive: true });
  await downloadCloudflared(localPath);
  return localPath;
}

function findCloudflaredOnPath() {
  const command = process.platform === "win32" ? "where.exe" : "which";
  return new Promise(resolvePromise => {
    const child = spawn(command, ["cloudflared"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let output = "";
    child.stdout.on("data", chunk => {
      output += String(chunk);
    });
    child.on("error", () => resolvePromise(""));
    child.on("exit", code => {
      const first = output.split(/\r?\n/).map(line => line.trim()).find(Boolean);
      resolvePromise(code === 0 && first ? first : "");
    });
  });
}

async function downloadCloudflared(destinationPath) {
  const tempPath = `${destinationPath}.download`;
  await unlink(tempPath).catch(() => {});
  await downloadFile(CLOUDFLARED_WINDOWS_URL, tempPath);
  await rename(tempPath, destinationPath);
}

function downloadFile(url, destinationPath, redirects = 0) {
  return new Promise((resolvePromise, rejectPromise) => {
    const request = httpsGet(url, {
      headers: {
        "user-agent": "Photu Internet Share"
      }
    }, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location && redirects < 5) {
        response.resume();
        downloadFile(new URL(response.headers.location, url).toString(), destinationPath, redirects + 1)
          .then(resolvePromise)
          .catch(rejectPromise);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        rejectPromise(new Error(`Could not download Cloudflare tunnel helper (${response.statusCode})`));
        return;
      }
      const file = createWriteStream(destinationPath);
      pipeline(response, file).then(resolvePromise, rejectPromise);
    });
    request.setTimeout(30000, () => request.destroy(new Error("Helper download timed out")));
    request.on("error", rejectPromise);
  });
}

function waitForCloudflareUrl(tunnelProcess) {
  return new Promise((resolvePromise, rejectPromise) => {
    const timeout = setTimeout(() => {
      rejectPromise(new Error("Cloudflare did not return a public link in time"));
    }, 45000);

    const inspectOutput = () => {
      const match = internetShare.output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match) {
        clearTimeout(timeout);
        resolvePromise(match[0].replace(/\/+$/, ""));
      }
    };

    const onData = () => inspectOutput();
    tunnelProcess.stdout.on("data", onData);
    tunnelProcess.stderr.on("data", onData);
    inspectOutput();
    tunnelProcess.once("error", error => {
      clearTimeout(timeout);
      rejectPromise(error);
    });
    tunnelProcess.once("exit", code => {
      clearTimeout(timeout);
      rejectPromise(new Error(`Cloudflare tunnel exited before creating a link (${code})`));
    });
  });
}

function appendInternetShareOutput(chunk) {
  internetShare.output = `${internetShare.output}${String(chunk)}`.slice(-12000);
}

function publicInternetShare() {
  const share = internetShare.shareId ? activeShares.get(internetShare.shareId) : null;
  const baseUrl = internetShare.publicBaseUrl || "";
  return {
    active: internetShare.status === "running" && Boolean(baseUrl),
    status: internetShare.status,
    provider: internetShare.provider,
    publicBaseUrl: baseUrl,
    url: share && baseUrl ? `${baseUrl}/share/${share.id}` : "",
    shareId: share ? share.id : internetShare.shareId,
    startedAt: internetShare.startedAt ? new Date(internetShare.startedAt).toISOString() : "",
    localPort: internetShare.localPort,
    lastError: internetShare.lastError
  };
}

async function ensureThumbnail(item) {
  if (!canGenerateServerThumbnail(item)) {
    return null;
  }
  const outputPath = thumbnailPath(item);
  if (existsSync(outputPath)) {
    return outputPath;
  }
  if ((thumbnailFailures.get(outputPath) || 0) > Date.now()) return null;
  return thumbnailQueue.run(outputPath, async () => {
    if (existsSync(outputPath)) return outputPath;
    const temporary = `${outputPath}.tmp`;
    try {
      await generateImageThumbnail(item.path, temporary);
      await rename(temporary, outputPath);
      generatedThumbnails++;
      if (!thumbnailPruning && (generatedThumbnails === 1 || generatedThumbnails % 64 === 0)) {
        thumbnailPruning = pruneThumbnails(thumbDir).catch(() => {}).finally(() => { thumbnailPruning = null; });
      }
      return outputPath;
    } catch {
      if (thumbnailFailures.size >= 1024) thumbnailFailures.delete(thumbnailFailures.keys().next().value);
      thumbnailFailures.set(outputPath, Date.now() + 60000);
      return null;
    } finally { await unlink(temporary).catch(() => {}); }
  });
}

function canGenerateServerThumbnail(item) {
  if (!item || item.kind !== "photo" || item.isRaw) {
    return false;
  }
  return process.platform === "win32" && ["jpg", "jpeg", "png", "bmp", "gif", "tif", "tiff"].includes(item.extension);
}

function thumbnailPath(item) {
  const key = createHash("sha1")
    .update(`${item.id}:${item.size}:${item.lastModified}`)
    .digest("hex");
  return join(thumbDir, `${key}.jpg`);
}

function generateImageThumbnail(inputPath, outputPath) {
  if (process.platform !== "win32") {
    return Promise.reject(new Error("Server thumbnail generation is only configured for Windows"));
  }
  const script = `
$ErrorActionPreference = 'Stop'
$src = $env:PHOTU_THUMB_SOURCE
$dst = $env:PHOTU_THUMB_DESTINATION
$size = 420
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile($src)
try {
  if ($img.PropertyIdList -contains 274) {
    $orientation = [BitConverter]::ToUInt16($img.GetPropertyItem(274).Value, 0)
    $rotations = @{ 2=4; 3=2; 4=6; 5=5; 6=1; 7=7; 8=3 }
    if ($rotations.ContainsKey([int]$orientation)) { $img.RotateFlip([System.Drawing.RotateFlipType]$rotations[[int]$orientation]) }
  }
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $graphics = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $graphics.Clear([System.Drawing.Color]::FromArgb(242, 244, 247))
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $scale = [Math]::Max($size / $img.Width, $size / $img.Height)
    $drawWidth = [int][Math]::Ceiling($img.Width * $scale)
    $drawHeight = [int][Math]::Ceiling($img.Height * $scale)
    $left = [int](($size - $drawWidth) / 2)
    $top = [int](($size - $drawHeight) / 2)
    $graphics.DrawImage($img, $left, $top, $drawWidth, $drawHeight)
    $bmp.Save($dst, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  } finally {
    $graphics.Dispose()
    $bmp.Dispose()
  }
} finally {
  $img.Dispose()
}
`;
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
      env: { ...process.env, PHOTU_THUMB_SOURCE: inputPath, PHOTU_THUMB_DESTINATION: outputPath },
      stdio: "ignore",
      windowsHide: true
    });
    const timeout = setTimeout(() => { child.kill(); reject(new Error("Thumbnail generation timed out")); }, 15000);
    child.on("exit", code => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error("Thumbnail generation failed"));
      }
    });
    child.on("error", error => { clearTimeout(timeout); reject(error); });
  });
}

function cleanExpiredShares() {
  const now = Date.now();
  for (const [id, share] of activeShares) {
    if (share.expiresAt <= now) {
      activeShares.delete(id);
      if (internetShare.shareId === id) {
        stopInternetShare().catch(() => {});
      }
      continue;
    }
    for (const [token, expiresAt] of share.accessTokens) {
      if (expiresAt <= now) {
        share.accessTokens.delete(token);
      }
    }
  }
}

async function streamFile(request, response, filePath, options = {}) {
  const fileStat = await stat(filePath);
  const contentType = contentTypes.get(extname(filePath).toLowerCase()) || "application/octet-stream";
  const headers = {
    "content-type": contentType,
    "accept-ranges": "bytes",
    "cache-control": options.cacheControl || "private, max-age=3600"
  };
  if (options.attachment) {
    const filename = sanitizeDownloadName(options.filename || basename(filePath));
    headers["content-disposition"] = `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/'/g, "%27")}`;
  }
  const range = parseByteRange(request.headers.range, fileStat.size);
  if (range === false) {
    response.writeHead(416, { ...headers, "content-range": `bytes */${fileStat.size}` });
    response.end();
    return;
  }
  response.writeHead(range ? 206 : 200, {
    ...headers,
    "content-length": range ? range.end - range.start + 1 : fileStat.size,
    ...(range ? { "content-range": `bytes ${range.start}-${range.end}/${fileStat.size}` } : {})
  });
  try { await pipeline(createReadStream(filePath, range || undefined), response); }
  catch (error) { if (error.code !== "ERR_STREAM_PREMATURE_CLOSE") throw error; }
}

function startWatchers() {
  for (const [id, watcher] of watchers) {
    if (!library.sources.some(source => source.id === id && source.watching && existsSync(source.path))) {
      watcher.close();
      watchers.delete(id);
      clearTimeout(rescanTimers.get(id));
      rescanTimers.delete(id);
    }
  }
  for (const source of library.sources) {
    if (watchers.has(source.id)) continue;
    if (!source.watching || !existsSync(source.path)) {
      continue;
    }
    try {
      const watcher = watch(source.path, { recursive: process.platform === "win32" }, (_, filename) => {
        if (filename && (isWithin(dataDir, join(source.path, String(filename))) || isWithin(join(root, "dist"), join(source.path, String(filename))))) return;
        source.status = "Changed";
        scheduleSourceRescan(source);
      });
      watchers.set(source.id, watcher);
      watcher.on("error", () => {
        watcher.close();
        if (watchers.get(source.id) === watcher) watchers.delete(source.id);
        source.status = "Watch unavailable";
      });
    } catch (error) {
      source.status = "Watch unavailable";
    }
  }
}

async function startDriveMonitor() {
  knownDrivePaths = new Set((await listDrives()).map(drive => normalizeUserPath(drive.path)));
  setInterval(async () => {
    try {
      const drives = await listDrives();
      const nextDrivePaths = new Set(drives.map(drive => normalizeUserPath(drive.path)));
      let changed = !sameSet(knownDrivePaths, nextDrivePaths);
      for (const source of library.sources) {
        const previousProfile = source.profile || {};
        const wasOnline = Boolean(previousProfile.online);
        const nextProfile = createDriveProfile(source.path, previousProfile);
        const isOnline = Boolean(nextProfile.online);
        const previousStatus = source.status;
        const profileChanged = hasDriveProfileChanged(previousProfile, nextProfile);

        if (profileChanged) {
          source.profile = nextProfile;
          changed = true;
        }
        if (!wasOnline && isOnline) {
          source.status = "Reconnected";
          scheduleSourceRescan(source);
        } else if (!isOnline && source.status !== "Scanning") {
          source.status = "Offline";
        }
        if (source.status !== previousStatus) {
          changed = true;
        }
      }
      knownDrivePaths = nextDrivePaths;
      if (changed) {
        startWatchers();
        await saveLibrary();
      }
    } catch (error) {
      // Drive polling is opportunistic; folder watching still handles normal changes.
    }
  }, 10000).unref();
}

function closeWatchers() {
  for (const timer of rescanTimers.values()) clearTimeout(timer);
  rescanTimers.clear();
  for (const watcher of watchers.values()) {
    watcher.close();
  }
  watchers.clear();
}

function scheduleSourceRescan(source) {
  clearTimeout(rescanTimers.get(source.id));
  rescanTimers.set(source.id, setTimeout(() => {
    rescanTimers.delete(source.id);
    enqueueScan(async () => {
      if (library.sources.includes(source) && existsSync(source.path)) {
        await scanSource(source);
      }
    }).catch(error => { scanStatus.lastError = error.message; });
  }, 1500));
}

function refreshSourceStatuses() {
  for (const source of library.sources) {
    if (["Scanning", "Changed", "Error", "Needs attention", "Cancelled", "Watch unavailable"].includes(source.status)) {
      continue;
    }
    const next = existsSync(source.path) ? "Ready" : "Offline";
    if (next !== source.status) library.updatedAt = Math.max(Date.now(), library.updatedAt + 1);
    source.status = next;
  }
}

function createDriveProfile(sourcePath, previousProfile = {}) {
  const parsed = parse(resolve(sourcePath));
  const rootPath = parsed.root || sourcePath;
  const online = existsSync(sourcePath);
  const rootOnline = existsSync(rootPath);
  return {
    root: rootPath,
    name: basename(rootPath) || rootPath,
    sourcePath,
    online,
    lastSeenAt: online || rootOnline ? Date.now() : previousProfile.lastSeenAt || null,
    portableDataDir: dataDir,
    platform: process.platform
  };
}

function hasDriveProfileChanged(previousProfile = {}, nextProfile = {}) {
  return previousProfile.root !== nextProfile.root ||
    previousProfile.name !== nextProfile.name ||
    previousProfile.sourcePath !== nextProfile.sourcePath ||
    previousProfile.online !== nextProfile.online ||
    previousProfile.portableDataDir !== nextProfile.portableDataDir ||
    previousProfile.platform !== nextProfile.platform ||
    (!previousProfile.lastSeenAt && Boolean(nextProfile.lastSeenAt));
}

function sameSet(first, second) {
  if (first.size !== second.size) {
    return false;
  }
  for (const value of first) {
    if (!second.has(value)) {
      return false;
    }
  }
  return true;
}

async function listDrives() {
  if (process.platform !== "win32") {
    return [{ name: "/", path: "/", type: "root", online: existsSync("/") }];
  }
  const letters = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index) + ":" + sep);
  const drives = await Promise.all(letters.map(async drive => {
    const info = await stat(drive).catch(() => null);
    return info?.isDirectory() ? { name: drive, path: drive, type: "drive", online: true } : null;
  }));
  return drives.filter(Boolean);
}

async function browsePath(inputPath) {
  if (!inputPath) {
    return { path: "", parent: "", entries: await listDrives() };
  }
  const currentPath = normalizeUserPath(inputPath);
  const entries = await readdir(currentPath, { withFileTypes: true });
  return {
    path: currentPath,
    parent: parentPath(currentPath),
    entries: entries
      .filter(entry => entry.isDirectory() && !SKIP_DIRECTORIES.has(entry.name))
      .map(entry => ({
        name: entry.name,
        path: join(currentPath, entry.name),
        type: "directory",
        online: true
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  };
}

function parentPath(value) {
  const parsed = parse(value);
  const parent = dirname(value);
  return parent === value || value === parsed.root ? "" : parent;
}

function normalizeUserPath(value) {
  return resolve(String(value || "").trim());
}

function samePath(a, b) {
  return normalizeUserPath(a).toLowerCase() === normalizeUserPath(b).toLowerCase();
}

function relativeFromSource(sourcePath, filePath) {
  const source = normalizeUserPath(sourcePath);
  const full = normalizeUserPath(filePath);
  return full.slice(source.length).replace(/^[/\\]+/, "").replace(/\\/g, "/");
}

function stableItemId(sourceId, relativePath) {
  return `${sourceId}:${relativePath}`;
}

function createId(prefix, value) {
  const random = randomUUID ? randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${slugify(value)}-${random}`;
}

function slugify(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "item";
}

function unique(values) {
  return Array.from(new Set(values));
}

function isSupportedFile(name) {
  const extension = getExtension(name);
  return IMAGE_EXTENSIONS.has(extension) || VIDEO_EXTENSIONS.has(extension) || RAW_EXTENSIONS.has(extension);
}

function getExtension(name) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function isScreenshotName(name, relativePath) {
  const value = `${name} ${relativePath}`.toLowerCase();
  return value.includes("screenshot") || value.includes("screen shot") || value.includes("snip") || value.includes("screen_record");
}

function colorFromString(input) {
  let hash = 0;
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 31 + input.charCodeAt(index)) >>> 0;
  }
  const palettes = [
    ["#dbe7e1", "#8fb8a0"],
    ["#f2d7cf", "#d98572"],
    ["#dce1ef", "#8d9ec7"],
    ["#f7edbe", "#d0b956"],
    ["#d8ecee", "#77b9c0"],
    ["#e5ddee", "#ab93c2"]
  ];
  const pair = palettes[hash % palettes.length];
  return `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`;
}

function formatLibraryName() {
  if (!library.sources.length) {
    return "Photu Share";
  }
  if (library.sources.length === 1) {
    return library.sources[0].name || "Photu Share";
  }
  return `${library.sources.length} sources`;
}

function shareUrls(pathname) {
  const address = server.address();
  const listenPort = typeof address === "object" && address ? address.port : port;
  if (host === "127.0.0.1") return [`http://${host}:${listenPort}${pathname}`];
  const urls = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) {
        urls.push(`http://${entry.address}:${listenPort}${pathname}`);
      }
    }
  }
  urls.push(`http://${localHost}:${listenPort}${pathname}`);
  return unique(urls);
}

function hashSharePin(id, pin) {
  return createHash("sha256").update(`${id}:${pin}`).digest("hex");
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function sendSvg(response, svg) {
  response.writeHead(200, {
    "content-type": "image/svg+xml; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(svg);
}

function sanitizeDownloadName(name) {
  return String(name || "photu-media").replace(/["\r\n\\/:*?<>|]+/g, "_");
}

function sendJson(response, status, data) {
  if (response.headersSent || response.destroyed) { response.destroy(); return; }
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(JSON.stringify(data));
}

function openPath(filePath, reveal = false) {
  const windows = process.platform === "win32";
  const args = windows ? [reveal ? "/select," + filePath : filePath] : [reveal ? dirname(filePath) : filePath];
  const child = spawn(windows ? "explorer.exe" : "xdg-open", args, { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", error => console.warn("Unable to launch file manager:", error.message));
  child.unref();
}

function revealPath(filePath) {
  openPath(filePath, true);
}

function createEmptyLibrary() {
  return {
    version: 1,
    portable: true,
    dataDir,
    updatedAt: Date.now(),
    sources: [],
    albums: [],
    items: []
  };
}

async function loadLibrary() {
  return libraryStore.load(createEmptyLibrary());
}

async function saveLibrary() {
  library.updatedAt = Math.max(Date.now(), library.updatedAt + 1);
  await libraryStore.save(library);
}

async function enqueueScan(task) {
  scanStatus.queueDepth += 1;
  const run = async () => {
    if (shuttingDown) return;
    cancelRequested = false;
    scanStatus.queueDepth = Math.max(0, scanStatus.queueDepth - 1);
    return task();
  };
  scanning = scanning.then(run, run);
  return scanning;
}
