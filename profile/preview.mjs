import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const README_PATH = path.join(ROOT_DIR, 'README.md');
const PORT = Number(process.env.PORT) || 4173;

function buildPreviewHtml(readmeRaw) {
  const darkReadme = readmeRaw
    .replace(/<picture>[\s\S]*?<source[^>]*prefers-color-scheme:\s*dark[^>]*srcset="([^"]+)"[^>]*>[\s\S]*?<img([^>]*)>[\s\S]*?<\/picture>/g, (_, darkSrc, imgAttrs) => {
      const cleaned = imgAttrs.replace(/src="[^"]*"/, `src="/${darkSrc}"`);
      return `<img ${cleaned}>`;
    });

  const lightReadme = readmeRaw
    .replace(/<picture>[\s\S]*?<source[^>]*prefers-color-scheme:\s*light[^>]*srcset="([^"]+)"[^>]*>[\s\S]*?<img([^>]*)>[\s\S]*?<\/picture>/g, (_, lightSrc, imgAttrs) => {
      const cleaned = imgAttrs.replace(/src="[^"]*"/, `src="/${lightSrc}"`);
      return `<img ${cleaned}>`;
    });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GitHub Profile README Preview — Scarlet7153</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      background: #090c10;
      color: #e6edf3;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 24px;
      background: rgba(13, 17, 23, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid #30363d;
    }
    .toolbar h1 {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
    }
    .controls {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .btn {
      cursor: pointer;
      border: 1px solid #30363d;
      background: #21262d;
      color: #e6edf3;
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 500;
    }
    .btn.active {
      background: #da3633;
      border-color: #f85149;
      color: #fff;
    }
    .stage {
      padding: 28px 20px 60px;
      display: grid;
      gap: 28px;
      justify-items: center;
    }
    .stage.both {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 896px), 1fr));
      justify-items: stretch;
      max-width: 1840px;
      margin: 0 auto;
    }
    .pane {
      width: 100%;
      max-width: 930px;
      margin: 0 auto;
      border-radius: 12px;
      padding: 16px;
      border: 1px solid #30363d;
    }
    .pane.dark {
      background: #0d1117;
      color: #e6edf3;
    }
    .pane.light {
      background: #ffffff;
      color: #1f2328;
      border-color: #d0d7de;
    }
    .pane-label {
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      margin-bottom: 12px;
      opacity: 0.72;
    }
    .github-readme {
      max-width: 896px;
      margin: 0 auto;
      line-height: 1.5;
    }
    .github-readme p {
      margin: 0 0 10px 0;
    }
    .github-readme img {
      vertical-align: middle;
      height: auto;
      max-width: 100%;
    }
    .github-readme a {
      text-decoration: none;
    }
    .hidden {
      display: none !important;
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <h1>Scarlet7153 — GitHub Profile README Preview (GitHub 896px width)</h1>
    <div class="controls">
      <button class="btn active" data-mode="both">Light + Dark</button>
      <button class="btn" data-mode="dark">Dark only</button>
      <button class="btn" data-mode="light">Light only</button>
    </div>
  </div>
  <main id="stage" class="stage both">
    <section id="pane-dark" class="pane dark">
      <div class="pane-label">GitHub Dark Mode (#0d1117)</div>
      <div class="github-readme">${darkReadme}</div>
    </section>
    <section id="pane-light" class="pane light">
      <div class="pane-label">GitHub Light Mode (#ffffff)</div>
      <div class="github-readme">${lightReadme}</div>
    </section>
  </main>
  <script>
    const stage = document.getElementById('stage');
    const darkPane = document.getElementById('pane-dark');
    const lightPane = document.getElementById('pane-light');
    document.querySelectorAll('.btn[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.btn[data-mode]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.dataset.mode;
        stage.classList.toggle('both', mode === 'both');
        darkPane.classList.toggle('hidden', mode === 'light');
        lightPane.classList.toggle('hidden', mode === 'dark');
      });
    });
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/' || pathname === '/index.html') {
      const readmeRaw = await fs.readFile(README_PATH, 'utf8');
      const html = buildPreviewHtml(readmeRaw);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }

    const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
    const filePath = path.join(ROOT_DIR, safeRel);
    if (!filePath.startsWith(ROOT_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === '.svg'
        ? 'image/svg+xml; charset=utf-8'
        : ext === '.json'
          ? 'application/json'
          : ext === '.png'
            ? 'image/png'
            : ext === '.jpg' || ext === '.jpeg'
              ? 'image/jpeg'
              : 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
    res.end(data);
  } catch (err) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Not found: ${err.message}`);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://127.0.0.1:${PORT}/`);
});
