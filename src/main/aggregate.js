// Turns a day of raw samples into stats: time per category/app, longest focus
// streak, context switches, hourly timeline.
// Categories are recomputed from the CURRENT rules (not the ones stored at
// sample time), so re-categorizing an app updates the whole day instantly.
const { categorize, domainOf } = require('./categorize');
const classifier = require('./classifier');

function liveCat(s, config) {
  let cat = categorize(s, config);
  if (!(config.domains || {})['youtube.com']) {
    const judged = classifier.lookup(s);
    if (judged) cat = judged;
  }
  return cat;
}

const MAX_GAP_FACTOR = 3; // a gap > 3x the poll interval means we weren't watching

function aggregateDay(samples, config) {
  const interval = config.pollIntervalSec;
  const stats = {
    totalSec: 0,
    byCategory: { work: 0, distraction: 0, neutral: 0 },
    byApp: {},            // app -> { sec, category tallies, topTitles }
    hourly: Array.from({ length: 24 }, () => ({ work: 0, distraction: 0, neutral: 0 })),
    contextSwitches: 0,
    longestWorkStreakSec: 0,
    longestDistractionSec: 0,
    firstActivity: null,
    lastActivity: null,
    idleSec: 0,
  };

  let prev = null;
  let workRun = 0, distractionRun = 0;

  for (const s of samples) {
    const credit = prev && (s.t - prev.t) <= interval * MAX_GAP_FACTOR * 1000
      ? Math.round((s.t - prev.t) / 1000)
      : interval;

    if (s.idle) {
      stats.idleSec += credit;
      workRun = 0; distractionRun = 0;
      prev = s;
      continue;
    }

    const cat = liveCat(s, config);
    stats.totalSec += credit;
    stats.byCategory[cat] += credit;

    const hour = new Date(s.t).getHours();
    stats.hourly[hour][cat] += credit;

    const appKey = s.app || 'Unknown';
    if (!stats.byApp[appKey]) {
      stats.byApp[appKey] = { sec: 0, cats: { work: 0, distraction: 0, neutral: 0 }, titles: {} };
    }
    const a = stats.byApp[appKey];
    a.sec += credit;
    a.cats[cat] += credit;
    const titleKey = s.url ? (domainOf(s.url) || s.title) : (s.title || '');
    if (titleKey) {
      a.titles[titleKey] = (a.titles[titleKey] || 0) + credit;
      (a._titleCats = a._titleCats || {})[titleKey] = cat;
    }

    if (prev && !prev.idle && prev.app !== s.app) stats.contextSwitches++;

    workRun = cat === 'work' ? workRun + credit : 0;
    distractionRun = cat === 'distraction' ? distractionRun + credit : 0;
    stats.longestWorkStreakSec = Math.max(stats.longestWorkStreakSec, workRun);
    stats.longestDistractionSec = Math.max(stats.longestDistractionSec, distractionRun);

    if (!stats.firstActivity) stats.firstActivity = s.t;
    stats.lastActivity = s.t;
    prev = s;
  }

  // Keep each app's top 25 pages/titles (with per-title category for the
  // dashboard drill-down) and tag the app's dominant category.
  for (const a of Object.values(stats.byApp)) {
    a.titles = Object.fromEntries(
      Object.entries(a.titles).sort((x, y) => y[1] - x[1]).slice(0, 25)
        .map(([k, sec]) => [k, { sec, cat: (a._titleCats || {})[k] || 'neutral' }])
    );
    delete a._titleCats;
    a.category = Object.entries(a.cats).sort((x, y) => y[1] - x[1])[0][0];
  }

  return stats;
}

function topApps(stats, n = 8) {
  return Object.entries(stats.byApp)
    .sort((a, b) => b[1].sec - a[1].sec)
    .slice(0, n)
    .map(([app, a]) => ({ app, sec: a.sec, category: a.category, titles: a.titles }));
}

function fmtDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

module.exports = { aggregateDay, topApps, fmtDuration };
