<p align="center">
  <img src="assets/photu-logo.svg" width="64" alt="">
</p>

<h1 align="center">Photu</h1>

<p align="center"><strong>One camera roll for all the hard drives in your drawer.</strong></p>
<p align="center">A local photo and video gallery for Windows. Pick folders or entire drives, browse by date, and open a temporary gallery on your phone.</p>

<p align="center">
  <a href="https://github.com/tanishqbhattad/photu/releases/download/v0.2.0/Photu-0.2.0-Windows-x64.exe"><strong>Download for Windows x64</strong></a>
  &nbsp; &middot; &nbsp;
  <a href="https://github.com/tanishqbhattad/photu/releases/latest">Release notes</a>
  &nbsp; &middot; &nbsp;
  <a href="#run-from-source">Run from source</a>
</p>

![Photu's Showcase view displaying seven sample mountain illustrations from a local library](docs/showcase.png)

## Why I built it

I kept backing up my phones to an external drive. The backups worked. Finding a photo a year later meant guessing which phone I had taken it on and which of five folders called `DCIM` I had copied it into.

I wanted to plug in the drive and scroll back to a month, the way I do on my phone. So I built **Photu**. It leaves the folders alone and builds a timeline over them.

Then I wanted to look through a trip on my phone without copying the whole trip back. That's where **Phone Share** came from.

## Try it with one folder

1. [Download Photu v0.2.0](https://github.com/tanishqbhattad/photu/releases/download/v0.2.0/Photu-0.2.0-Windows-x64.exe) and run the standalone Windows x64 executable. No Node.js install or account needed. The build is unsigned. See the [release](https://github.com/tanishqbhattad/photu/releases/tag/v0.2.0) for its SHA-256 checksum.
2. Click **New Library** and choose a folder. To keep that library and include an external HDD, SSD or USB drive, choose **Add Source**.
3. Switch to **Months**, jump to a date, or search by filename or camera. Select a few pictures and choose **Save Album**.

**New Library** replaces the current catalog and its saved albums when the scan succeeds. Your originals stay where they are. Closing the window can leave Photu running in the tray. Choose **Quit** there to stop it.

## What you can do

| When you remember... | Try this |
| --- | --- |
| The month, but not the folder | Browse Years, Months or Days. Photu checks JPEG EXIF and supported video dates, then filenames and modification dates. |
| The camera or file type | Search by device or extension. Filter videos, photos, RAW files, screenshots or favorites. |
| The place | Open Map for pictures with GPS coordinates. |
| Copying the same trip twice | Review suggested duplicate and similar sets. Photu never deletes the originals. |
| Exactly which shot you need | Open the original or reveal its folder in Explorer. |
| Adding new files last night | Reconnect a remembered drive or rescan. Unchanged files reuse saved metadata. |

## Turn your laptop into a self-hosted photo gallery

Select a few photos, open **Phone Share**, set an expiry and a PIN, then scan the QR code or send yourself the link. Your phone opens a web gallery. Your laptop serves the files while it's awake and the drives are connected.

- **At home:** use the local link on a trusted Wi-Fi network. Local links use HTTP.
- **Away from home:** enable **Internet Share** for a PIN-protected link through a Cloudflare Quick Tunnel. This optional mode uses a third-party relay and can download the tunnel helper on first use.
- **When you're done:** stop the share or let the link expire. Anyone who could view an original could also save it. Hiding camera or GPS fields in the gallery doesn't remove embedded metadata.

### Is this a self-hosted Google Photos or Google Drive alternative?

For browsing a photo library on your own storage and sharing it temporarily, yes. Think of it as a **self-hosted photo drive** that uses the files you already have. Photu doesn't sync documents, back up your phone or connect to a Google account. Keep a separate backup of irreplaceable photos.

## Under the hood

The desktop app uses Electron, a Node.js server and plain JavaScript. The gallery renders a window of tiles around the viewport. A bounded thumbnail queue combines repeated requests, and a disk cache saves previews between visits. No paid APIs or local AI models are required.

**Current limits:** video and RAW tiles use placeholders. Playback and image support depend on installed codecs and the browser. Duplicate detection samples file contents and similar sets use time and size, so check the originals before acting. Drives are remembered by path.

## Run from source

With Node.js 22+ and Git:

```sh
git clone https://github.com/tanishqbhattad/photu.git
cd photu
node desktop-server.mjs
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). The server listens on all interfaces for phone sharing by default. Set `HOST=127.0.0.1` for local-only use. The catalog and thumbnails live in `data/` in this mode. Don't publish that directory.

For the desktop shell, tests and Windows packaging:

```sh
npm ci
npm test
npm run test:ui
npm run electron
npm run package:electron
```

See the [desktop guide](README-DESKTOP.md) for portable mode, storage locations and configuration.

## Help me test it

The most useful feedback is a real library that behaves differently from mine. [Open an issue](https://github.com/tanishqbhattad/photu/issues/new) with your Windows version, drive type, approximate library size and what happened. Please leave out private photos, paths, PINs and share links.

Built by [Tanishq Bhattad](https://github.com/tanishqbhattad) as a side project. If Photu helped you rediscover a forgotten folder, a star helps other people find it.
