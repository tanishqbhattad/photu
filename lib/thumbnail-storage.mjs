import { readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";

export async function pruneThumbnails(directory, maxBytes = 512 * 1024 * 1024, maxFiles = 5000) {
  const files = [];
  let bytes = 0;
  for (const name of await readdir(directory)) {
    if (!/^[a-f0-9]{40}\.jpg$/.test(name)) continue;
    const path = join(directory, name);
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) continue;
    files.push({ path, size: info.size, time: info.mtimeMs });
    bytes += info.size;
  }
  files.sort((a, b) => a.time - b.time);
  let count = files.length;
  for (const file of files) {
    if (bytes <= maxBytes && count <= maxFiles) break;
    try { await unlink(file.path); bytes -= file.size; count--; } catch { /* A streamed thumbnail may be locked on Windows. */ }
  }
  return { bytes, count };
}
