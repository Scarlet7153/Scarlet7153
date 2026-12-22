/**
 * Deterministic sample GitHub dataset used strictly when profile/data/github.json
 * has not been generated yet (e.g., before the first Actions run with GITHUB_TOKEN).
 */
export function buildSampleGithubData(username) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  // Align end date to today and build 53 weeks (371 days) ending on the Saturday of today's week
  const dayOfWeek = today.getUTCDay(); // 0 = Sun .. 6 = Sat
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - (52 * 7 + dayOfWeek));

  const weeks = [];
  let cursor = new Date(start);
  let totalContributions = 0;

  // Deterministic PRNG for reproducible sample calendar with an explicit 19-day streak
  let seed = 7153;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let w = 0; w < 53; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      const dateStr = cursor.toISOString().slice(0, 10);
      if (cursor > today) {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        continue;
      }

      const dayIndex = w * 7 + d;
      let count = 0;
      // Inject a clean 19-day longest streak around weeks 30..32
      if (dayIndex >= 210 && dayIndex <= 228) {
        count = 3 + Math.floor(nextRand() * 6);
      } else if (dayIndex >= 352 && cursor <= today) {
        // Recent sample activity streak
        count = 2 + Math.floor(nextRand() * 4);
      } else {
        const r = nextRand();
        if (r > 0.78) count = 5 + Math.floor(nextRand() * 5);
        else if (r > 0.52) count = 2 + Math.floor(nextRand() * 3);
        else if (r > 0.36) count = 1;
      }

      const level =
        count === 0
          ? 'NONE'
          : count === 1
            ? 'FIRST_QUARTILE'
            : count <= 3
              ? 'SECOND_QUARTILE'
              : count <= 6
                ? 'THIRD_QUARTILE'
                : 'FOURTH_QUARTILE';

      totalContributions += count;
      contributionDays.push({
        date: dateStr,
        contributionCount: count,
        contributionLevel: level,
      });

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (contributionDays.length > 0) {
      weeks.push({ contributionDays });
    }
  }

  return {
    isSample: true,
    username,
    stats: {
      commits: 412,
      pullRequests: 38,
      issues: 19,
      stars: 24,
      repos: 13,
      followers: 12,
    },
    languages: [
      { name: 'TypeScript', size: 420000, color: '#3178C6', percentage: 42 },
      { name: 'Java', size: 240000, color: '#B07219', percentage: 24 },
      { name: 'JavaScript', size: 170000, color: '#F1E05A', percentage: 17 },
      { name: 'C#', size: 110000, color: '#178600', percentage: 11 },
      { name: 'Dart', size: 60000, color: '#00B4AB', percentage: 6 },
    ],
    calendar: {
      totalContributions,
      weeks,
    },
  };
}
