// Claude-powered micro-classifier for ambiguous YouTube video titles.
// Each distinct title is judged once via `claude -p` and cached forever in
// ~/.leo/titlecache.json. Only the video title is sent — nothing else.
const { execFile } = require('child_process');
const store = require('./store');
const { isYouTube, youtubeVideoKey } = require('./categorize');

let cache = store.readJSON('titlecache.json', {});
const queue = [];
const queued = new Set();
let inflight = false;
let classifiedToday = 0;
const DAILY_CAP = 60; // safety valve

/** Returns a cached category for this sample's video, or null. */
function lookup(sample) {
  if (!isYouTube(sample)) return null;
  const k = youtubeVideoKey(sample.title);
  return (k && cache[k]) || null;
}

/** Queues an unclassified YouTube title for background judgment. */
function maybeClassify(sample) {
  if (!isYouTube(sample)) return;
  const k = youtubeVideoKey(sample.title);
  if (!k || k.length < 4 || cache[k] || queued.has(k)) return;
  if (classifiedToday >= DAILY_CAP) return;
  queued.add(k);
  queue.push(k);
  pump();
}

function pump() {
  if (inflight || !queue.length) return;
  inflight = true;
  const title = queue.shift();
  const prompt = `You classify YouTube video titles for a software developer's productivity tracker. Title: "${title.replace(/"/g, "'")}"
Is watching this most likely WORK (programming/tech tutorials, courses, lectures, career, business/finance education, tools, science/engineering learning) or DISTRACTION (entertainment, music videos, vlogs, gaming, memes, reactions, movies, shows, sports)?
Reply with exactly one word: work or distraction`;
  execFile('claude', ['-p', prompt], {
    timeout: 45000,
    env: { ...process.env, PATH: process.env.PATH + ':/usr/local/bin:/opt/homebrew/bin:' + process.env.HOME + '/.local/bin' },
  }, (err, stdout) => {
    inflight = false;
    const ans = (stdout || '').trim().toLowerCase();
    if (!err && (ans === 'work' || ans === 'distraction')) {
      cache[title] = ans;
      classifiedToday++;
      store.writeJSON('titlecache.json', cache);
    } else {
      queued.delete(title); // allow a retry later
    }
    setTimeout(pump, 2000);
  });
}

function resetDaily() { classifiedToday = 0; }

module.exports = { lookup, maybeClassify, resetDaily };
