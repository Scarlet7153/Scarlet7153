import crypto from 'node:crypto';
import { buildSubsetFontCss } from './font.mjs';
import { renderIconMarkup } from './icons.mjs';
import { buildNamePixelGrid } from './pixel-font.mjs';
import { buildSevenShades } from './avatar.mjs';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapText(text, maxCharsPerLine, maxLines = 2) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  let truncated = false;

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else if (lines.length < maxLines - 1) {
      if (current) lines.push(current);
      current = word;
    } else {
      truncated = true;
      break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (truncated && lines.length === maxLines) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] =
      last.length > maxCharsPerLine - 1 ? `${last.slice(0, maxCharsPerLine - 1)}…` : `${last}…`;
  }
  return lines;
}

function truncateText(str, maxLen) {
  const s = String(str ?? '');
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function shortHash(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 7);
}

function seededRand(seedVal) {
  let s = seedVal >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function formatNumber(n) {
  return new Intl.NumberFormat('en-US').format(Math.max(0, Math.round(Number(n) || 0)));
}

function formatDateShort(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatDateCompact(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function renderSampleBadge(palette, xRight, yTop, textCollector) {
  const label = 'Sample data';
  textCollector.regular += label;
  const w = 96;
  const h = 22;
  const x = xRight - w;
  return `
    <g transform="translate(${x}, ${yTop})">
      <rect width="${w}" height="${h}" rx="6" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <text x="${w / 2}" y="15" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="11" font-weight="400" fill="${palette.textSecondary}">${label}</text>
    </g>
  `;
}

function renderMiniPinIcon(x, y, squareColor) {
  // Tiny 5x5 square pixel map-pin
  const pattern = ['01110', '10101', '11111', '01110', '00100'];
  let out = '';
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (pattern[r][c] === '1') {
        out += `<rect x="${x + c * 3}" y="${y + r * 3}" width="2.4" height="2.4" rx="0.6" fill="${squareColor}"/>`;
      }
    }
  }
  return out;
}

function renderSvgShell({ width, height, palette, fontCss, extraCss, body, title }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
  <title>${escapeXml(title)}</title>
  <style><![CDATA[
    ${fontCss}
    svg { font-family: 'JetBrains Mono', monospace; }
    text { font-family: 'JetBrains Mono', monospace; }
    ${extraCss}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  ]]></style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1"/>
  ${body}
</svg>
`;
}

/**
 * Apportions percentages across up to 5 buckets summing cleanly to exactly 100 squares.
 */
function apportion100(languages) {
  if (!languages || languages.length === 0) {
    return [{ name: 'No data', count: 100, pct: 100 }];
  }
  const sorted = [...languages].sort((a, b) => (b.size || b.percentage || 0) - (a.size || a.percentage || 0));
  let buckets = sorted.slice(0, 4);
  const rest = sorted.slice(4);
  if (rest.length === 1) {
    buckets.push(rest[0]);
  } else if (rest.length > 1) {
    const restSize = rest.reduce((acc, l) => acc + (l.size || l.percentage || 0), 0);
    buckets.push({ name: 'Other', size: restSize });
  }

  const total = buckets.reduce((acc, b) => acc + (b.size || b.percentage || 0), 0);
  if (total <= 0) {
    return [{ name: 'No data', count: 100, pct: 100 }];
  }

  const raw = buckets.map((b) => {
    const exact = ((b.size || b.percentage || 0) / total) * 100;
    return {
      name: b.name,
      exact,
      floor: Math.floor(exact),
      rem: exact - Math.floor(exact),
    };
  });

  let remaining = 100 - raw.reduce((acc, r) => acc + r.floor, 0);
  const byRem = [...raw].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < remaining; i++) {
    byRem[i % byRem.length].floor += 1;
  }

  return raw
    .filter((r) => r.floor > 0)
    .map((r) => ({
      name: r.name,
      count: r.floor,
      pct: r.exact,
    }));
}

export function computeStreakStats(calendar) {
  const weeks = calendar?.weeks ?? [];
  const days = [];
  for (const w of weeks) {
    for (const d of w.contributionDays ?? []) {
      days.push(d);
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  let longest = 0;
  let longestStart = null;
  let longestEnd = null;
  let runLen = 0;
  let runStart = null;

  for (const d of days) {
    if ((d.contributionCount || 0) > 0) {
      if (runLen === 0) runStart = d.date;
      runLen += 1;
      if (runLen >= longest) {
        longest = runLen;
        longestStart = runStart;
        longestEnd = d.date;
      }
    } else {
      runLen = 0;
      runStart = null;
    }
  }

  const longestDates = [];
  if (longestStart && longestEnd) {
    for (const d of days) {
      if (d.date >= longestStart && d.date <= longestEnd) {
        longestDates.push(d.date);
      }
    }
  }

  // Current streak: allow today to still be 0 if yesterday was active
  let current = 0;
  let currentStart = null;
  let currentEnd = null;
  let idx = days.length - 1;
  if (idx >= 0 && (days[idx].contributionCount || 0) === 0) {
    idx -= 1;
  }
  while (idx >= 0 && (days[idx].contributionCount || 0) > 0) {
    if (current === 0) currentEnd = days[idx].date;
    currentStart = days[idx].date;
    current += 1;
    idx -= 1;
  }

  return {
    totalContributions: calendar?.totalContributions ?? days.reduce((s, d) => s + (d.contributionCount || 0), 0),
    firstDate: days[0]?.date ?? null,
    lastDate: days[days.length - 1]?.date ?? null,
    currentStreak: current,
    currentStart,
    currentEnd,
    longestStreak: longest,
    longestStart,
    longestEnd,
    longestDates,
  };
}

// 1. HEADER CARD (1280x420)
export async function renderHeaderCard({ config, avatarGrid, mode, palette, fontsDir }) {
  const width = 1280;
  const height = 420;
  const isDark = mode === 'dark';
  const shades = buildSevenShades(palette.squares, isDark);

  const textCollector = { regular: '', bold: '' };
  const roleText = truncateText(config.header.role, 72);
  const locationText = truncateText(config.header.location, 48);
  const handleBadge = `@${config.username}`;
  textCollector.bold += roleText;
  textCollector.regular += `${locationText}${handleBadge}`;

  const fontCss = await buildSubsetFontCss(fontsDir, {
    regularChars: textCollector.regular,
    boldChars: textCollector.bold,
  });

  // Left: 40x40 face mosaic
  const gridSize = avatarGrid.size; // 40
  const levels = isDark ? avatarGrid.darkLevels : avatarGrid.lightLevels;
  const sqSize = 7;
  const sqGap = 1.5;
  const sqStep = sqSize + sqGap;
  const mosaicStartX = 44;
  const mosaicStartY = Math.round((height - (gridSize * sqStep - sqGap)) / 2);

  let avatarRects = '';
  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      const lv = levels[y][x];
      const fill = shades[lv];
      const delay = ((x + y) * 0.016).toFixed(3);
      const cls = lv === 0 ? 'av-empty' : 'av-sq';
      avatarRects += `<rect class="${cls}" style="animation-delay:${delay}s" x="${(mosaicStartX + x * sqStep).toFixed(1)}" y="${(mosaicStartY + y * sqStep).toFixed(1)}" width="${sqSize}" height="${sqSize}" rx="1.8" fill="${fill}"/>`;
    }
  }

  // Right: 5x7 pixel name on contribution grid
  const { grid: nameGrid, rows: nameRows, cols: nameCols } = buildNamePixelGrid(config.header.name, 2, 2);
  const rightAreaX = 432;
  const rightAreaW = 804;
  const cellStep = Math.min(16, Math.floor(rightAreaW / nameCols));
  const cellSize = Math.max(9, cellStep - 3);
  const nameGridStartY = 48;

  const rand = seededRand(1337);
  let nameClipRects = '';
  let nameBgRects = '';
  let nameFgRects = '';

  for (let r = 0; r < nameRows; r++) {
    for (let c = 0; c < nameCols; c++) {
      const rx = rightAreaX + c * cellStep;
      const ry = nameGridStartY + r * cellStep;
      const isName = nameGrid[r][c];
      if (isName) {
        const delay = (c * 0.032 + r * 0.015).toFixed(3);
        nameClipRects += `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" rx="2.6"/>`;
        nameFgRects += `<rect class="name-sq" style="animation-delay:${delay}s" x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" rx="2.6" fill="${palette.squares[4]}"/>`;
      } else {
        const randVal = rand();
        const lv = randVal > 0.84 ? 3 : randVal > 0.62 ? 2 : randVal > 0.35 ? 1 : 0;
        const delay = ((c * 0.012) % 0.6).toFixed(3);
        nameBgRects += `<rect class="bg-lv${lv}" style="animation-delay:${delay}s" x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" rx="2.6" fill="${palette.squares[0]}"/>`;
      }
    }
  }

  const gridTotalW = nameCols * cellStep;
  const gridTotalH = nameRows * cellStep;
  const roleY = nameGridStartY + gridTotalH + 54;
  const locY = roleY + 38;
  const sweepHighlight = isDark ? '#FFFFFF' : '#FFFDFB';

  const extraCss = `
    .av-sq, .av-empty, .name-sq {
      transform-box: fill-box;
      transform-origin: center;
    }
    .sweep-band {
      opacity: 0;
    }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes hdrAvPop {
        0%, 3%   { opacity: 0; transform: scale(0.35); }
        11%      { opacity: 1; transform: scale(1.06); }
        16%, 82% { opacity: 1; transform: scale(1); }
        90%, 100%{ opacity: 0; transform: scale(0.35); }
      }
      @keyframes hdrAvEmpty {
        0%, 3%   { opacity: 0; }
        12%, 82% { opacity: 0.72; }
        90%, 100%{ opacity: 0; }
      }
      @keyframes hdrBgLv1 {
        0%, 16%  { fill: ${palette.squares[1]}; opacity: 0.9; }
        24%, 82% { fill: ${palette.squares[0]}; opacity: 0.75; }
        90%, 100%{ fill: ${palette.squares[1]}; opacity: 0.9; }
      }
      @keyframes hdrBgLv2 {
        0%, 16%  { fill: ${palette.squares[2]}; opacity: 0.95; }
        24%, 82% { fill: ${palette.squares[0]}; opacity: 0.75; }
        90%, 100%{ fill: ${palette.squares[2]}; opacity: 0.95; }
      }
      @keyframes hdrBgLv3 {
        0%, 16%  { fill: ${palette.squares[3]}; opacity: 0.95; }
        24%, 82% { fill: ${palette.squares[0]}; opacity: 0.75; }
        90%, 100%{ fill: ${palette.squares[3]}; opacity: 0.95; }
      }
      @keyframes hdrNameLit {
        0%, 10%  { fill: ${palette.squares[1]}; opacity: 0.65; transform: scale(0.86); }
        18%      { fill: ${palette.squares[4]}; opacity: 1; transform: scale(1.1); }
        23%, 82% { fill: ${palette.squares[4]}; opacity: 1; transform: scale(1); }
        90%, 100%{ fill: ${palette.squares[1]}; opacity: 0.65; transform: scale(0.86); }
      }
      @keyframes hdrSweep {
        0%, 26%  { opacity: 0; transform: translateX(-220px); }
        30%      { opacity: 0.55; }
        45%      { opacity: 0.55; }
        48%, 100%{ opacity: 0; transform: translateX(${gridTotalW + 220}px); }
      }
      .av-sq { animation: hdrAvPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .av-empty { animation: hdrAvEmpty 12s ease-in-out infinite both; }
      .bg-lv1 { animation: hdrBgLv1 12s ease-in-out infinite both; }
      .bg-lv2 { animation: hdrBgLv2 12s ease-in-out infinite both; }
      .bg-lv3 { animation: hdrBgLv3 12s ease-in-out infinite both; }
      .name-sq { animation: hdrNameLit 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .sweep-band { animation: hdrSweep 12s ease-in-out infinite both; }
    }
  `;

  const body = `
    <defs>
      <clipPath id="hdr-name-clip-${mode}">
        ${nameClipRects}
      </clipPath>
      <linearGradient id="hdr-sweep-grad-${mode}" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${sweepHighlight}" stop-opacity="0"/>
        <stop offset="50%" stop-color="${sweepHighlight}" stop-opacity="0.78"/>
        <stop offset="100%" stop-color="${sweepHighlight}" stop-opacity="0"/>
      </linearGradient>
    </defs>

    <!-- 40x40 portrait mosaic -->
    <g>${avatarRects}</g>

    <!-- Name pixel contribution grid + soft light sweep -->
    <g>${nameBgRects}${nameFgRects}</g>
    <g clip-path="url(#hdr-name-clip-${mode})">
      <rect class="sweep-band" x="${rightAreaX - 60}" y="${nameGridStartY - 10}" width="160" height="${gridTotalH + 20}" fill="url(#hdr-sweep-grad-${mode})"/>
    </g>

    <!-- Role & Location -->
    <text x="${rightAreaX}" y="${roleY}" font-size="21" font-weight="700" fill="${palette.text}">${escapeXml(roleText)}</text>
    ${renderMiniPinIcon(rightAreaX, locY - 13, palette.squares[3])}
    <text x="${rightAreaX + 24}" y="${locY}" font-size="15" font-weight="400" fill="${palette.textSecondary}">${escapeXml(locationText)}</text>

    <!-- Handle pill -->
    <g transform="translate(${width - 44 - (handleBadge.length * 8.4 + 26)}, ${locY - 19})">
      <rect width="${Math.round(handleBadge.length * 8.4 + 26)}" height="26" rx="6" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <text x="${Math.round((handleBadge.length * 8.4 + 26) / 2)}" y="17" text-anchor="middle" font-size="13" font-weight="400" fill="${palette.textSecondary}">${escapeXml(handleBadge)}</text>
    </g>
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: `${config.header.name} — ${config.header.role}`,
  });
}

// 2. ABOUT CARD (1280x310)
export async function renderAboutCard({ config, mode, palette, fontsDir }) {
  const width = 1280;
  const height = 310;
  const commits = (config.about || []).slice(0, 4);

  const cmdPrompt = '$ git log --oneline --graph -n 4';
  const headTag = '(HEAD -> main)';
  const textCollector = {
    regular: `${cmdPrompt}`,
    bold: `${headTag}`,
  };

  const rows = commits.map((c, idx) => {
    const hash = shortHash(`${c.message}|${c.date}|${idx}`);
    const msg = truncateText(c.message, 74);
    const date = truncateText(c.date, 16);
    textCollector.regular += `${hash}${msg}${date}`;
    return { hash, msg, date, isHead: idx === 0 };
  });

  const fontCss = await buildSubsetFontCss(fontsDir, textCollector);

  const startY = 98;
  const rowStep = 54;
  const lineX = 56;
  const lineStartY = startY;
  const lineEndY = startY + Math.max(0, rows.length - 1) * rowStep;
  const lineLen = Math.max(1, lineEndY - lineStartY);

  let rowsMarkup = '';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const cy = startY + i * rowStep;
    const delay = (0.15 + i * 0.34).toFixed(2);
    const nodeColor = r.isHead ? palette.squares[4] : palette.squares[3 - Math.min(2, i)];
    const hashX = 88;
    const headPillW = r.isHead ? 114 : 0;
    const msgX = r.isHead ? hashX + 76 + headPillW + 12 : hashX + 76;

    rowsMarkup += `
      <g class="abt-row" style="animation-delay:${delay}s">
        <rect x="${lineX - 7}" y="${cy - 7}" width="14" height="14" rx="3.5" fill="${nodeColor}"/>
        <text x="${hashX}" y="${cy + 5}" font-size="14" font-weight="400" fill="${palette.squares[4]}">${escapeXml(r.hash)}</text>
        ${
          r.isHead
            ? `<g transform="translate(${hashX + 72}, ${cy - 12})">
                 <rect width="${headPillW}" height="22" rx="5" fill="${palette.squares[0]}" stroke="${palette.squares[3]}" stroke-width="1"/>
                 <text x="${headPillW / 2}" y="15" text-anchor="middle" font-size="12" font-weight="700" fill="${palette.squares[4]}">${escapeXml(headTag)}</text>
               </g>`
            : ''
        }
        <text x="${msgX}" y="${cy + 5}" font-size="15" font-weight="400" fill="${palette.text}">${escapeXml(r.msg)}</text>
        <text x="${width - 44}" y="${cy + 5}" text-anchor="end" font-size="13" font-weight="400" fill="${palette.textSecondary}">${escapeXml(r.date)}</text>
      </g>
    `;
  }

  const extraCss = `
    .abt-line {
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
    }
    .abt-row {
      transform-box: fill-box;
      transform-origin: left center;
    }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes abtLineDraw {
        0%, 4%   { stroke-dashoffset: ${lineLen}; opacity: 0.3; }
        18%, 82% { stroke-dashoffset: 0; opacity: 1; }
        90%, 100%{ stroke-dashoffset: ${lineLen}; opacity: 0.3; }
      }
      @keyframes abtRowPop {
        0%, 4%   { opacity: 0; transform: translateX(-10px); }
        11%, 82% { opacity: 1; transform: translateX(0); }
        90%, 100%{ opacity: 0; transform: translateX(-10px); }
      }
      .abt-line { animation: abtLineDraw 12s ease-in-out infinite both; }
      .abt-row { animation: abtRowPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
    }
  `;

  const body = `
    <!-- Terminal header -->
    <g>
      <rect x="40" y="30" width="10" height="10" rx="2.5" fill="${palette.squares[4]}"/>
      <rect x="55" y="30" width="10" height="10" rx="2.5" fill="${palette.squares[2]}"/>
      <rect x="70" y="30" width="10" height="10" rx="2.5" fill="${palette.squares[1]}"/>
      <text x="94" y="40" font-size="13" font-weight="400" fill="${palette.textSecondary}">${escapeXml(cmdPrompt)}</text>
    </g>
    <line x1="40" y1="58" x2="${width - 40}" y2="58" stroke="${palette.border}" stroke-width="1"/>

    <!-- Vertical branch line -->
    <line class="abt-line" x1="${lineX}" y1="${lineStartY}" x2="${lineX}" y2="${lineEndY}" stroke="${palette.squares[2]}" stroke-width="2.5" stroke-linecap="round"/>

    <!-- Commit rows -->
    ${rowsMarkup}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: 'About — Git Log',
  });
}

// 3. STACK CARD (1280x366)
export async function renderStackCard({ config, mode, palette, fontsDir }) {
  const width = 1280;
  const height = 366;
  const tools = (config.stack || []).slice(0, 16);

  const heading = 'STACK';
  const subtitle = `${tools.length} tools & technologies`;
  const textCollector = {
    regular: subtitle,
    bold: heading,
  };

  for (const t of tools) {
    textCollector.regular += truncateText(t.name, 14);
  }

  const fontCss = await buildSubsetFontCss(fontsDir, textCollector);

  const cols = 8;
  const padX = 40;
  const gap = 16;
  const tileSize = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols); // 136px
  const gridStartY = 66;
  const iconColor = palette.text;

  let tilesMarkup = '';
  for (let i = 0; i < tools.length; i++) {
    const tool = tools[i];
    const row = Math.floor(i / cols);
    const col = i % cols;
    const x = padX + col * (tileSize + gap);
    const y = gridStartY + row * (tileSize + gap);
    const delay = (i * 0.085).toFixed(3);
    const label = truncateText(tool.name, 14);

    tilesMarkup += `
      <g class="stk-tile" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tileSize}" height="${tileSize}" rx="12" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
        <rect x="${x + tileSize - 16}" y="${y + 10}" width="6" height="6" rx="1.5" fill="${palette.squares[3]}"/>
        ${renderIconMarkup(tool.icon || tool.name, iconColor, 38, x + (tileSize - 38) / 2, y + 32)}
        <text x="${x + tileSize / 2}" y="${y + 106}" text-anchor="middle" font-size="13" font-weight="400" fill="${palette.text}">${escapeXml(label)}</text>
      </g>
    `;
  }

  const extraCss = `
    .stk-tile {
      transform-box: fill-box;
      transform-origin: center;
    }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes stkFlip {
        0%, 4%   { opacity: 0; transform: scaleX(0.05) scaleY(0.92); }
        11%      { opacity: 1; transform: scaleX(1.04) scaleY(1); }
        15%, 82% { opacity: 1; transform: scaleX(1) scaleY(1); }
        90%, 100%{ opacity: 0; transform: scaleX(0.05) scaleY(0.92); }
      }
      .stk-tile { animation: stkFlip 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
    }
  `;

  const body = `
    <g>
      <rect x="40" y="28" width="12" height="12" rx="3" fill="${palette.squares[4]}"/>
      <text x="62" y="39" font-size="14" font-weight="700" letter-spacing="1.5" fill="${palette.text}">${heading}</text>
      <text x="${width - 40}" y="39" text-anchor="end" font-size="12" font-weight="400" fill="${palette.textSecondary}">${escapeXml(subtitle)}</text>
    </g>
    ${tilesMarkup}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: 'Tech Stack',
  });
}

// 4. STATS CARD (630x380)
export async function renderStatsCard({ data, mode, palette, fontsDir }) {
  const width = 630;
  const height = 380;
  const s = data.stats || {};
  const isSample = Boolean(data.isSample);

  const items = [
    { label: 'Commits', value: s.commits || 0 },
    { label: 'PRs', value: s.pullRequests || 0 },
    { label: 'Issues', value: s.issues || 0 },
    { label: 'Stars', value: s.stars || 0 },
    { label: 'Repos', value: s.repos || 0 },
  ];

  const heading = 'STATS';
  const followersTxt = `${formatNumber(s.followers || 0)} followers`;
  const textCollector = {
    regular: followersTxt + items.map((i) => i.label).join(''),
    bold: heading + items.map((i) => formatNumber(i.value)).join(''),
  };
  const badgeSvg = isSample ? renderSampleBadge(palette, width - 32, 22, textCollector) : '';
  const fontCss = await buildSubsetFontCss(fontsDir, textCollector);

  const maxBlocks = 12;
  const maxRef = Math.max(500, ...items.map((i) => i.value)) * 1.25;
  const baselineY = 326;
  const blockW = 62;
  const blockH = 14;
  const blockGap = 4;
  const colStep = 108;
  const startX = 68;

  let towersMarkup = '';
  items.forEach((item, colIdx) => {
    const cx = startX + colIdx * colStep;
    const val = Math.max(0, item.value);
    const countBlocks =
      val === 0
        ? 0
        : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(val + 1) / Math.log10(maxRef + 1)) * maxBlocks)));

    if (countBlocks === 0) {
      // Show a single empty slot outline when value is 0 so the tower base stays anchored
      const by = baselineY - blockH;
      towersMarkup += `<rect x="${cx}" y="${by}" width="${blockW}" height="${blockH}" rx="3.5" fill="none" stroke="${palette.border}" stroke-width="1.2" stroke-dasharray="3 2"/>`;
    }

    for (let b = 0; b < countBlocks; b++) {
      const by = baselineY - (b + 1) * blockH - b * blockGap;
      const ratio = countBlocks === 1 ? 1 : b / (countBlocks - 1);
      const shadeIdx = ratio >= 0.8 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
      const delay = (colIdx * 0.14 + b * 0.055).toFixed(3);
      towersMarkup += `<rect class="sts-blk" style="animation-delay:${delay}s" x="${cx}" y="${by}" width="${blockW}" height="${blockH}" rx="3.5" fill="${palette.squares[shadeIdx]}"/>`;
    }

    const effectiveBlocks = Math.max(1, countBlocks);
    const topY = baselineY - effectiveBlocks * blockH - (effectiveBlocks - 1) * blockGap - 12;
    const numDelay = (colIdx * 0.14 + countBlocks * 0.055 + 0.08).toFixed(3);
    towersMarkup += `
      <text class="sts-num" style="animation-delay:${numDelay}s" x="${cx + blockW / 2}" y="${topY}" text-anchor="middle" font-size="16" font-weight="700" fill="${palette.text}">${escapeXml(formatNumber(val))}</text>
      <text x="${cx + blockW / 2}" y="${baselineY + 26}" text-anchor="middle" font-size="13" font-weight="400" fill="${palette.textSecondary}">${escapeXml(item.label)}</text>
    `;
  });

  const extraCss = `
    .sts-blk, .sts-num {
      transform-box: fill-box;
      transform-origin: center;
    }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes stsDrop {
        0%, 4%   { opacity: 0; transform: translateY(-28px); }
        11%      { opacity: 1; transform: translateY(2px); }
        15%, 82% { opacity: 1; transform: translateY(0); }
        90%, 100%{ opacity: 0; transform: translateY(-14px); }
      }
      @keyframes stsNum {
        0%, 4%   { opacity: 0; transform: translateY(-8px); }
        12%, 82% { opacity: 1; transform: translateY(0); }
        90%, 100%{ opacity: 0; transform: translateY(-8px); }
      }
      .sts-blk { animation: stsDrop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .sts-num { animation: stsNum 12s ease-out infinite both; }
    }
  `;

  const body = `
    <g>
      <rect x="32" y="26" width="12" height="12" rx="3" fill="${palette.squares[4]}"/>
      <text x="54" y="37" font-size="14" font-weight="700" letter-spacing="1.5" fill="${palette.text}">${heading}</text>
      ${isSample ? badgeSvg : `<text x="${width - 32}" y="37" text-anchor="end" font-size="12" font-weight="400" fill="${palette.textSecondary}">${escapeXml(followersTxt)}</text>`}
    </g>
    <line x1="32" y1="58" x2="${width - 32}" y2="58" stroke="${palette.border}" stroke-width="1"/>
    ${towersMarkup}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: 'GitHub Stats',
  });
}

// 5. LANGUAGES CARD (630x380)
export async function renderLanguagesCard({ data, mode, palette, fontsDir }) {
  const width = 630;
  const height = 380;
  const isSample = Boolean(data.isSample);
  const buckets = apportion100(data.languages || []);

  // Harmonized 5-shade accent palette for up to 5 language buckets
  const isDark = mode === 'dark';
  const swatchColors = isDark
    ? [palette.squares[4], palette.squares[3], palette.squares[2], palette.squares[1], palette.textSecondary]
    : [palette.squares[4], palette.squares[3], palette.squares[2], palette.squares[1], palette.textSecondary];

  const heading = 'LANGUAGES';
  const subTxt = '1 square = 1%';
  const textCollector = {
    regular: subTxt + buckets.map((b) => `${truncateText(b.name, 14)}${b.pct.toFixed(1)}%`).join(''),
    bold: heading + buckets.map((b) => `${b.count}%`).join(''),
  };
  const badgeSvg = isSample ? renderSampleBadge(palette, width - 32, 22, textCollector) : '';
  const fontCss = await buildSubsetFontCss(fontsDir, textCollector);

  // Build flat array of 100 square colors
  const cells = [];
  buckets.forEach((b, idx) => {
    const color = swatchColors[idx % swatchColors.length];
    for (let k = 0; k < b.count; k++) {
      cells.push(color);
    }
  });
  while (cells.length < 100) cells.push(palette.squares[0]);

  const gridX = 36;
  const gridY = 86;
  const sq = 22;
  const gap = 4;
  const step = sq + gap;

  let gridMarkup = '';
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gridX + c * step;
    const y = gridY + r * step;
    const delay = (i * 0.017).toFixed(3);
    gridMarkup += `<rect class="lng-sq" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="4" fill="${cells[i]}"/>`;
  }

  let legendMarkup = '';
  const legX = 328;
  const legStartY = 96;
  buckets.forEach((b, idx) => {
    const y = legStartY + idx * 46;
    const color = swatchColors[idx % swatchColors.length];
    const delay = (0.2 + idx * 0.14).toFixed(2);
    const pctText = `${b.count}%`;
    legendMarkup += `
      <g class="lng-leg" style="animation-delay:${delay}s">
        <rect x="${legX}" y="${y}" width="18" height="18" rx="4" fill="${color}"/>
        <text x="${legX + 28}" y="${y + 14}" font-size="14" font-weight="400" fill="${palette.text}">${escapeXml(truncateText(b.name, 14))}</text>
        <text x="${width - 36}" y="${y + 14}" text-anchor="end" font-size="14" font-weight="700" fill="${palette.text}">${pctText}</text>
        <line x1="${legX}" y1="${y + 30}" x2="${width - 36}" y2="${y + 30}" stroke="${palette.border}" stroke-width="1" opacity="0.6"/>
      </g>
    `;
  });

  const extraCss = `
    .lng-sq {
      transform-box: fill-box;
      transform-origin: center;
    }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes lngPop {
        0%, 3%   { opacity: 0; transform: scale(0.3); }
        9%       { opacity: 1; transform: scale(1.08); }
        13%, 82% { opacity: 1; transform: scale(1); }
        90%, 100%{ opacity: 0; transform: scale(0.3); }
      }
      @keyframes lngLeg {
        0%, 4%   { opacity: 0; transform: translateX(8px); }
        12%, 82% { opacity: 1; transform: translateX(0); }
        90%, 100%{ opacity: 0; transform: translateX(8px); }
      }
      .lng-sq { animation: lngPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .lng-leg { animation: lngLeg 12s ease-out infinite both; }
    }
  `;

  const body = `
    <g>
      <rect x="32" y="26" width="12" height="12" rx="3" fill="${palette.squares[4]}"/>
      <text x="54" y="37" font-size="14" font-weight="700" letter-spacing="1.5" fill="${palette.text}">${heading}</text>
      ${isSample ? badgeSvg : `<text x="${width - 32}" y="37" text-anchor="end" font-size="12" font-weight="400" fill="${palette.textSecondary}">${subTxt}</text>`}
    </g>
    <line x1="32" y1="58" x2="${width - 32}" y2="58" stroke="${palette.border}" stroke-width="1"/>
    ${gridMarkup}
    ${legendMarkup}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: 'Top Languages',
  });
}

// 6. STREAK CARD (1280x320)
export async function renderStreakCard({ data, mode, palette, fontsDir }) {
  const width = 1280;
  const height = 320;
  const isSample = Boolean(data.isSample);
  const weeks = (data.calendar?.weeks ?? []).slice(-53);
  const streak = computeStreakStats(data.calendar);
  const longestOrderMap = new Map(streak.longestDates.map((d, idx) => [d, idx]));

  const heading = 'STREAK';
  const totalLabel = 'Total contributions';
  const currentLabel = 'Current streak';
  const longestLabel = 'Longest streak';

  const totalValue = formatNumber(streak.totalContributions);
  const totalDateStr =
    streak.firstDate && streak.lastDate
      ? `${formatDateCompact(streak.firstDate)} – ${formatDateShort(streak.lastDate)}`
      : 'Past year';
  const curValue = `${streak.currentStreak} ${streak.currentStreak === 1 ? 'day' : 'days'}`;
  const curDateStr =
    streak.currentStreak > 0
      ? `${formatDateCompact(streak.currentStart)} – ${formatDateCompact(streak.currentEnd)}`
      : 'No active streak';
  const longValue = `${streak.longestStreak} ${streak.longestStreak === 1 ? 'day' : 'days'}`;
  const longDateStr =
    streak.longestStreak > 0
      ? `${formatDateCompact(streak.longestStart)} – ${formatDateCompact(streak.longestEnd)}`
      : '—';

  const weekdayLabels = ['Mon', 'Wed', 'Fri'];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const textCollector = {
    regular:
      totalLabel +
      currentLabel +
      longestLabel +
      totalDateStr +
      curDateStr +
      longDateStr +
      weekdayLabels.join('') +
      monthNames.join(''),
    bold: heading + totalValue + curValue + longValue,
  };
  const badgeSvg = isSample ? renderSampleBadge(palette, width - 36, 22, textCollector) : '';
  const fontCss = await buildSubsetFontCss(fontsDir, textCollector);

  const calX = 76;
  const calY = 104;
  const sq = 13.5;
  const gap = 3;
  const step = sq + gap;

  const levelMap = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };

  let monthLabelsSvg = '';
  let lastMonth = -1;
  let squaresSvg = '';
  const streakStep =
    streak.longestDates.length > 0 ? Math.min(0.05, 1.8 / streak.longestDates.length) : 0.045;

  weeks.forEach((week, wIdx) => {
    const firstDay = week.contributionDays?.[0];
    if (firstDay?.date) {
      const m = new Date(`${firstDay.date}T00:00:00Z`).getUTCMonth();
      if (m !== lastMonth && wIdx < weeks.length - 1) {
        lastMonth = m;
        monthLabelsSvg += `<text x="${(calX + wIdx * step).toFixed(1)}" y="${calY - 12}" font-size="11" font-weight="400" fill="${palette.textSecondary}">${monthNames[m]}</text>`;
      }
    }

    for (const day of week.contributionDays ?? []) {
      const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
      const x = (calX + wIdx * step).toFixed(1);
      const y = (calY + dow * step).toFixed(1);
      const lv = levelMap[day.contributionLevel] ?? (day.contributionCount > 0 ? 2 : 0);
      const baseFill = palette.squares[Math.min(3, lv)]; // reserve [4] peak contrast for streak highlight
      const streakIdx = longestOrderMap.get(day.date);

      if (streakIdx !== undefined) {
        const delay = (1.35 + streakIdx * streakStep).toFixed(3);
        const popDelay = (wIdx * 0.015 + dow * 0.012).toFixed(3);
        squaresSvg += `
          <rect class="str-sq" style="animation-delay:${popDelay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${baseFill}"/>
          <rect class="str-hit" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${palette.squares[4]}" stroke="${palette.text}" stroke-width="0.9"/>
        `;
      } else {
        const popDelay = (wIdx * 0.015 + dow * 0.012).toFixed(3);
        squaresSvg += `<rect class="str-sq" style="animation-delay:${popDelay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${palette.squares[lv]}"/>`;
      }
    }
  });

  const dayLabelsSvg = [
    { row: 1, label: 'Mon' },
    { row: 3, label: 'Wed' },
    { row: 5, label: 'Fri' },
  ]
    .map(
      (d) =>
        `<text x="${calX - 10}" y="${(calY + d.row * step + 10).toFixed(1)}" text-anchor="end" font-size="11" font-weight="400" fill="${palette.textSecondary}">${d.label}</text>`
    )
    .join('');

  // Right stats column
  const panelX = 972;
  const panelW = 272;
  const statCards = [
    { label: totalLabel, value: totalValue, dates: totalDateStr, accent: false },
    { label: currentLabel, value: curValue, dates: curDateStr, accent: false },
    { label: longestLabel, value: longValue, dates: longDateStr, accent: true },
  ];

  let rightPanelSvg = '';
  statCards.forEach((card, idx) => {
    const cy = 74 + idx * 74;
    const borderCol = card.accent ? palette.squares[3] : palette.border;
    const valCol = card.accent ? palette.squares[4] : palette.text;
    rightPanelSvg += `
      <g transform="translate(${panelX}, ${cy})">
        <rect width="${panelW}" height="64" rx="10" fill="${palette.squares[0]}" stroke="${borderCol}" stroke-width="1"/>
        <text x="16" y="23" font-size="11" font-weight="400" fill="${palette.textSecondary}">${escapeXml(card.label)}</text>
        <text x="16" y="47" font-size="18" font-weight="700" fill="${valCol}">${escapeXml(card.value)}</text>
        <text x="${panelW - 14}" y="46" text-anchor="end" font-size="10.5" font-weight="400" fill="${palette.textSecondary}">${escapeXml(card.dates)}</text>
      </g>
    `;
  });

  const extraCss = `
    .str-sq, .str-hit {
      transform-box: fill-box;
      transform-origin: center;
    }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes strPop {
        0%, 2%   { opacity: 0; transform: scale(0.35); }
        10%, 82% { opacity: 1; transform: scale(1); }
        90%, 100%{ opacity: 0; transform: scale(0.35); }
      }
      @keyframes strHit {
        0%, 10%  { opacity: 0; transform: scale(0.4); }
        16%      { opacity: 1; transform: scale(1.22); }
        22%, 82% { opacity: 1; transform: scale(1); }
        90%, 100%{ opacity: 0; transform: scale(0.4); }
      }
      .str-sq { animation: strPop 13s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .str-hit { animation: strHit 13s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
    }
  `;

  const body = `
    <g>
      <rect x="36" y="26" width="12" height="12" rx="3" fill="${palette.squares[4]}"/>
      <text x="58" y="37" font-size="14" font-weight="700" letter-spacing="1.5" fill="${palette.text}">${heading}</text>
      ${badgeSvg}
    </g>
    <line x1="36" y1="56" x2="${width - 36}" y2="56" stroke="${palette.border}" stroke-width="1"/>
    ${monthLabelsSvg}
    ${dayLabelsSvg}
    ${squaresSvg}
    ${rightPanelSvg}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: 'Contribution Streak',
  });
}

// 7A. PROJECTS HEADING CARD (1280x76)
export async function renderProjectsHeadingCard({ palette, fontsDir }) {
  const width = 1280;
  const height = 76;
  const heading = 'PROJECTS';
  const subtitle = 'Selected repositories · click any card to open';

  const fontCss = await buildSubsetFontCss(fontsDir, {
    regularChars: subtitle,
    boldChars: heading,
  });

  let deco = '';
  const pattern = [1, 2, 3, 4, 3, 2, 1, 2, 4, 3];
  for (let i = 0; i < pattern.length; i++) {
    const delay = (i * 0.08).toFixed(2);
    deco += `<rect class="ph-sq" style="animation-delay:${delay}s" x="${width - 40 - (pattern.length - i) * 16}" y="31" width="12" height="12" rx="3" fill="${palette.squares[pattern[i]]}"/>`;
  }

  const extraCss = `
    .ph-sq { transform-box: fill-box; transform-origin: center; }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes phPop {
        0%, 4%   { opacity: 0.25; transform: scale(0.6); }
        16%, 82% { opacity: 1; transform: scale(1); }
        92%, 100%{ opacity: 0.25; transform: scale(0.6); }
      }
      .ph-sq { animation: phPop 12s ease-in-out infinite both; }
    }
  `;

  const body = `
    <rect x="40" y="31" width="14" height="14" rx="3.5" fill="${palette.squares[4]}"/>
    <text x="64" y="43" font-size="15" font-weight="700" letter-spacing="1.8" fill="${palette.text}">${heading}</text>
    <text x="180" y="43" font-size="13" font-weight="400" fill="${palette.textSecondary}">${escapeXml(subtitle)}</text>
    ${deco}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: 'Projects',
  });
}

// 7B. PROJECT CARD (630x216)
export async function renderProjectCard({ project, index, palette, fontsDir }) {
  const width = 630;
  const height = 216;
  const name = truncateText(project.name, 30);
  const descLines = wrapText(project.description, 62, 2);
  const lang = truncateText(project.language || 'Code', 16);
  const tags = (project.tags || []).slice(0, 3).map((t) => truncateText(t, 12));
  const arrow = '↗';

  const textCollector = {
    regular: `${descLines.join('')}${lang}${tags.join('')}${arrow}`,
    bold: name,
  };
  const fontCss = await buildSubsetFontCss(fontsDir, textCollector);

  // Decorative 6-square accent bar on top-right
  let barSquares = '';
  for (let i = 0; i < 5; i++) {
    const delay = (index * 0.16 + i * 0.08).toFixed(2);
    const lv = Math.min(4, i === 4 ? 4 : i + 1);
    barSquares += `<rect class="prj-sq" style="animation-delay:${delay}s" x="${width - 134 + i * 15}" y="31" width="11" height="11" rx="2.5" fill="${palette.squares[lv]}"/>`;
  }

  let tagsSvg = '';
  let tagX = width - 32;
  for (let i = tags.length - 1; i >= 0; i--) {
    const tag = tags[i];
    const tw = Math.max(52, Math.round(tag.length * 7.6 + 20));
    tagX -= tw;
    const delay = (index * 0.14 + (tags.length - i) * 0.08).toFixed(2);
    tagsSvg += `
      <g class="prj-pop" style="animation-delay:${delay}s" transform="translate(${tagX}, 158)">
        <rect width="${tw}" height="24" rx="6" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
        <text x="${tw / 2}" y="16" text-anchor="middle" font-size="11.5" font-weight="400" fill="${palette.textSecondary}">${escapeXml(tag)}</text>
      </g>
    `;
    tagX -= 8;
  }

  const descSvg = descLines
    .map(
      (line, lIdx) =>
        `<text x="32" y="${92 + lIdx * 24}" font-size="14" font-weight="400" fill="${palette.textSecondary}">${escapeXml(line)}</text>`
    )
    .join('');

  const extraCss = `
    .prj-sq, .prj-pop { transform-box: fill-box; transform-origin: center; }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes prjSq {
        0%, 4%   { opacity: 0; transform: scale(0.3); }
        14%, 82% { opacity: 1; transform: scale(1); }
        90%, 100%{ opacity: 0; transform: scale(0.3); }
      }
      @keyframes prjFade {
        0%, 4%   { opacity: 0; transform: translateY(6px); }
        14%, 82% { opacity: 1; transform: translateY(0); }
        90%, 100%{ opacity: 0; transform: translateY(6px); }
      }
      .prj-sq { animation: prjSq 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .prj-pop { animation: prjFade 12s ease-out infinite both; }
    }
  `;

  const langDotColor = project.languageColor || palette.squares[3];
  const baseDelay = (index * 0.14).toFixed(2);

  const body = `
    <g class="prj-pop" style="animation-delay:${baseDelay}s">
      ${renderIconMarkup('repo', palette.squares[4], 20, 32, 26)}
      <text x="62" y="42" font-size="19" font-weight="700" fill="${palette.text}">${escapeXml(name)}</text>
      <text x="${width - 32}" y="42" text-anchor="end" font-size="16" font-weight="400" fill="${palette.textSecondary}">${arrow}</text>
      ${descSvg}
      <rect x="32" y="164" width="12" height="12" rx="3" fill="${langDotColor}"/>
      <text x="52" y="175" font-size="13" font-weight="400" fill="${palette.text}">${escapeXml(lang)}</text>
    </g>
    ${barSquares}
    ${tagsSvg}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: `${name} — ${project.description}`,
  });
}

// 8. LINK BUTTON CARD (305x96)
export async function renderLinkCard({ link, index, palette, fontsDir }) {
  const width = 305;
  const height = 96;
  const label = truncateText(link.label, 14);
  const handle = truncateText(link.handle || '', 24);

  const fontCss = await buildSubsetFontCss(fontsDir, {
    regularChars: handle,
    boldChars: label,
  });

  let miniSquares = '';
  for (let i = 0; i < 6; i++) {
    const delay = (index * 0.15 + i * 0.07).toFixed(2);
    const lv = i >= 4 ? 4 : i >= 2 ? 3 : 2;
    miniSquares += `<rect class="lnk-sq" style="animation-delay:${delay}s" x="${90 + i * 11}" y="68" width="8" height="8" rx="2" fill="${palette.squares[lv]}"/>`;
  }

  const extraCss = `
    .lnk-sq, .lnk-tile { transform-box: fill-box; transform-origin: center; }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes lnkPop {
        0%, 4%   { opacity: 0; transform: scale(0.5); }
        14%, 82% { opacity: 1; transform: scale(1); }
        90%, 100%{ opacity: 0; transform: scale(0.5); }
      }
      @keyframes lnkBody {
        0%, 4%   { opacity: 0; transform: translateX(-6px); }
        14%, 82% { opacity: 1; transform: translateX(0); }
        90%, 100%{ opacity: 0; transform: translateX(-6px); }
      }
      .lnk-sq { animation: lnkPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .lnk-tile { animation: lnkPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .lnk-txt { animation: lnkBody 12s ease-out infinite both; }
    }
  `;

  const delay = (index * 0.14).toFixed(2);
  const body = `
    <g class="lnk-tile" style="animation-delay:${delay}s">
      <rect x="20" y="21" width="54" height="54" rx="12" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      ${renderIconMarkup(link.icon || link.label, palette.text, 28, 33, 34)}
    </g>
    <g class="lnk-txt" style="animation-delay:${delay}s">
      <text x="90" y="38" font-size="16" font-weight="700" fill="${palette.text}">${escapeXml(label)}</text>
      <text x="90" y="56" font-size="11.5" font-weight="400" fill="${palette.textSecondary}">${escapeXml(handle)}</text>
    </g>
    ${miniSquares}
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: `${label} (${handle})`,
  });
}

// 9. FOOTER CARD (1280x126)
export async function renderFooterCard({ palette, fontsDir }) {
  const width = 1280;
  const height = 126;
  const promptChar = '$';
  const cmd = 'git push origin main';
  const doneTxt = 'Everything up-to-date';

  const fontCss = await buildSubsetFontCss(fontsDir, {
    regularChars: `${promptChar} ${cmd}`,
    boldChars: doneTxt,
  });

  const barCount = 50;
  const sqW = 19;
  const sqH = 18;
  const gap = 5;
  const startX = 42;
  const barY = 56;

  let barSvg = '';
  for (let i = 0; i < barCount; i++) {
    const x = startX + i * (sqW + gap);
    const ratio = i / (barCount - 1);
    const lv = ratio > 0.78 ? 4 : ratio > 0.48 ? 3 : ratio > 0.2 ? 2 : 1;
    const delay = (0.15 + i * 0.03).toFixed(3);
    barSvg += `
      <rect x="${x}" y="${barY}" width="${sqW}" height="${sqH}" rx="4" fill="${palette.squares[0]}"/>
      <rect class="ftr-fill" style="animation-delay:${delay}s" x="${x}" y="${barY}" width="${sqW}" height="${sqH}" rx="4" fill="${palette.squares[lv]}"/>
    `;
  }

  const extraCss = `
    .ftr-fill { transform-box: fill-box; transform-origin: center; }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes ftrFill {
        0%, 4%   { opacity: 0; transform: scale(0.4); }
        10%, 82% { opacity: 1; transform: scale(1); }
        90%, 100%{ opacity: 0; transform: scale(0.4); }
      }
      @keyframes ftrDone {
        0%, 17%  { opacity: 0; transform: translateY(4px); }
        23%, 82% { opacity: 1; transform: translateY(0); }
        90%, 100%{ opacity: 0; transform: translateY(4px); }
      }
      .ftr-fill { animation: ftrFill 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both; }
      .ftr-done { animation: ftrDone 12s ease-out infinite both; }
    }
  `;

  const body = `
    <text x="42" y="38" font-size="14" font-weight="400" fill="${palette.squares[4]}">${promptChar}</text>
    <text x="58" y="38" font-size="14" font-weight="400" fill="${palette.text}">${escapeXml(cmd)}</text>
    ${barSvg}
    <text class="ftr-done" x="${width - 42}" y="102" text-anchor="end" font-size="13" font-weight="700" fill="${palette.squares[4]}">${escapeXml(doneTxt)}</text>
  `;

  return renderSvgShell({
    width,
    height,
    palette,
    fontCss,
    extraCss,
    body,
    title: 'git push origin main — Everything up-to-date',
  });
}
