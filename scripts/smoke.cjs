const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { mkdtemp, rm, writeFile, stat } = require("node:fs/promises");
const { fork, spawn } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");

async function run() {
  const dir = await mkdtemp(join(tmpdir(), "photu-smoke-"));
  let backend;
  try {
    const path = join(dir, "fixture.png");
    await writeFile(path, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
    const info = await stat(path);
    const source = { id: "source", name: "Test", path: dir, status: "Ready", watching: false, itemCount: 1500 };
    const items = Array.from({ length: 1500 }, (_, i) => ({
      id: "item-" + i, sourceId: source.id, name: "Frame" + i + ".png", path, live: true,
      takenAt: new Date(2024, 0, 1).getTime() + i * 600000, kind: "photo",
      size: info.size, lastModified: info.mtimeMs, relativePath: "Frame" + i + ".png"
    }));
    await writeFile(join(dir, "library.json"), JSON.stringify({ sources: [source], items }));
    const env = { ...process.env, PHOTU_DATA_DIR: dir, HOST: "127.0.0.1", PORT: "0" };
    backend = fork(join(__dirname, "../desktop-server.mjs"), [], { env });
    const [{ port }] = await once(backend, "message");
    const child = spawn(require("electron"), [__filename, String(port)], { env, stdio: "inherit", windowsHide: true });
    const [code] = await once(child, "exit");
    assert.equal(code, 0);
  } finally {
    if (backend?.connected) {
      const exited = once(backend, "exit");
      backend.send({ type: "shutdown" });
      await exited;
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 4 });
  }
}

async function check() {
  const { app, BrowserWindow, session } = require("electron");
  app.setPath("userData", join(process.env.PHOTU_DATA_DIR, "profile"));
  await app.whenReady();
  const origin = "http://127.0.0.1:" + process.argv[2];
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(origin + "/") }));
  const win = new BrowserWindow({ show: false, width: 1280, height: 860, webPreferences: { offscreen: true, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on("console-message", (_, level, message) => {
    if (level === 3 && !message.includes("ERR_BLOCKED_BY_CLIENT")) errors.push(message);
  });
  await win.loadURL(origin);
  const result = await win.webContents.executeJavaScript(`(async () => {
    const el = selector => document.querySelector(selector);
    const pause = () => new Promise(resolve => setTimeout(resolve, 100));
    const wait = async selector => {
      for (let i = 0; i < 50; i++) {
        if (el(selector)) return el(selector);
        await pause();
      }
      throw Error("Missing " + selector);
    };
    await wait(".showcase-card");
    el('[data-mode="all"]').click();
    await wait(".media-tile");
    await pause();
    const gallery = el("#galleryScroll");
    const height = gallery.clientHeight;
    const initial = el(".media-tile").dataset.id;
    gallery.scrollTop = gallery.scrollHeight / 2;
    for (let i = 0; i < 30 && el(".media-tile").dataset.id === initial; i++) await pause();
    const scrolled = el(".media-tile").dataset.id;
    const position = [gallery.scrollTop, gallery.scrollHeight];
    for (let i = 0; i < 20 && !Array.from(document.querySelectorAll(".media-tile img")).some(img => img.naturalWidth); i++) await pause();
    const sample = el(".media-tile img");
    const decoded = [sample.complete, document.visibilityState, sample.src, sample.getBoundingClientRect().y];
    const tiles = document.querySelectorAll(".media-tile").length;
    const offline = Array.from(document.querySelectorAll(".tile-badge")).some(node => node.textContent === "OFFLINE");
    const images = Array.from(document.querySelectorAll(".media-tile img")).filter(img => img.naturalWidth > 0).length;
    el("#selectModeButton").click();
    el(".media-tile").click();
    await pause();
    el("#albumSelectedButton").click();
    await wait("#albumDialog[open]");
    el("#albumName").value = "Smoke test";
    el('#albumDialog button[value="save"]').click();
    await wait('[data-mode="albums"].active');
    await pause();
    const album = el("#timeline").textContent.includes("Smoke test");
    el("#shareButton").click();
    await wait("#shareDialog:not([hidden])");
    return { height, initial, scrolled, position, decoded, tiles, offline, images, album };
  })()`);
  console.log(result);
  assert.deepEqual(errors, []);
  assert.ok(result.height > 150 && result.tiles > 0 && result.tiles < 400);
  assert.notEqual(result.initial, result.scrolled);
  assert.ok(!result.offline && result.images && result.album);
}

if (process.versions.electron) {
  const { app } = require("electron");
  setTimeout(() => app.exit(1), 30000);
  check().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
} else {
  run().catch(error => { console.error(error); process.exitCode = 1; });
}
