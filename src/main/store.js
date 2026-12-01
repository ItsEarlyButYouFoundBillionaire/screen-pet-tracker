// Local data store for LEO. Everything lives in ~/.leo — nothing leaves the machine.
const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_DIR = path.join(os.homedir(), '.leo');
const RECAP_DIR = path.join(DATA_DIR, 'recaps');

for (const d of [DATA_DIR, RECAP_DIR]) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}

function dayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function eventsFile(key) {
  return path.join(DATA_DIR, `events-${key}.jsonl`);
}

function appendSample(sample) {
  fs.appendFileSync(eventsFile(dayKey()), JSON.stringify(sample) + '\n');
}

function readDay(key = dayKey()) {
  const file = eventsFile(key);
  if (!fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip corrupt line */ }
  }
  return out;
}

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')); }
  catch { return fallback; }
}

function writeJSON(file, obj) {
  const p = path.join(DATA_DIR, file);
  fs.writeFileSync(p + '.tmp', JSON.stringify(obj, null, 2));
  fs.renameSync(p + '.tmp', p);
}

const DEFAULT_CONFIG = {
  pollIntervalSec: 5,
  idleAfterSec: 120,
  distractionReminderMin: 20,
  reminderRepeatMin: 10,
  recapHour: 21,          // 9pm daily recap
  weeklyReportDay: 0,     // Sunday
  focusMin: 25,
  breakMin: 5,
  petCorner: 'bottom-right',
  petSize: 'small',       // small | medium | large
  apps: {},               // user overrides: { "AppName": "work"|"distraction"|"neutral" }
  domains: {},            // user overrides: { "youtube.com": "distraction" }
  workHoursStart: 8,
  workHoursEnd: 23,
};

function getConfig() {
  return { ...DEFAULT_CONFIG, ...readJSON('config.json', {}) };
}
function saveConfig(patch) {
  const next = { ...getConfig(), ...patch };
  writeJSON('config.json', next);
  return next;
}

const DEFAULT_STATE = {
  gold: 0,                // lifetime coins (1 coin ≈ 1 productive minute)
  level: 1,
  streakDays: 0,          // consecutive days hitting the daily work goal
  lastStreakDay: null,
  bestFocusStreakSec: 0,  // longest continuous work block ever
  dailyGoalMin: 180,      // 3h productive = streak day
  focusSessionsCompleted: 0,
  records: {},            // dayKey -> { workSec, goldEarned }
};

function getState() {
  return { ...DEFAULT_STATE, ...readJSON('state.json', {}) };
}
function saveState(state) {
  writeJSON('state.json', state);
  return state;
}

function saveRecap(key, kind, text, stats) {
  fs.writeFileSync(
    path.join(RECAP_DIR, `${kind}-${key}.json`),
    JSON.stringify({ key, kind, text, stats, createdAt: new Date().toISOString() }, null, 2)
  );
}

function readRecap(key, kind = 'daily') {
  try {
    return JSON.parse(fs.readFileSync(path.join(RECAP_DIR, `${kind}-${key}.json`), 'utf8'));
  } catch { return null; }
}

function listDays() {
  return fs.readdirSync(DATA_DIR)
    .filter(f => f.startsWith('events-') && f.endsWith('.jsonl'))
    .map(f => f.slice(7, 17))
    .sort();
}

module.exports = {
  DATA_DIR, dayKey, appendSample, readDay, listDays,
  getConfig, saveConfig, getState, saveState,
  saveRecap, readRecap, readJSON, writeJSON,
};
