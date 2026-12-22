import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAvatarGrid } from './lib/avatar.mjs';
import { buildSampleGithubData } from './lib/sample-data.mjs';
import {
  renderAboutCard,
  renderFooterCard,
  renderHeaderCard,
  renderLanguagesCard,
  renderLinkCard,
  renderProjectCard,
  renderProjectsHeadingCard,
  renderStackCard,
  renderStatsCard,
  renderStreakCard,
} from './lib/cards.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const FONTS_DIR = path.join(__dirname, 'fonts');
const README_PATH = path.join(ROOT_DIR, 'README.md');

function pictureTag(cardBase, widthAttr, alt) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${cardBase}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="profile/cards/${cardBase}-light.svg"><img src="profile/cards/${cardBase}-dark.svg" width="${widthAttr}" alt="${alt}"></picture>`;
}

function linkedPictureTag(url, cardBase, widthAttr, alt) {
  return `<a href="${url}">${pictureTag(cardBase, widthAttr, alt)}</a>`;
}

function buildReadme(config) {
  const hasAbout = Array.isArray(config.about) && config.about.length > 0;
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  const projectRow1 = projects
    .slice(0, 2)
    .map((p, idx) =>
      linkedPictureTag(p.url, `project-${idx + 1}`, '49%', `${p.name}: ${p.description}`)
    )
    .join(' ');

  const projectRow2 = projects
    .slice(2, 4)
    .map((p, idx) =>
      linkedPictureTag(p.url, `project-${idx + 3}`, '49%', `${p.name}: ${p.description}`)
    )
    .join(' ');

  const linksRow = links
    .map((l, idx) =>
      linkedPictureTag(l.url, `link-${idx + 1}`, '23%', `${l.label} ${l.handle || ''}`.trim())
    )
    .join(' ');

  const sections = [
    `<p>${pictureTag('header', '100%', `${config.header.name} — ${config.header.role}`)}</p>`,
    ...(hasAbout ? [`<p>${pictureTag('about', '100%', 'About me git log')}</p>`] : []),
    `<p>${pictureTag('stack', '100%', 'Tech stack')}</p>`,
    `<p>${pictureTag('stats', '49%', 'GitHub stats')} ${pictureTag('languages', '49%', 'Most used languages')}</p>`,
    `<p>${pictureTag('streak', '100%', 'GitHub contribution streak')}</p>`,
    `<p>${pictureTag('projects-heading', '100%', 'Projects')}</p>`,
    `<p>${projectRow1}</p>`,
    `<p>${projectRow2}</p>`,
    `<p>${linksRow}</p>`,
    `<p>${pictureTag('footer', '100%', 'git push origin main — Everything up-to-date')}</p>`,
  ];

  return `<div align="center">\n\n${sections.join('\n\n')}\n\n</div>\n`;
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));

  let githubData = null;
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    githubData = JSON.parse(raw);
    githubData.isSample = false;
    console.log('Loaded real GitHub data from profile/data/github.json');
  } catch {
    githubData = buildSampleGithubData(config.username);
    console.log('No profile/data/github.json found; rendering with sample data.');
  }

  const avatarPath = path.resolve(ROOT_DIR, config.header.avatar || 'profile/avatar.jpg');
  const avatarGrid = await buildAvatarGrid(avatarPath, config.header.avatarCrop || {});

  await fs.mkdir(CARDS_DIR, { recursive: true });
  const hasAbout = Array.isArray(config.about) && config.about.length > 0;
  if (!hasAbout) {
    await Promise.all([
      fs.rm(path.join(CARDS_DIR, 'about-light.svg'), { force: true }),
      fs.rm(path.join(CARDS_DIR, 'about-dark.svg'), { force: true }),
    ]);
  }

  const jobs = [];
  for (const mode of ['light', 'dark']) {
    const palette = config.colors?.[mode];
    if (!palette) throw new Error(`Missing colors.${mode} in profile/config.json`);

    jobs.push({
      name: `header-${mode}.svg`,
      promise: renderHeaderCard({ config, avatarGrid, mode, palette, fontsDir: FONTS_DIR }),
    });
    if (hasAbout) {
      jobs.push({
        name: `about-${mode}.svg`,
        promise: renderAboutCard({ config, mode, palette, fontsDir: FONTS_DIR }),
      });
    }
    jobs.push({
      name: `stack-${mode}.svg`,
      promise: renderStackCard({ config, mode, palette, fontsDir: FONTS_DIR }),
    });
    jobs.push({
      name: `stats-${mode}.svg`,
      promise: renderStatsCard({ data: githubData, mode, palette, fontsDir: FONTS_DIR }),
    });
    jobs.push({
      name: `languages-${mode}.svg`,
      promise: renderLanguagesCard({ data: githubData, mode, palette, fontsDir: FONTS_DIR }),
    });
    jobs.push({
      name: `streak-${mode}.svg`,
      promise: renderStreakCard({ data: githubData, mode, palette, fontsDir: FONTS_DIR }),
    });
    jobs.push({
      name: `projects-heading-${mode}.svg`,
      promise: renderProjectsHeadingCard({ palette, fontsDir: FONTS_DIR }),
    });

    (config.projects || []).slice(0, 4).forEach((project, idx) => {
      jobs.push({
        name: `project-${idx + 1}-${mode}.svg`,
        promise: renderProjectCard({ project, index: idx, palette, fontsDir: FONTS_DIR }),
      });
    });

    (config.links || []).slice(0, 4).forEach((link, idx) => {
      jobs.push({
        name: `link-${idx + 1}-${mode}.svg`,
        promise: renderLinkCard({ link, index: idx, palette, fontsDir: FONTS_DIR }),
      });
    });

    jobs.push({
      name: `footer-${mode}.svg`,
      promise: renderFooterCard({ palette, fontsDir: FONTS_DIR }),
    });
  }

  const results = await Promise.all(
    jobs.map(async (job) => ({ name: job.name, svg: await job.promise }))
  );

  await Promise.all(
    results.map(({ name, svg }) => fs.writeFile(path.join(CARDS_DIR, name), svg, 'utf8'))
  );

  const readmeContent = buildReadme(config);
  await fs.writeFile(README_PATH, readmeContent, 'utf8');

  console.log(`Rendered ${results.length} SVG cards into profile/cards/ and updated README.md`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
