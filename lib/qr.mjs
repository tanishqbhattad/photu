export function generateQrSvg(value) {
  const modules = generateQrModules(value);
  const quiet = 4;
  const size = modules.length + quiet * 2;
  const rects = [];
  for (let row = 0; row < modules.length; row += 1) {
    for (let col = 0; col < modules.length; col += 1) {
      if (modules[row][col]) {
        rects.push(`<rect x="${col + quiet}" y="${row + quiet}" width="1" height="1"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><g fill="#202124">${rects.join("")}</g></svg>`;
}

function generateQrModules(value) {
  const version = 5;
  const size = 37;
  const dataCodewords = 108;
  const eccCodewords = 26;
  const modules = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => Array(size).fill(false));
  const bytes = Array.from(Buffer.from(value, "utf8"));
  if (bytes.length > 106) throw new RangeError("Share URL too long for QR code");
  drawQrFunctionPatterns(modules, reserved, version);
  const data = makeQrData(bytes, dataCodewords);
  const ecc = reedSolomonRemainder(data, eccCodewords);
  drawQrFormatBits(modules, reserved, 1, 0);
  drawQrCodewords(modules, reserved, data.concat(ecc));
  return modules;
}

function drawQrFunctionPatterns(modules, reserved, version) {
  const size = modules.length;
  drawFinder(modules, reserved, 0, 0);
  drawFinder(modules, reserved, size - 7, 0);
  drawFinder(modules, reserved, 0, size - 7);
  for (let index = 8; index < size - 8; index += 1) {
    setQrModule(modules, reserved, index, 6, index % 2 === 0, true);
    setQrModule(modules, reserved, 6, index, index % 2 === 0, true);
  }
  drawAlignment(modules, reserved, 30, 30);
  setQrModule(modules, reserved, 8, 4 * version + 9, true, true);
}

function drawFinder(modules, reserved, x, y) {
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const row = y + dy;
      const col = x + dx;
      if (row < 0 || row >= modules.length || col < 0 || col >= modules.length) {
        continue;
      }
      const distance = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      setQrModule(modules, reserved, col, row, distance === 3 || distance <= 1, true);
    }
  }
}

function drawAlignment(modules, reserved, centerX, centerY) {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      setQrModule(modules, reserved, centerX + dx, centerY + dy, distance === 2 || distance === 0, true);
    }
  }
}

function setQrModule(modules, reserved, col, row, value, isFunction = false) {
  if (row < 0 || row >= modules.length || col < 0 || col >= modules.length) {
    return;
  }
  modules[row][col] = Boolean(value);
  if (isFunction) {
    reserved[row][col] = true;
  }
}

function makeQrData(bytes, dataCodewords) {
  const bits = [0, 1, 0, 0];
  appendQrBits(bits, bytes.length, 8);
  for (const byte of bytes) {
    appendQrBits(bits, byte, 8);
  }
  const capacity = dataCodewords * 8;
  appendQrBits(bits, 0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) {
    bits.push(0);
  }
  const data = [];
  for (let index = 0; index < bits.length; index += 8) {
    data.push(bits.slice(index, index + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  }
  for (let pad = 0; data.length < dataCodewords; pad += 1) {
    data.push(pad % 2 === 0 ? 0xec : 0x11);
  }
  return data;
}

function appendQrBits(bits, value, length) {
  for (let index = length - 1; index >= 0; index -= 1) {
    bits.push((value >>> index) & 1);
  }
}

function drawQrCodewords(modules, reserved, codewords) {
  const size = modules.length;
  const bits = [];
  for (const codeword of codewords) {
    appendQrBits(bits, codeword, 8);
  }
  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) {
      right -= 1;
    }
    for (let vertical = 0; vertical < size; vertical += 1) {
      const row = upward ? size - 1 - vertical : vertical;
      for (let offset = 0; offset < 2; offset += 1) {
        const col = right - offset;
        if (reserved[row][col]) {
          continue;
        }
        const bit = bitIndex < bits.length ? bits[bitIndex] : 0;
        const masked = Boolean(bit) !== ((row + col) % 2 === 0);
        modules[row][col] = masked;
        bitIndex += 1;
      }
    }
    upward = !upward;
  }
}

function drawQrFormatBits(modules, reserved, eclBits, mask) {
  const size = modules.length;
  const bits = getQrFormatBits(eclBits, mask);
  for (let index = 0; index <= 5; index += 1) {
    setQrModule(modules, reserved, 8, index, getQrBit(bits, index), true);
  }
  setQrModule(modules, reserved, 8, 7, getQrBit(bits, 6), true);
  setQrModule(modules, reserved, 8, 8, getQrBit(bits, 7), true);
  setQrModule(modules, reserved, 7, 8, getQrBit(bits, 8), true);
  for (let index = 9; index < 15; index += 1) {
    setQrModule(modules, reserved, 14 - index, 8, getQrBit(bits, index), true);
  }
  for (let index = 0; index < 8; index += 1) {
    setQrModule(modules, reserved, size - 1 - index, 8, getQrBit(bits, index), true);
  }
  for (let index = 8; index < 15; index += 1) {
    setQrModule(modules, reserved, 8, size - 15 + index, getQrBit(bits, index), true);
  }
}

function getQrBit(value, index) {
  return ((value >>> index) & 1) !== 0;
}

function getQrFormatBits(eclBits, mask) {
  const data = (eclBits << 3) | mask;
  let remainder = data;
  for (let index = 0; index < 10; index += 1) {
    remainder = (remainder << 1) ^ (((remainder >>> 9) & 1) ? 0x537 : 0);
  }
  return ((data << 10) | remainder) ^ 0x5412;
}

function reedSolomonRemainder(data, degree) {
  const generator = reedSolomonGenerator(degree);
  const result = Array(degree).fill(0);
  for (const value of data) {
    const factor = value ^ result.shift();
    result.push(0);
    for (let index = 0; index < degree; index += 1) {
      result[index] ^= gfMultiply(generator[index], factor);
    }
  }
  return result;
}

function reedSolomonGenerator(degree) {
  let coefficients = [1];
  for (let index = 0; index < degree; index += 1) {
    const next = Array(coefficients.length + 1).fill(0);
    for (let coefficient = 0; coefficient < coefficients.length; coefficient += 1) {
      next[coefficient] ^= gfMultiply(coefficients[coefficient], 1);
      next[coefficient + 1] ^= gfMultiply(coefficients[coefficient], gfPow(2, index));
    }
    coefficients = next;
  }
  return coefficients.slice(1);
}

function gfPow(value, power) {
  let output = 1;
  for (let index = 0; index < power; index += 1) {
    output = gfMultiply(output, value);
  }
  return output;
}

function gfMultiply(left, right) {
  let output = 0;
  for (let index = 0; index < 8; index += 1) {
    if (right & 1) {
      output ^= left;
    }
    const carry = left & 0x80;
    left = (left << 1) & 0xff;
    if (carry) {
      left ^= 0x1d;
    }
    right >>>= 1;
  }
  return output;
}
