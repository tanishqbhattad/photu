import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkQueue } from "../lib/work-queue.mjs";
import { createLibraryStore } from "../lib/library-store.mjs";
import { mergeScan } from "../lib/scan-merge.mjs";
import { readMediaMetadata } from "../lib/media-metadata.js";
import { pruneThumbnails } from "../lib/thumbnail-storage.mjs";
import { parseByteRange } from "../lib/http-policy.mjs";
import { generateQrSvg } from "../lib/qr.mjs";

async function temp(t) {
  const path = await mkdtemp(join(tmpdir(), "photu-unit-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test("atomic saves preserve invocation order and refuse a corrupt catalog", async t => {
  const dir = await temp(t);
  const path = join(dir, "library.json");
  const store = createLibraryStore(path);
  const value = { sources: [], items: [] };
  const writes = [];
  for (let i = 0; i < 10; i++) {
    value.items.push(i);
    writes.push(store.save(value));
  }
  value.items.push(100);
  await Promise.all(writes);
  assert.equal((await store.load({})).items.length, 10);
  assert.deepEqual(await readdir(dir), ["library.json"]);
  await writeFile(path, "{");
  await assert.rejects(store.load({}), /preserved/);
  assert.equal(await readFile(path, "utf8"), "{");
});

test("thumbnail work is coalesced and bounded, even on failure", async () => {
  const queue = createWorkQueue(1, 1);
  let finish;
  const first = queue.run("a", () => new Promise(resolve => { finish = resolve; }));
  assert.equal(queue.run("a", () => 2), first);
  const second = queue.run("b", () => { throw new Error("failed"); });
  await assert.rejects(queue.run("c", () => 3), { status: 503 });
  assert.deepEqual(queue.status(), { active: 1, queued: 1, limit: 1 });
  finish(1);
  assert.equal(await first, 1);
  await assert.rejects(second, /failed/);
  assert.equal(await queue.run("d", () => 4), 4);
});

test("pruning only removes generated cache files", async t => {
  const dir = await temp(t);
  for (const name of ["a".repeat(40), "b".repeat(40), "family"]) await writeFile(join(dir, name + ".jpg"), "123");
  assert.deepEqual(await pruneThumbnails(dir, 5), { bytes: 3, count: 1 });
  assert.equal(await readFile(join(dir, "family.jpg"), "utf8"), "123");
});

test("unreadable subtrees survive, deleted files and siblings do not", () => {
  assert.deepEqual(mergeScan([{ id: 1, path: "folder/a.jpg" }, { id: 2, path: "folder2/b.jpg" }], [], ["folder"]),
    [{ id: 1, path: "folder/a.jpg", live: false }]);
});

test("movie dates skip a 5 GB media atom and read a version 1 header", async () => {
  const offset = 5_000_000_000;
  const seconds = 2082844800 + Date.UTC(2020, 0, 1) / 1000;
  const file = Buffer.alloc(44);
  file.writeUInt32BE(1);
  file.write("mdat", 4);
  file.writeBigUInt64BE(BigInt(offset), 8);
  file.writeUInt32BE(28, 16);
  file.write("moov", 20);
  file.writeUInt32BE(20, 24);
  file.write("mvhd", 28);
  file[32] = 1;
  file.writeBigUInt64BE(BigInt(seconds), 36);
  const reads = [];
  const result = await readMediaMetadata("clip.mov", offset + 28, 0, (start, length) => {
    reads.push(start);
    const index = start ? start - offset + 16 : 0;
    return file.subarray(index, index + length);
  });
  assert.deepEqual(reads, [0, offset, offset + 8]);
  assert.equal(result.date.toISOString(), "2020-01-01T00:00:00.000Z");
});

test("malformed metadata falls back to a valid local filename date or mtime", async () => {
  const fallback = () => Buffer.from("ffd8ffe10000", "hex");
  const valid = await readMediaMetadata("IMG_20240229_151200.jpg", 6, 0, fallback);
  assert.equal(valid.date.getTime(), new Date(2024, 1, 29, 15, 12).getTime());
  assert.equal((await readMediaMetadata("IMG_20230229.jpg", 6, 1, fallback)).date.getTime(), 1);
});

test("range validation and QR capacity", () => {
  assert.deepEqual(parseByteRange("bytes=1-999", 5), { start: 1, end: 4 });
  assert.deepEqual(parseByteRange("bytes=-10", 5), { start: 0, end: 4 });
  for (const value of ["bytes=-0", "bytes=1-0", "bytes=5-", "bytes=1-2,3-4"]) assert.equal(parseByteRange(value, 5), false);
  assert.match(generateQrSvg("x".repeat(106)), /^<svg/);
  assert.throws(() => generateQrSvg("x".repeat(107)), RangeError);
});
