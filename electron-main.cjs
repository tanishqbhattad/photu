const { app, BrowserWindow, Menu, Tray, shell, dialog } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");

const dataDir = process.env.PHOTU_DATA_DIR || path.join(app.getPath("userData"), "data");
let backend, mainWindow, tray, origin;
let quitting = false;

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function startServer() {
  return new Promise((resolve, reject) => {
    let output = "";
    const child = spawn(process.execPath, [path.join(__dirname, "desktop-server.mjs")], {
      cwd: __dirname,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PORT: process.env.PORT || "0", PHOTU_DATA_DIR: dataDir },
      stdio: ["ignore", "ignore", "pipe", "ipc"],
      windowsHide: true
    });
    backend = child;
    const timeout = setTimeout(() => reject(new Error("The library took too long to open.")), 30000);
    child.stderr.on("data", chunk => { output = (output + chunk).slice(-2000); });
    child.on("error", error => { clearTimeout(timeout); reject(error); });
    child.once("message", message => {
      if (message.type !== "ready") return;
      clearTimeout(timeout);
      origin = "http://127.0.0.1:" + message.port;
      resolve();
    });
    child.once("exit", () => {
      clearTimeout(timeout);
      backend = null;
      if (!origin) reject(new Error(output || "The local server could not start."));
      else if (!quitting) {
        dialog.showErrorBox("Photu stopped", output || "The local server stopped unexpectedly.");
        app.quit();
      }
    });
  });
}

async function createTray() {
  try {
    const icon = await app.getFileIcon(process.execPath, { size: "small" });
    if (icon.isEmpty()) return;
    tray = new Tray(icon);
    tray.setToolTip("Photu");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open Photu", click: showWindow },
      { label: "Open in Browser", click: () => shell.openExternal(origin) },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() }
    ]));
    tray.on("click", showWindow);
  } catch { tray?.destroy(); tray = null; }
}

async function launch() {
  await startServer();
  await createTray();
  mainWindow = new BrowserWindow({
    width: 1280, height: 860, minWidth: 760, minHeight: 600,
    title: "Photu", backgroundColor: "#ffffff",
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    if (/^\/share\/share-[a-f0-9]+$/.test(target.pathname)) {
      if (target.protocol === "http:" && target.port === new URL(origin).port) {
        shell.openExternal(origin + target.pathname).catch(() => {});
      } else if (target.protocol === "https:" && /^[a-z0-9-]+\.trycloudflare\.com$/.test(target.hostname)) {
        shell.openExternal(target.origin + target.pathname).catch(() => {});
      }
    }
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  mainWindow.on("close", event => {
    if (!quitting && tray) { event.preventDefault(); mainWindow.hide(); }
  });
  mainWindow.on("closed", () => { mainWindow = null; });
  await mainWindow.loadURL(origin);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.whenReady().then(launch).catch(error => {
    dialog.showErrorBox("Could not open Photu", error.message);
    app.quit();
  });
}

app.on("window-all-closed", () => { if (!tray) app.quit(); });
app.on("before-quit", event => {
  if (!backend) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  const child = backend;
  const timeout = setTimeout(() => child.kill(), 5000);
  child.once("exit", () => { clearTimeout(timeout); app.quit(); });
  if (child.connected) child.send({ type: "shutdown" });
  else child.kill();
});
