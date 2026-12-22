import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARDS_DIR = path.join(__dirname, 'cards');
const CONFIG_PATH = path.join(__dirname, 'config.json');

function getExpectedBases(config) {
  const bases = ['header'];
  if (Array.isArray(config.about) && config.about.length > 0) {
    bases.push('about');
  }
  bases.push('stack', 'stats', 'languages', 'streak', 'projects-heading');
  const projectCount = Math.min(4, (config.projects || []).length);
  for (let i = 1; i <= projectCount; i++) bases.push(`project-${i}`);
  const linkCount = Math.min(4, (config.links || []).length);
  for (let i = 1; i <= linkCount; i++) bases.push(`link-${i}`);
  bases.push('footer');
  return bases;
}

function validateXmlBalance(svgText) {
  // Strip XML declaration, comments, and CDATA before checking tag balance
  const stripped = svgText
    .replace(/<\?xml[\s\S]*?\?>/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Ensure no raw unescaped & outside entities in XML body
  const badAmp = stripped.match(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g);
  if (badAmp) {
    return `Unescaped '&' outside CDATA: ${badAmp.join(', ')}`;
  }

  const tagRegex = /<\/?([a-zA-Z0-9:_-]+)(?:\s[^<>]*?)?\s*(\/?)>/g;
  const stack = [];
  let match;
  while ((match = tagRegex.exec(stripped)) !== null) {
    const full = match[0];
    const tag = match[1];
    const selfClosing = match[2] === '/';
    const isClosing = full.startsWith('</');

    if (selfClosing) continue;
    if (isClosing) {
      if (stack.length === 0 || stack[stack.length - 1] !== tag) {
        return `Mismatched closing tag </${tag}> (expected </${stack[stack.length - 1] || 'EOF'}>)`;
      }
      stack.pop();
    } else {
      stack.push(tag);
    }
  }

  if (stack.length > 0) {
    return `Unclosed tags: ${stack.join(', ')}`;
  }
  return null;
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const files = await fs.readdir(CARDS_DIR);
  const expectedBases = getExpectedBases(config);
  const expectedFiles = expectedBases.flatMap((b) => [`${b}-light.svg`, `${b}-dark.svg`]);

  const errors = [];
  for (const name of expectedFiles) {
    if (!files.includes(name)) {
      errors.push(`Missing card file: ${name}`);
      continue;
    }
    const content = await fs.readFile(path.join(CARDS_DIR, name), 'utf8');
    if (!content.includes('<svg ') || !content.includes('xmlns="http://www.w3.org/2000/svg"')) {
      errors.push(`${name}: missing <svg> root or xmlns`);
    }
    if (/<script\b/i.test(content)) {
      errors.push(`${name}: contains forbidden <script> tag`);
    }
    const contentWithoutXmlns = content.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
    if (/https?:\/\//i.test(contentWithoutXmlns)) {
      errors.push(`${name}: contains external http(s) URL`);
    }
    if (!content.includes('data:font/woff2;base64,')) {
      errors.push(`${name}: missing subsetted base64 JetBrains Mono font`);
    }
    if (!content.includes('prefers-reduced-motion')) {
      errors.push(`${name}: missing prefers-reduced-motion fallback`);
    }
    const xmlErr = validateXmlBalance(content);
    if (xmlErr) {
      errors.push(`${name}: ${xmlErr}`);
    }
  }

  if (errors.length > 0) {
    console.error('SVG validation failed:');
    for (const err of errors) console.error(` - ${err}`);
    process.exit(1);
  }

  console.log(`Validated ${expectedFiles.length} SVG cards: all XML well-formed, self-contained, and compliant.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
