import * as simpleIcons from 'simple-icons';

const SLUG_ALIASES = {
  csharp: 'sharp',
  'c#': 'sharp',
  java: 'openjdk',
  nextjs: 'nextdotjs',
  nodejs: 'nodedotjs',
  postgres: 'postgresql',
  email: 'gmail',
};

// Clean 24x24 fallback vector icons for brands absent from simple-icons (e.g., LinkedIn, Mail).
const FALLBACK_ICONS = {
  linkedin: {
    type: 'stroke',
    paths: [
      'M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z',
      'M2 9h4v12H2z',
    ],
    circles: [{ cx: 4, cy: 4, r: 2 }],
  },
  mail: {
    type: 'stroke',
    rects: [{ x: 2, y: 4, width: 20, height: 16, rx: 2 }],
    paths: ['M22 7l-10 6L2 7'],
  },
  code: {
    type: 'stroke',
    paths: ['M16 18l6-6-6-6', 'M8 6l-6 6 6 6'],
  },
  repo: {
    type: 'stroke',
    paths: [
      'M4 19.5A2.5 2.5 0 0 1 6.5 17H20',
      'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
    ],
  },
};

function toExportName(slug) {
  const clean = String(slug || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!clean) return '';
  return `si${clean[0].toUpperCase()}${clean.slice(1)}`;
}

/**
 * Resolves a logo icon from simple-icons or falls back to a crisp 24x24 line icon.
 * Returns an SVG fragment sized within 24x24 viewBox coordinates.
 */
export function renderIconMarkup(slug, color, size = 32, x = 0, y = 0) {
  const rawKey = String(slug || '').toLowerCase().trim();
  const normalized = SLUG_ALIASES[rawKey] || rawKey;

  const fallback = FALLBACK_ICONS[rawKey] || FALLBACK_ICONS[normalized];
  if (fallback) {
    const scale = size / 24;
    const inner = [
      ...(fallback.rects || []).map(
        (r) =>
          `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.rx || 0}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
      ),
      ...(fallback.circles || []).map(
        (c) =>
          `<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" fill="none" stroke="${color}" stroke-width="2"/>`
      ),
      ...(fallback.paths || []).map(
        (d) =>
          `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
      ),
    ].join('');
    return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})">${inner}</g>`;
  }

  const iconObj = simpleIcons[toExportName(normalized)] || simpleIcons[toExportName(rawKey)];
  if (iconObj?.path) {
    const scale = size / 24;
    return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})"><path d="${iconObj.path}" fill="${color}"/></g>`;
  }

  return renderIconMarkup('code', color, size, x, y);
}
