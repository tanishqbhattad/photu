import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, writeFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function start(data) {
  const server = fork(new URL("../desktop-server.mjs", import.meta.url), [], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: "0", PHOTU_DATA_DIR: data },
    stdio: ["ignore", "ignore", "inherit", "ipc"]
  });
  const exited = once(server, "exit");
  const ready = await Promise.race([once(server, "message"), exited]);
  assert.equal(ready[0]?.type, "ready");
  const get = (path, options) => fetch("http://127.0.0.1:" + ready[0].port + path, options);
  const post = (path, body) => get(path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  return { get, post, async stop() {
    if (server.connected) server.send({ type: "shutdown" });
    const timer = setTimeout(() => server.kill(), 5000);
    const [code] = await exited;
    clearTimeout(timer);
    assert.equal(code, 0);
  } };
}

test("desktop catalog, cache, playback and scoped sharing", { timeout: 45000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "photu-integration-"));
  const data = join(dir, "data");
  const photos = join(dir, "photos");
  const folder = join(photos, "nested");
  const video = join(dir, "videos");
  let server;
  t.after(async () => {
    try { await server?.stop(); }
    finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
  });
  await mkdir(folder, { recursive: true });
  await mkdir(video);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const original = join(folder, "IMG_20240102.png");
  await writeFile(original, png);
  await writeFile(join(photos, "copy.png"), png);
  await writeFile(join(video, "clip.mp4"), "123456789");
  server = await start(data);
  const { get, post } = server;
  for (const path of ["/", "/lib/media-metadata.js", "/assets/photu-logo.svg"]) assert.equal((await get(path)).status, 200);
  for (const path of ["/data/library.json", "/desktop-server.mjs", "/lib/library-store.mjs", "/package.json"]) assert.equal((await get(path)).status, 404);
  assert.equal((await get("/api/library", { headers: { origin: "https://example.com" } })).status, 403);
  assert.equal((await get("/api/sources", { method: "POST", body: "{}" })).status, 415);
  const scanned = await post("/api/sources", { paths: [photos, video], replace: true });
  assert.equal(scanned.status, 200);
  const library = await scanned.json();
  assert.equal(library.items.length, 3);
  const image = library.items.find(i => i.name.startsWith("IMG"));
  const clip = library.items.find(i => i.kind === "video");
  assert.equal(image.duplicateCount, 2);
  assert.equal(image.dateSource, "File name");
  const tag = (await get("/api/library")).headers.get("etag");
  const conditional = () => get("/api/library", { headers: { "If-None-Match": tag } });
  assert.equal((await conditional()).status, 304);
  assert.equal((await post("/api/favorites", { ids: [image.id, clip.id], favorite: true })).status, 200);
  assert.equal((await conditional()).status, 200);
  await post("/api/albums", { name: "Keep", itemIds: [clip.id] });
  const range = await get(clip.mediaUrl, { headers: { range: "bytes=-3" } });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), "789");
  assert.equal((await get(clip.mediaUrl, { headers: { range: "bytes=15-" } })).status, 416);
  if (process.platform === "win32") {
    const thumbs = await Promise.all([get(image.thumbUrl), get(image.thumbUrl)]);
    for (const thumb of thumbs) {
      assert.equal(thumb.status, 200);
      assert.equal(thumb.headers.get("content-type"), "image/jpeg");
      assert.equal(Buffer.from(await thumb.arrayBuffer()).readUInt16BE(0), 0xffd8);
    }
    assert.equal((await readdir(join(data, "thumbs"))).length, 1);
  }

  const { share } = await (await post("/api/share/start", {
    pin: "8173", hideSourceNames: true, hideFileNames: true, itemIds: [image.id]
  })).json();
  const endpoint = "/share/api/" + share.id;
  assert.equal((await get(endpoint + "/library")).status, 401);
  assert.equal((await post(endpoint + "/auth", { pin: "0000" })).status, 401);
  const { accessToken } = await (await post(endpoint + "/auth", { pin: "8173" })).json();
  const headers = { "x-photu-access": accessToken };
  const shared = await (await get(endpoint + "/library", { headers })).json();
  assert.equal(shared.library.items.length, 1);
  assert.doesNotMatch(JSON.stringify(shared), /IMG_|nested|source-|127\.0\.0\.1/);
  const media = shared.library.items[0].mediaUrl;
  assert.equal((await get(media)).status, 401);
  assert.equal((await get(media + "&download=1", { headers })).status, 403);
  assert.equal((await get(media, { headers })).status, 200);
  await writeFile(original, "replacement");
  assert.equal((await get(media, { headers })).status, 404);
  const rescanned = await (await post("/api/rescan", {})).json();
  assert.equal(rescanned.items.filter(item => item.favorite).length, 2);
  assert.equal((await get(media, { headers })).status, 404);
  await post("/api/share/stop", { id: share.id });
  assert.equal((await get(endpoint + "/library", { headers })).status, 404);

  const other = join(dir, "other");
  await mkdir(other);
  for (let i = 0; i < 100; i++) await writeFile(join(other, i + ".jpg"), "fixture");
  const pending = post("/api/sources", { paths: [other], replace: true });
  let active = false;
  for (let i = 0; i < 50 && !active; i++) {
    active = (await (await get("/api/scan/status")).json()).scan.active;
    if (!active) await delay(2);
  }
  assert.ok(active);
  await post("/api/scan/cancel", {});
  assert.equal((await (await pending).json()).items.length, 3);
  await server.stop();
  server = await start(data);
  const restored = await (await server.get("/api/library")).json();
  assert.equal(restored.items.filter(item => item.favorite).length, 2);
  assert.deepEqual(restored.albums[0].itemIds, [clip.id]);
});
