import fs from 'node:fs/promises';
import sharp from 'sharp';

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

function mixHex(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex([
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]);
}

/**
 * Derives 7 discrete accent shades (index 0 = empty square .. index 6 = peak contrast)
 * from the configured 5-stop square palette.
 */
export function buildSevenShades(squares, isDark) {
  const [s0, s1, s2, s3, s4] = squares;
  if (isDark) {
    return [
      s0,
      mixHex(s0, s1, 0.55),
      s1,
      s2,
      s3,
      s4,
      mixHex(s4, '#FFFFFF', 0.25),
    ];
  }
  return [
    s0,
    s1,
    mixHex(s1, s2, 0.55),
    s2,
    s3,
    s4,
    mixHex(s4, '#000000', 0.28),
  ];
}

function colorDistance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function rgbLuma(c) {
  return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
}

/**
 * High-resolution (160x160) gradient-aware multi-seed edge flood-fill
 * to strip outer background/edges while preserving the centered face and head.
 */
function buildEdgeFloodMaskHiRes(rgbaBuf, size, isolateHead = true) {
  const px = (x, y) => {
    const i = (y * size + x) * 4;
    return [rgbaBuf[i], rgbaBuf[i + 1], rgbaBuf[i + 2], rgbaBuf[i + 3]];
  };

  const bg = new Uint8Array(size * size);
  const grad = new Float32Array(size * size);

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const dx = colorDistance(px(x + 1, y), px(x - 1, y));
      const dy = colorDistance(px(x, y + 1), px(x, y - 1));
      grad[y * size + x] = Math.hypot(dx, dy);
    }
  }

  // Mark explicitly transparent pixels as background immediately
  let hasTransparency = false;
  for (let i = 0; i < size * size; i++) {
    if (rgbaBuf[i * 4 + 3] < 128) {
      bg[i] = 1;
      hasTransparency = true;
    }
  }
  if (hasTransparency) {
    return bg;
  }

  const queue = [];
  const seedEdge = (x, y) => {
    const pos = y * size + x;
    if (bg[pos]) return;
    bg[pos] = 1;
    queue.push([x, y, px(x, y)]);
  };

  for (let i = 0; i < size; i++) {
    seedEdge(i, 0);
    seedEdge(i, size - 1);
    seedEdge(0, i);
    seedEdge(size - 1, i);
  }

  let head = 0;
  while (head < queue.length) {
    const [cx, cy, seedRgb] = queue[head++];
    const curRgb = px(cx, cy);

    for (const [nx, ny] of [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ]) {
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const nPos = ny * size + nx;
      if (bg[nPos]) continue;

      const u = nx / size;
      const v = ny / size;
      const coreDist = Math.hypot((u - 0.5) / 0.26, (v - 0.52) / 0.26);
      if (coreDist < 1.0) continue;

      const nc = px(nx, ny);
      const nLuma = rgbLuma(nc);
      const nGrad = grad[nPos];

      if (!isolateHead) {
        // Plain uniform background mode
        const isNearWhite =
          nLuma > 236 && Math.max(nc[0], nc[1], nc[2]) - Math.min(nc[0], nc[1], nc[2]) < 24;
        if (
          nGrad < 36 &&
          (isNearWhite || (colorDistance(nc, seedRgb) < 38 && colorDistance(nc, curRgb) < 20))
        ) {
          bg[nPos] = 1;
          queue.push([nx, ny, seedRgb]);
        }
        continue;
      }

      const inOuterFrame = v < 0.22 || u < 0.22 || u > 0.78 || v > 0.84;
      if (nGrad > (inOuterFrame && nLuma < 140 ? 68 : 34)) continue;

      const dSeed = colorDistance(nc, seedRgb);
      const dStep = colorDistance(nc, curRgb);
      const isWarmWall = nc[0] - nc[2] > 10 && nLuma < 228;
      const isDarkOuter = nLuma < (inOuterFrame ? 148 : 112);

      if (
        (dSeed < 42 && dStep < 20) ||
        ((isWarmWall || isDarkOuter) && dStep < 26 && dSeed < 75)
      ) {
        bg[nPos] = 1;
        queue.push([nx, ny, seedRgb]);
      }
    }
  }

  return bg;
}

function keepLargestComponent(grid, size) {
  const seen = Array.from({ length: size }, () => Array(size).fill(false));
  let best = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!grid[y][x] || seen[y][x]) continue;
      const comp = [];
      const queue = [[x, y]];
      seen[y][x] = true;
      let head = 0;

      while (head < queue.length) {
        const [cx, cy] = queue[head++];
        comp.push([cx, cy]);
        for (const [nx, ny] of [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1],
        ]) {
          if (nx >= 0 && nx < size && ny >= 0 && ny < size && grid[ny][nx] && !seen[ny][nx]) {
            seen[ny][nx] = true;
            queue.push([nx, ny]);
          }
        }
      }

      if (comp.length > best.length) best = comp;
    }
  }

  const out = Array.from({ length: size }, () => Array(size).fill(false));
  for (const [x, y] of best) out[y][x] = true;
  return out;
}

/**
 * Converts the configured avatar image into a 40x40 grid of shade indices (0..6)
 * for both light and dark modes, flipping face luminance between modes while keeping
 * outer background as empty squares (index 0).
 */
export async function buildAvatarGrid(avatarPath, cropConfig = {}) {
  const GRID = 40;
  const HIRES = 160;
  const SCALE = HIRES / GRID;

  try {
    await fs.access(avatarPath);
  } catch {
    return buildFallbackFaceGrid(GRID);
  }

  const image = sharp(avatarPath).rotate();
  const meta = await image.metadata();
  const imgW = meta.width || 400;
  const imgH = meta.height || 400;

  let pipeline = image.clone();
  if (cropConfig && typeof cropConfig.size === 'number') {
    const cropSize = Math.max(32, Math.round(Math.min(imgW, imgH) * cropConfig.size));
    const left = Math.max(0, Math.min(imgW - cropSize, Math.round(imgW * (cropConfig.left ?? 0.2))));
    const top = Math.max(0, Math.min(imgH - cropSize, Math.round(imgH * (cropConfig.top ?? 0.1))));
    pipeline = pipeline.extract({ left, top, width: cropSize, height: cropSize });
  }

  const rgbaHiRes = await pipeline
    .clone()
    .resize(HIRES, HIRES, { fit: 'cover', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const contrast = cropConfig?.contrast ?? 1.15;
  const brightness = cropConfig?.brightness ?? 1.0;

  const grayBuffer = await pipeline
    .clone()
    .resize(GRID, GRID, { fit: 'cover', kernel: sharp.kernel.lanczos3 })
    .greyscale()
    .normalize()
    .linear(contrast, -(128 * (contrast - 1)) + (brightness - 1) * 128)
    .raw()
    .toBuffer();

  const isolateHead = cropConfig?.isolateHead !== false;
  const chinCutoff = cropConfig?.chinCutoff ?? 0.87;
  const bgHiRes = buildEdgeFloodMaskHiRes(rgbaHiRes, HIRES, isolateHead);

  let fgGrid = Array.from({ length: GRID }, () => Array(GRID).fill(false));
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      let bgCount = 0;
      for (let sy = 0; sy < SCALE; sy++) {
        for (let sx = 0; sx < SCALE; sx++) {
          bgCount += bgHiRes[(y * SCALE + sy) * HIRES + (x * SCALE + sx)];
        }
      }
      if (!isolateHead) {
        fgGrid[y][x] = bgCount < (SCALE * SCALE) / 2;
      } else {
        const u = (x + 0.5) / GRID;
        const v = (y + 0.5) / GRID;
        const isCorner = Math.hypot((u - 0.5) / 0.52, (v - 0.5) / 0.48) > 1.02;
        fgGrid[y][x] = bgCount < (SCALE * SCALE) / 2 && !isCorner && v <= chinCutoff;
      }
    }
  }

  if (isolateHead) {
    fgGrid = keepLargestComponent(fgGrid, GRID);
  }

  // Compute percentile bounds strictly over foreground face/head pixels
  const fgValues = [];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (fgGrid[y][x]) fgValues.push(grayBuffer[y * GRID + x]);
    }
  }
  fgValues.sort((a, b) => a - b);
  const lowP = fgValues[Math.floor(fgValues.length * 0.04)] ?? 0;
  const highP = fgValues[Math.floor(fgValues.length * 0.96)] ?? 255;
  const span = Math.max(24, highP - lowP);

  const lightLevels = [];
  const darkLevels = [];

  for (let y = 0; y < GRID; y++) {
    const lRow = [];
    const dRow = [];
    for (let x = 0; x < GRID; x++) {
      if (!fgGrid[y][x]) {
        lRow.push(0);
        dRow.push(0);
        continue;
      }

      const norm = Math.max(0, Math.min(1, (grayBuffer[y * GRID + x] - lowP) / span));
      // Light mode: darker features (eyes, outlines) -> darkest red (6), bright skin -> 1
      const lightLevel = Math.max(1, Math.min(6, Math.round((1 - norm) * 5) + 1));
      // Dark mode: flipped so bright skin/hair -> brightest red (6), dark eyes -> 1
      const darkLevel = Math.max(1, Math.min(6, Math.round(norm * 5) + 1));

      lRow.push(lightLevel);
      dRow.push(darkLevel);
    }
    lightLevels.push(lRow);
    darkLevels.push(dRow);
  }

  return { size: GRID, lightLevels, darkLevels };
}

function buildFallbackFaceGrid(size) {
  const lightLevels = [];
  const darkLevels = [];
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    const lRow = [];
    const dRow = [];
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / 14;
      const dy = (y - cy) / 16;
      const dist = dx * dx + dy * dy;
      if (dist > 1) {
        lRow.push(0);
        dRow.push(0);
      } else {
        const isEye =
          (Math.abs(x - 14) <= 1.5 || Math.abs(x - 25) <= 1.5) && Math.abs(y - 17) <= 1.2;
        const isSmile = Math.abs(y - 26) <= 1 && Math.abs(x - cx) <= 4;
        if (isEye || isSmile) {
          lRow.push(6);
          dRow.push(1);
        } else {
          lRow.push(2);
          dRow.push(5);
        }
      }
    }
    lightLevels.push(lRow);
    darkLevels.push(dRow);
  }
  return { size, lightLevels, darkLevels };
}
