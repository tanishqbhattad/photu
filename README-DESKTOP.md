# Photu Desktop

Photu indexes folders and drives without moving the originals. It uses local metadata, filename dates and file modification times. No AI models, paid APIs or runtime npm dependencies are needed for the Node version.

## Run

- **Windows app:** open the unsigned Photu executable from `dist/electron`. Closing the window keeps the server running when the tray is available. Use **Quit** in the tray to stop it. The app stores its catalog under Electron's user data directory, in `data`.
- **Portable folder:** run `Photu-Portable.cmd` in `dist/Photu-Portable` with Node.js 22 or newer installed. Open http://127.0.0.1:4173 and keep the console open. This version stores the library beside the launcher.
- **From source:** run `node desktop-server.mjs` from this folder. For browser-only mode without desktop features, run `node dev-server.mjs` instead. Browser mode uses IndexedDB and requires a local HTTP server.

Set `PHOTU_DATA_DIR` to override the data directory. Avoid running two processes against the same directory. Stop Photu before backing up or restoring `data/library.json`. It contains private file paths, camera and location information. Do not distribute a portable folder after use without removing personal data from the copy.

## Library

Use **Add Source** to extend the current library. **New Library** replaces the catalog and saved albums after the new scan succeeds. Stop Scan cancels the current scan. Windows folder watching and drive polling trigger rescans; unchanged file metadata is reused. Drive identity is path-based, so avoid reusing a drive letter for a different disk while Photu is open.

Desktop thumbnails are created on demand using Windows PowerShell and System.Drawing for compatible images. The disk cache is periodically trimmed toward 512 MiB or 5,000 entries. Other image formats depend on browser support. Video playback supports byte ranges. RAW and video tiles use placeholders. Duplicate and similar sets are review suggestions based on file samples or time and size, not proof that full files match.

## Phone Share

The desktop server listens on all interfaces by default. Desktop management requests are restricted to this computer. Set `HOST=127.0.0.1` to disable LAN access. Local sharing uses HTTP, so use it only on a trusted network.

Phone Share creates a temporary link with optional PIN, scope and expiry. Internet Share requires a PIN and uses Cloudflare Quick Tunnel. On Windows the app can download the helper on first use. Set `PHOTU_CLOUDFLARED_PATH` to use your own installed helper. Keep the computer awake and drives connected.

Anyone with access to a preview can save it. Gallery privacy controls do not strip metadata from original files. Stopping a share prevents further requests but cannot recall files already delivered.

## Development

Use `npm ci` to install Electron and build tools. Run these from the project root:

- `npm test` runs unit tests and a synthetic loopback server integration test.
- `npm run test:ui` runs the offscreen Electron smoke test with a temporary catalog.
- `npm run electron` starts the desktop shell on a dynamically chosen port.
- `npm run package:portable` refreshes the Node folder without clearing its existing data.
- `npm run package:electron` builds the unsigned Windows executable.

`app.js` handles the gallery and browser storage. `desktop-server.mjs` coordinates desktop scans, playback, sharing and watchers. `lib/` contains the shared metadata reader, scan merge, serialized catalog writes, HTTP policy, thumbnail work queue, cache pruning and QR encoding. The phone viewer uses `share.html`, `share.js` and `share.css`. Only the frontend files listed in `lib/http-policy.mjs` can be served as static assets.
