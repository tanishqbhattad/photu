import { relative, isAbsolute } from "node:path";

export function isWithin(directory, path) {
  const value = relative(directory, path);
  return !value || (!isAbsolute(value) && value !== ".." && !value.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`));
}

export function mergeScan(previous, scanned, unreadablePaths) {
  const result = new Map(scanned.map(item => [item.id, item]));
  for (const item of previous) {
    if (!result.has(item.id) && unreadablePaths.some(path => isWithin(path, item.path))) {
      result.set(item.id, { ...item, live: false });
    }
  }
  return Array.from(result.values());
}
