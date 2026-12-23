const MP4_EPOCH_OFFSET_SECONDS = 2082844800;

export async function readMediaMetadata(name, size, modified, readAt) {
  let exif = {};
  try {
    if (/\.jpe?g$/i.test(name)) {
      exif = parseJpegExif(await readAt(0, Math.min(size, 256 * 1024)));
      if (exif.date) return { ...exif, source: "EXIF" };
    } else if (/\.(mp4|mov|m4v)$/i.test(name)) {
      const date = await readMovieDate(size, readAt);
      if (date) return { date, source: "Video metadata" };
    }
  } catch {
    // Truncated or unsupported metadata should not prevent indexing the file.
  }
  const date = parseDateFromName(name);
  return { ...exif, date: date || new Date(modified), source: date ? "File name" : "Modified" };
}

// Skip media payloads by atom size, including 64-bit mdat boxes in large movies.
async function readMovieDate(size, readAt) {
  let offset = 0;
  let end = size;
  let inMovie = false;
  for (let count = 0; count < 256 && offset + 8 <= end; count++) {
    const bytes = await readAt(offset, Math.min(36, end - offset));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const shortSize = view.getUint32(0);
    const header = shortSize === 1 ? 16 : 8;
    const length = shortSize === 1 ? Number(view.getBigUint64(8)) : shortSize || end - offset;
    if (!Number.isSafeInteger(length) || length < header || length > end - offset) return null;
    const type = readAscii(view, 4, 4);
    if (!inMovie && type === "moov") {
      inMovie = true;
      end = offset + length;
      offset += header;
    } else if (inMovie && type === "mvhd") {
      return parseMovieHeaderDate(view, header, Math.min(length, view.byteLength));
    } else {
      offset += length;
    }
  }
  return null;
}

function parseJpegExif(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
    return {};
  }
  let offset = 2;
  while (offset + 4 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      break;
    }
    const marker = view.getUint8(offset + 1);
    offset += 2;
    if (marker === 0xda || marker === 0xd9 || offset + 2 > view.byteLength) {
      break;
    }
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2) break;
    const segmentStart = offset + 2;
    const segmentEnd = segmentStart + segmentLength - 2;
    if (marker === 0xe1 && segmentEnd <= view.byteLength && readAscii(view, segmentStart, 6) === "Exif\u0000\u0000") {
      return parseExifMetadata(view, segmentStart + 6, segmentEnd);
    }
    offset = segmentEnd;
  }
  return {};
}

function parseMovieHeaderDate(view, start, end) {
  if (start + 8 > end) {
    return null;
  }
  const version = view.getUint8(start);
  let seconds;
  if (version === 1 && start + 12 <= end) {
    seconds = Number(view.getBigUint64(start + 4));
  } else if (version === 0 && start + 8 <= end) {
    seconds = view.getUint32(start + 4, false);
  } else {
    return null;
  }
  if (!seconds) {
    return null;
  }
  const date = new Date((seconds - MP4_EPOCH_OFFSET_SECONDS) * 1000);
  const year = date.getFullYear();
  return year >= 1990 && year <= new Date().getFullYear() + 2 ? date : null;
}

function parseExifMetadata(view, tiffStart, tiffEnd) {
  if (tiffStart + 8 > tiffEnd) {
    return {};
  }
  const byteOrder = view.getUint16(tiffStart, false);
  const littleEndian = byteOrder === 0x4949;
  if (!littleEndian && byteOrder !== 0x4d4d) {
    return {};
  }
  if (view.getUint16(tiffStart + 2, littleEndian) !== 42) {
    return {};
  }
  const ifd0 = readIfdEntries(view, tiffStart, tiffStart + view.getUint32(tiffStart + 4, littleEndian), tiffEnd, littleEndian);
  const exifPointer = getIfdLong(view, tiffStart, tiffEnd, ifd0.get(0x8769), littleEndian);
  const gpsPointer = getIfdLong(view, tiffStart, tiffEnd, ifd0.get(0x8825), littleEndian);
  const exifIfd = exifPointer ? readIfdEntries(view, tiffStart, tiffStart + exifPointer, tiffEnd, littleEndian) : new Map();
  const gpsIfd = gpsPointer ? readIfdEntries(view, tiffStart, tiffStart + gpsPointer, tiffEnd, littleEndian) : new Map();
  const date = parseExifDateString(
    getIfdAscii(view, tiffStart, tiffEnd, exifIfd.get(0x9003)) ||
    getIfdAscii(view, tiffStart, tiffEnd, exifIfd.get(0x9004)) ||
    getIfdAscii(view, tiffStart, tiffEnd, ifd0.get(0x0132))
  );
  const make = getIfdAscii(view, tiffStart, tiffEnd, ifd0.get(0x010f));
  const model = getIfdAscii(view, tiffStart, tiffEnd, ifd0.get(0x0110));
  const camera = [make, model].filter(Boolean).filter((value, index, all) => all.indexOf(value) === index).join(" ");
  return { date, camera, gps: parseGpsIfd(view, tiffStart, tiffEnd, gpsIfd, littleEndian) };
}

function readIfdEntries(view, tiffStart, ifdStart, tiffEnd, littleEndian) {
  const entries = new Map();
  if (ifdStart < tiffStart || ifdStart + 2 > tiffEnd) {
    return entries;
  }
  const count = view.getUint16(ifdStart, littleEndian);
  for (let index = 0; index < count; index += 1) {
    const entryOffset = ifdStart + 2 + index * 12;
    if (entryOffset + 12 > tiffEnd) {
      break;
    }
    entries.set(view.getUint16(entryOffset, littleEndian), {
      type: view.getUint16(entryOffset + 2, littleEndian),
      count: view.getUint32(entryOffset + 4, littleEndian),
      valueOffset: view.getUint32(entryOffset + 8, littleEndian),
      entryOffset
    });
  }
  return entries;
}

function getIfdValueStart(tiffStart, entry) {
  const sizes = new Map([[1, 1], [2, 1], [3, 2], [4, 4], [5, 8], [7, 1], [9, 4], [10, 8]]);
  return (sizes.get(entry.type) || 1) * entry.count <= 4 ? entry.entryOffset + 8 : tiffStart + entry.valueOffset;
}

function getIfdAscii(view, tiffStart, tiffEnd, entry) {
  if (!entry || entry.type !== 2) {
    return "";
  }
  const start = getIfdValueStart(tiffStart, entry);
  if (start < tiffStart || start + entry.count > tiffEnd) {
    return "";
  }
  return readAscii(view, start, entry.count).replace(/\u0000+$/, "").trim();
}

function getIfdLong(view, tiffStart, tiffEnd, entry, littleEndian) {
  if (!entry) {
    return 0;
  }
  if (entry.type === 4 && entry.count === 1) {
    return entry.valueOffset;
  }
  const start = getIfdValueStart(tiffStart, entry);
  return start >= tiffStart && start + 4 <= tiffEnd ? view.getUint32(start, littleEndian) : 0;
}

function getIfdRationals(view, tiffStart, tiffEnd, entry, littleEndian) {
  if (!entry || entry.type !== 5) {
    return [];
  }
  const start = getIfdValueStart(tiffStart, entry);
  const values = [];
  for (let index = 0; index < entry.count; index += 1) {
    const offset = start + index * 8;
    if (offset + 8 > tiffEnd) {
      break;
    }
    const denominator = view.getUint32(offset + 4, littleEndian);
    values.push(denominator ? view.getUint32(offset, littleEndian) / denominator : 0);
  }
  return values;
}

function parseGpsIfd(view, tiffStart, tiffEnd, gpsIfd, littleEndian) {
  if (!gpsIfd || !gpsIfd.size) {
    return null;
  }
  const latRef = getIfdAscii(view, tiffStart, tiffEnd, gpsIfd.get(0x0001));
  const latParts = getIfdRationals(view, tiffStart, tiffEnd, gpsIfd.get(0x0002), littleEndian);
  const lonRef = getIfdAscii(view, tiffStart, tiffEnd, gpsIfd.get(0x0003));
  const lonParts = getIfdRationals(view, tiffStart, tiffEnd, gpsIfd.get(0x0004), littleEndian);
  if (latParts.length < 3 || lonParts.length < 3) {
    return null;
  }
  let lat = latParts[0] + latParts[1] / 60 + latParts[2] / 3600;
  let lon = lonParts[0] + lonParts[1] / 60 + lonParts[2] / 3600;
  if (latRef.toUpperCase() === "S") lat *= -1;
  if (lonRef.toUpperCase() === "W") lon *= -1;
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

function parseDateFromName(name) {
  const patterns = [
    /(?:IMG|VID|PXL|DSC|Screenshot|Photo|Video)[-_ ]?((?:19|20)\d{2})[-_:.]?([01]\d)[-_:.]?([0-3]\d)[T _-]?([0-2]\d)?[-_:.]?([0-5]\d)?[-_:.]?([0-5]\d)?/i,
    /((?:19|20)\d{2})[-_:.]([01]\d)[-_:.]([0-3]\d)[T _-]?([0-2]\d)?[-_:.]?([0-5]\d)?[-_:.]?([0-5]\d)?/
  ];
  for (const pattern of patterns) {
    const match = name.match(pattern);
    if (!match) continue;
    const date = safeLocalDate(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] || 12), Number(match[5] || 0), Number(match[6] || 0));
    if (date) return date;
  }
  return null;
}

function parseExifDateString(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  return safeLocalDate(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6]));
}

function safeLocalDate(year, month, day, hour, minute, second) {
  if (hour > 23 || minute > 59 || second > 59 || year < 1900 || year > new Date().getFullYear() + 2) return null;
  const date = new Date(year, month - 1, day, hour, minute, second);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function readAscii(view, start, length) {
  let output = "";
  const end = Math.min(view.byteLength, start + length);
  for (let offset = start; offset < end; offset += 1) {
    output += String.fromCharCode(view.getUint8(offset));
  }
  return output;
}
