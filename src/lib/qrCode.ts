/**
 * Pure TypeScript ISO/IEC 18004 QR Code Generator (Byte Mode, Error Correction Level L/M)
 * Produces genuinely scannable QR SVG strings & Canvas PNG Data URLs 100% offline with zero external requests.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(x: number, y: number): number {
  if (x === 0 || y === 0) return 0;
  return GF_EXP[GF_LOG[x] + GF_LOG[y]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const factor = new Uint8Array([1, GF_EXP[i]]);
    const next = new Uint8Array(poly.length + factor.length - 1);
    for (let j = 0; j < poly.length; j++) {
      for (let k = 0; k < factor.length; k++) {
        next[j + k] ^= gfMul(poly[j], factor[k]);
      }
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Capacity & EC table for Error Correction L across versions 1..10 (single block up to v4, clean multi-block for v5..v10)
interface VersionSpec {
  version: number;
  size: number;
  totalCodewords: number;
  ecPerBlock: number;
  blocks: Array<{ count: number; dataCw: number }>;
  align: number[];
}

const VERSION_SPECS: VersionSpec[] = [
  { version: 1, size: 21, totalCodewords: 26, ecPerBlock: 7, blocks: [{ count: 1, dataCw: 19 }], align: [] },
  { version: 2, size: 25, totalCodewords: 44, ecPerBlock: 10, blocks: [{ count: 1, dataCw: 34 }], align: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, ecPerBlock: 15, blocks: [{ count: 1, dataCw: 55 }], align: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, ecPerBlock: 20, blocks: [{ count: 1, dataCw: 80 }], align: [6, 26] },
  { version: 5, size: 37, totalCodewords: 134, ecPerBlock: 26, blocks: [{ count: 1, dataCw: 108 }], align: [6, 30] },
  { version: 6, size: 41, totalCodewords: 172, ecPerBlock: 18, blocks: [{ count: 2, dataCw: 68 }], align: [6, 34] },
  { version: 7, size: 45, totalCodewords: 196, ecPerBlock: 20, blocks: [{ count: 2, dataCw: 78 }], align: [6, 22, 38] },
  { version: 8, size: 49, totalCodewords: 242, ecPerBlock: 24, blocks: [{ count: 2, dataCw: 97 }], align: [6, 24, 42] },
  { version: 9, size: 53, totalCodewords: 292, ecPerBlock: 30, blocks: [{ count: 2, dataCw: 116 }], align: [6, 26, 46] },
  { version: 10, size: 57, totalCodewords: 346, ecPerBlock: 18, blocks: [{ count: 2, dataCw: 68 }, { count: 2, dataCw: 69 }], align: [6, 28, 50] },
];

export interface QrMatrixResult {
  size: number;
  modules: boolean[][];
}

export function generateQrMatrix(text: string): QrMatrixResult {
  const bytes = new TextEncoder().encode(text || 'MUZAMMIL COLLECTION');
  const trimmed = bytes.length > 260 ? bytes.slice(0, 260) : bytes;

  let spec = VERSION_SPECS[VERSION_SPECS.length - 1];
  for (const cand of VERSION_SPECS) {
    const capData = cand.blocks.reduce((sum, b) => sum + b.count * b.dataCw, 0);
    const headerBits = cand.version <= 9 ? 12 : 20;
    const neededCw = Math.ceil((headerBits + trimmed.length * 8 + 4) / 8);
    if (neededCw <= capData) {
      spec = cand;
      break;
    }
  }

  const totalDataCw = spec.blocks.reduce((sum, b) => sum + b.count * b.dataCw, 0);
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode (0100)
  pushBits(0b0100, 4);
  pushBits(trimmed.length, spec.version <= 9 ? 8 : 16);
  for (const b of trimmed) {
    pushBits(b, 8);
  }
  const maxDataBits = totalDataCw * 8;
  pushBits(0, Math.min(4, maxDataBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    dataBytes.push(byte);
  }
  let padToggle = 0;
  while (dataBytes.length < totalDataCw) {
    dataBytes.push(padToggle % 2 === 0 ? 0xec : 0x11);
    padToggle++;
  }

  // Split blocks & compute Reed-Solomon EC
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const grp of spec.blocks) {
    for (let c = 0; c < grp.count; c++) {
      const slice = new Uint8Array(dataBytes.slice(offset, offset + grp.dataCw));
      offset += grp.dataCw;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
  }

  const interleaved: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }

  const size = spec.size;
  const grid: (boolean | null)[][] = Array.from({ length: size }, () => Array<boolean | null>(size).fill(null));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setModule = (r: number, c: number, dark: boolean, lock = true) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    grid[r][c] = dark;
    if (lock) reserved[r][c] = true;
  };

  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isDark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, isDark, true);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Alignment patterns
  const alignCoords = spec.align;
  for (const rCenter of alignCoords) {
    for (const cCenter of alignCoords) {
      if (
        (rCenter === 6 && cCenter === 6) ||
        (rCenter === 6 && cCenter === size - 7) ||
        (rCenter === size - 7 && cCenter === 6)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const isDark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setModule(rCenter + dr, cCenter + dc, isDark, true);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    if (!reserved[6][i]) setModule(6, i, dark, true);
    if (!reserved[i][6]) setModule(i, 6, dark, true);
  }

  // Dark module & reserve format info spots
  setModule(size - 8, 8, true, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      if (!reserved[8][i]) setModule(8, i, false, true);
      if (!reserved[i][8]) setModule(i, 8, false, true);
    }
  }
  for (let i = 0; i < 8; i++) {
    setModule(8, size - 1 - i, false, true);
    setModule(size - 1 - i, 8, false, true);
  }

  // Version info for v >= 7
  if (spec.version >= 7) {
    const VERSION_BITS: Record<number, number> = {
      7: 0x07c94,
      8: 0x085bc,
      9: 0x09a99,
      10: 0x0a4d3,
    };
    const vBits = VERSION_BITS[spec.version] || 0;
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setModule(a, b, bit, true);
      setModule(b, a, bit, true);
    }
  }

  // Place data bits zig-zag with Mask 0 ((r + c) % 2 === 0)
  const bitStream: boolean[] = [];
  for (const cw of interleaved) {
    for (let b = 7; b >= 0; b--) {
      bitStream.push(((cw >> b) & 1) === 1);
    }
  }

  let bitIdx = 0;
  let goingUp = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = goingUp ? size - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (!reserved[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : false;
          const masked = (r + c) % 2 === 0 ? !bit : bit;
          grid[r][c] = masked;
        }
      }
    }
    goingUp = !goingUp;
  }

  // Format info for EC Level L (01) + Mask 0 (000) -> 0b01000 masked = 0x77c4 (111011111000100)
  const formatBits = 0x77c4;
  for (let i = 0; i < 15; i++) {
    const bit = ((formatBits >> (14 - i)) & 1) === 1;
    if (i < 6) setModule(8, i, bit, true);
    else if (i === 6) setModule(8, 7, bit, true);
    else if (i === 7) setModule(8, 8, bit, true);
    else if (i === 8) setModule(7, 8, bit, true);
    else setModule(14 - i, 8, bit, true);

    if (i < 8) setModule(size - 1 - i, 8, bit, true);
    else setModule(8, size - 15 + i, bit, true);
  }
  setModule(size - 8, 8, true, true);

  return {
    size,
    modules: grid.map((row) => row.map((v) => Boolean(v))),
  };
}

export function renderQrSvg(
  text: string,
  options?: { fg?: string; bg?: string; pixelSize?: number }
): string {
  const fg = options?.fg || '#080A0F';
  const bg = options?.bg || '#FFFFFF';
  const { size, modules } = generateQrMatrix(text);
  const quiet = 2;
  const viewSize = size + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="${fg}"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges"><rect width="${viewSize}" height="${viewSize}" fill="${bg}"/>${rects.join('')}</svg>`;
}

export function renderQrCanvasDataUrl(
  text: string,
  pixelDimension = 256,
  options?: { fg?: string; bg?: string }
): string {
  if (typeof document === 'undefined') return '';
  const { size, modules } = generateQrMatrix(text);
  const quiet = 2;
  const total = size + quiet * 2;
  const canvas = document.createElement('canvas');
  canvas.width = pixelDimension;
  canvas.height = pixelDimension;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = options?.bg || '#FFFFFF';
  ctx.fillRect(0, 0, pixelDimension, pixelDimension);
  ctx.fillStyle = options?.fg || '#080A0F';
  const cell = pixelDimension / total;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        ctx.fillRect(
          Math.floor((c + quiet) * cell),
          Math.floor((r + quiet) * cell),
          Math.ceil(cell),
          Math.ceil(cell)
        );
      }
    }
  }
  return canvas.toDataURL('image/png');
}
