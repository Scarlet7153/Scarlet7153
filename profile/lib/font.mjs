import fs from 'node:fs/promises';
import path from 'node:path';
import subsetFont from 'subset-font';

const fontCache = new Map();

async function loadFontBuffer(fontPath) {
  if (!fontCache.has(fontPath)) {
    const buf = await fs.readFile(fontPath);
    fontCache.set(fontPath, buf);
  }
  return fontCache.get(fontPath);
}

/**
 * Generates @font-face CSS blocks for JetBrains Mono (400 & 700),
 * subsetted down strictly to the unique characters used in a single card.
 */
export async function buildSubsetFontCss(
  fontsDir,
  { regularChars = '', boldChars = '', regular = '', bold = '' }
) {
  const dedupe = (str) => [...new Set([...String(str)])].sort().join('');
  const regUnique = dedupe(regularChars || regular || ' ');
  const boldUnique = dedupe(boldChars || bold || '');

  const rules = [];

  if (regUnique.length > 0) {
    const regBuf = await loadFontBuffer(path.join(fontsDir, 'JetBrainsMono-Regular.ttf'));
    const regSub = await subsetFont(regBuf, regUnique, { targetFormat: 'woff2' });
    rules.push(`
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 400;
  src: url('data:font/woff2;base64,${regSub.toString('base64')}') format('woff2');
}`);
  }

  if (boldUnique.length > 0) {
    const boldBuf = await loadFontBuffer(path.join(fontsDir, 'JetBrainsMono-Bold.ttf'));
    const boldSub = await subsetFont(boldBuf, boldUnique, { targetFormat: 'woff2' });
    rules.push(`
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 700;
  src: url('data:font/woff2;base64,${boldSub.toString('base64')}') format('woff2');
}`);
  }

  return rules.join('\n');
}
