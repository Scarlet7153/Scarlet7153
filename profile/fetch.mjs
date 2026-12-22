import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUTPUT_PATH = path.join(__dirname, 'data', 'github.json');
const GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';

async function graphqlRequest(token, query, variables = {}) {
  const res = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'scarlet7153-profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body}`);
  }

  const json = await res.json();
  if (json.errors && json.errors.length > 0) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
  }
  return json.data;
}

const OVERVIEW_QUERY = `
  query ProfileOverview($login: String!) {
    user(login: $login) {
      login
      followers {
        totalCount
      }
      allRepositories: repositories(ownerAffiliations: OWNER) {
        totalCount
      }
      repositories(
        first: 100
        ownerAffiliations: OWNER
        isFork: false
        orderBy: { field: STARGAZERS, direction: DESC }
      ) {
        totalCount
        nodes {
          name
          stargazerCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
      pullRequests {
        totalCount
      }
      issues {
        totalCount
      }
      contributionsCollection {
        contributionYears
        totalCommitContributions
        restrictedContributionsCount
        totalPullRequestContributions
        totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              contributionLevel
            }
          }
        }
      }
    }
  }
`;

async function fetchYearlyCommitTotals(token, login, years) {
  if (!Array.isArray(years) || years.length === 0) return null;

  const aliases = years.map((year) => {
    const from = `${year}-01-01T00:00:00Z`;
    const to = `${year}-12-31T23:59:59Z`;
    return `
      y${year}: contributionsCollection(from: "${from}", to: "${to}") {
        totalCommitContributions
        restrictedContributionsCount
      }
    `;
  });

  const query = `
    query YearlyCommits($login: String!) {
      user(login: $login) {
        ${aliases.join('\n')}
      }
    }
  `;

  const data = await graphqlRequest(token, query, { login });
  const user = data?.user;
  if (!user) return null;

  let totalCommits = 0;
  for (const year of years) {
    const col = user[`y${year}`];
    if (col) {
      totalCommits += (col.totalCommitContributions || 0) + (col.restrictedContributionsCount || 0);
    }
  }
  return totalCommits;
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('GITHUB_TOKEN is not set. Skipping GitHub GraphQL fetch; renderer will use sample data.');
    process.exit(0);
  }

  const configRaw = await fs.readFile(CONFIG_PATH, 'utf8');
  const config = JSON.parse(configRaw);
  const login = config.username;
  if (!login) {
    throw new Error('Missing "username" in profile/config.json');
  }

  console.log(`Fetching GitHub GraphQL data for "${login}"...`);
  const data = await graphqlRequest(token, OVERVIEW_QUERY, { login });
  const user = data?.user;
  if (!user) {
    throw new Error(`User "${login}" not found via GitHub GraphQL API`);
  }

  const repoNodes = user.repositories?.nodes ?? [];
  const totalStars = repoNodes.reduce((sum, repo) => sum + (repo.stargazerCount || 0), 0);

  const excludeRepos = new Set(
    (config.excludeRepos || [])
      .map((r) => String(r).trim().toLowerCase())
      .filter(Boolean)
  );
  const excludeLanguages = new Set(
    (config.excludeLanguages || [])
      .map((l) => String(l).trim().toLowerCase())
      .filter(Boolean)
  );

  const langMap = new Map();
  for (const repo of repoNodes) {
    const repoName = String(repo.name || '').trim().toLowerCase();
    const repoFull = `${login}/${repo.name || ''}`.trim().toLowerCase();
    if (excludeRepos.has(repoName) || excludeRepos.has(repoFull)) continue;

    for (const edge of repo.languages?.edges ?? []) {
      const name = edge.node?.name;
      const size = edge.size || 0;
      if (!name || size <= 0) continue;
      if (excludeLanguages.has(name.toLowerCase())) continue;
      const prev = langMap.get(name) || { name, size: 0, color: edge.node?.color || '#888888' };
      prev.size += size;
      langMap.set(name, prev);
    }
  }

  const languages = [...langMap.values()].sort((a, b) => b.size - a.size);
  const totalLanguageBytes = languages.reduce((sum, item) => sum + item.size, 0);

  const cc = user.contributionsCollection;
  let totalCommits = (cc.totalCommitContributions || 0) + (cc.restrictedContributionsCount || 0);
  const years = cc.contributionYears ?? [];
  if (years.length > 0) {
    const lifetimeCommits = await fetchYearlyCommitTotals(token, login, years);
    if (typeof lifetimeCommits === 'number' && lifetimeCommits >= totalCommits) {
      totalCommits = lifetimeCommits;
    }
  }

  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    stats: {
      commits: totalCommits,
      pullRequests: user.pullRequests?.totalCount ?? cc.totalPullRequestContributions ?? 0,
      issues: user.issues?.totalCount ?? cc.totalIssueContributions ?? 0,
      stars: totalStars,
      repos: user.allRepositories?.totalCount ?? user.repositories?.totalCount ?? 0,
      followers: user.followers?.totalCount ?? 0,
    },
    languages: languages.map((lang) => ({
      name: lang.name,
      size: lang.size,
      color: lang.color,
      percentage: totalLanguageBytes > 0 ? (lang.size / totalLanguageBytes) * 100 : 0,
    })),
    calendar: cc.contributionCalendar,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`Saved GitHub data to ${path.relative(ROOT_DIR, OUTPUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
