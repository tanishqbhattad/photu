import { readFile, open, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";

export function createLibraryStore(path) {
  let pending = Promise.resolve();
  return {
    async load(fallback) {
      try {
        const value = JSON.parse(await readFile(path, "utf8"));
        if (!value || !Array.isArray(value.sources) || !Array.isArray(value.items)) throw new Error("Invalid library structure");
        return { ...fallback, ...value, albums: Array.isArray(value.albums) ? value.albums : [] };
      } catch (error) {
        if (error.code === "ENOENT") return fallback;
        throw new Error(`Could not read library at ${path}. The existing file was preserved. ${error.message}`);
      }
    },
    save(value) {
      // Capture a snapshot now; serialize writes so an older save cannot win a race.
      const snapshot = JSON.stringify(value);
      const write = async () => {
        const temporary = `${path}.${randomUUID()}.tmp`;
        try {
          const file = await open(temporary, "wx");
          try {
            await file.writeFile(snapshot, "utf8");
            await file.sync();
          } finally { await file.close(); }
          await rename(temporary, path);
        } finally { await unlink(temporary).catch(() => {}); }
      };
      const result = pending.then(write, write);
      pending = result.catch(() => {});
      return result;
    },
    flush() { return pending; }
  };
}
