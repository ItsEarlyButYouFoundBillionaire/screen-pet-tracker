// End-of-day & weekly recaps. Uses the Claude Code CLI (`claude -p`) when
// available for a personality-filled coaching recap; falls back to a local
// template otherwise. Only aggregated stats are sent — never raw logs.
const { execFile } = require('child_process');
const store = require('./store');
const { aggregateDay, topApps, fmtDuration } = require('./aggregate');

function buildDayPayload(key, config) {
  const stats = aggregateDay(store.readDay(key), config);
  return {
    date: key,
    totalActive: fmtDuration(stats.totalSec),
    work: fmtDuration(stats.byCategory.work),
    distraction: fmtDuration(stats.byCategory.distraction),
    neutral: fmtDuration(stats.byCategory.neutral),
    longestFocusStreak: fmtDuration(stats.longestWorkStreakSec),
    longestDistractionBinge: fmtDuration(stats.longestDistractionSec),
    contextSwitches: stats.contextSwitches,
    topApps: topApps(stats).map(a => ({
      app: a.app, time: fmtDuration(a.sec), category: a.category,
      top: Object.keys(a.titles).slice(0, 3),
    })),
    hourlyWork: stats.hourly.map((h, i) => ({ hour: i, workMin: Math.round(h.work / 60), distractionMin: Math.round(h.distraction / 60) }))
      .filter(h => h.workMin > 0 || h.distractionMin > 0),
    _stats: stats,
  };
}

function runClaude(prompt, timeoutMs = 90000) {
  return new Promise((resolve) => {
    const child = execFile('claude', ['-p', prompt], {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, PATH: process.env.PATH + ':/usr/local/bin:/opt/homebrew/bin:' + process.env.HOME + '/.local/bin' },
    }, (err, stdout) => {
      if (err || !stdout || !stdout.trim()) resolve(null);
      else resolve(stdout.trim());
    });
    child.on('error', () => resolve(null));
  });
}

const PERSONA = `You are LEO, a majestic golden lion who lives on a trader-turned-builder's screen and coaches them toward trillionaire-level discipline. Voice: regal, warm, a little savage when deserved, zero corporate fluff. You speak directly to them ("you"). Use at most 2 emoji. Never invent data not provided.`;

async function generateDaily(key, config, extra = {}) {
  const p = buildDayPayload(key, config);
  const statsForUi = summarize(p);

  const prompt = `${PERSONA}

Here is today's (${key}) screen-time data as JSON:
${JSON.stringify({ ...p, _stats: undefined, ...extra }, null, 1)}

Write the end-of-day recap in EXACTLY this format (markdown, keep it under 220 words):
1. One punchy opening line judging the day overall (reference the strongest number).
2. "**Where the hours went:**" then 3-4 short bullet lines with the real numbers.
3. "**The pattern I noticed:**" one sharp insight from the hourly data or context switches (e.g. when their focus peaks/dies, a switching problem, a specific time sink).
4. "**Tomorrow's one move:**" a single, concrete, small instruction for tomorrow.`;

  let text = await runClaude(prompt);
  if (!text) text = fallbackDaily(p);
  store.saveRecap(key, 'daily', text, statsForUi);
  return { key, kind: 'daily', text, stats: statsForUi };
}

async function generateWeekly(endKey, config) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(endKey); d.setDate(d.getDate() - i);
    const k = store.dayKey(d);
    const p = buildDayPayload(k, config);
    if (p._stats.totalSec > 0) days.push({ ...p, _stats: undefined });
  }
  if (!days.length) return null;

  const prompt = `${PERSONA}

Here are the last ${days.length} days of screen-time data:
${JSON.stringify(days, null, 1)}

Write the WEEKLY REPORT (markdown, under 260 words):
1. One-line verdict on the week.
2. "**The numbers:**" total work hours, best day, worst day, total distraction.
3. "**Your patterns:**" 2-3 trends across days (best hours, worst weekday, recurring time sinks).
4. "**Next week's campaign:**" 2 specific, measurable targets based on the data.`;

  let text = await runClaude(prompt, 120000);
  if (!text) text = fallbackWeekly(days);
  store.saveRecap(endKey, 'weekly', text, { days: days.length });
  return { key: endKey, kind: 'weekly', text };
}

function summarize(p) {
  return {
    work: p.work, distraction: p.distraction, totalActive: p.totalActive,
    longestFocusStreak: p.longestFocusStreak, contextSwitches: p.contextSwitches,
    topApps: p.topApps.slice(0, 5),
  };
}

function fallbackDaily(p) {
  const apps = p.topApps.slice(0, 4).map(a => `- **${a.app}** — ${a.time} (${a.category})`).join('\n');
  return `A day in the books: **${p.work}** of real work against **${p.distraction}** of distraction.

**Where the hours went:**
${apps}

**The pattern I noticed:** ${p.contextSwitches} context switches today. Longest unbroken focus: **${p.longestFocusStreak}**.

**Tomorrow's one move:** Beat today's focus streak by 10 minutes. That's it. That's the move.

*(Offline recap — Claude CLI wasn't reachable, numbers are still exact.)*`;
}

function fallbackWeekly(days) {
  const rows = days.map(d => `- **${d.date}** — work ${d.work}, distraction ${d.distraction}`).join('\n');
  return `**The week:**\n${rows}\n\n*(Offline weekly report — Claude CLI wasn't reachable.)*`;
}

module.exports = { generateDaily, generateWeekly, buildDayPayload };
