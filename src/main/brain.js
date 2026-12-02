// LEO's brain: samples activity, derives the lion's mood, mints gold,
// tracks streaks/levels, fires distraction reminders, runs the focus timer.
const { EventEmitter } = require('events');
const fs = require('fs');
const store = require('./store');
const { categorize } = require('./categorize');
const classifier = require('./classifier');
const { aggregateDay, fmtDuration } = require('./aggregate');

const LEVELS = [0, 500, 1500, 3500, 7000, 12000, 20000, 32000]; // gold needed per level
const CELEBRATE_MS = 6000;

class Brain extends EventEmitter {
  constructor({ getIdleSec, getActiveWindow }) {
    super();
    this.getIdleSec = getIdleSec;
    this.getActiveWindow = getActiveWindow;
    this.config = store.getConfig();
    this.state = store.getState();
    this.paused = false;

    this.day = store.dayKey();
    this.mood = 'neutral';
    this.workRunSec = 0;
    this.distractionRunSec = 0;
    this.lastWorkContext = null;     // { app, title, t } — what to call them back to
    this.lastReminderAt = 0;
    this.workSecSinceGold = 0;
    this.celebrateUntil = 0;
    this.trackingError = null;

    // Focus timer
    this.focus = null; // { phase: 'focus'|'break', endsAt, totalSec, distractedSec }

    // Rebuild today's counters so a restart doesn't lose progress.
    const todayStats = aggregateDay(store.readDay(this.day), this.config);
    this.todayWorkSec = todayStats.byCategory.work;
    this.todayDistractionSec = todayStats.byCategory.distraction;
    this.todayGold = Math.floor(this.todayWorkSec / 60);
    this.bestWorkStreakToday = todayStats.longestWorkStreakSec;
  }

  start() {
    this.timer = setInterval(() => this.tick().catch(err => {
      this.trackingError = String(err && err.message || err);
    }), this.config.pollIntervalSec * 1000);
    this.clock = setInterval(() => this.tickClock(), 1000);
    // Live-reload config when edited externally (leoctl, hand-editing).
    try {
      this.watcher = fs.watch(store.DATA_DIR, (_evt, file) => {
        if (file === 'config.json') {
          clearTimeout(this._cfgDebounce);
          this._cfgDebounce = setTimeout(() => { this.reloadConfig(); this.emit('configChanged'); }, 300);
        }
      });
    } catch { /* watching is best-effort */ }
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.clock);
    if (this.watcher) this.watcher.close();
  }

  setPaused(p) {
    this.paused = p;
    this.setMood(p ? 'neutral' : this.mood, true);
    this.emit('paused', p);
  }

  reloadConfig() {
    this.config = store.getConfig();
    // Re-judge today under the new rules so counters match the charts.
    const t = aggregateDay(store.readDay(this.day), this.config);
    this.todayWorkSec = t.byCategory.work;
    this.todayDistractionSec = t.byCategory.distraction;
    this.todayGold = Math.floor(this.todayWorkSec / 60);
    this.bestWorkStreakToday = t.longestWorkStreakSec;
    this.emit('gold', { total: this.state.gold, today: this.todayGold, level: this.state.level });
  }

  // ---- main sampling loop -------------------------------------------------

  async tick() {
    if (this.paused) return;
    const now = Date.now();
    this.rolloverIfNeeded();

    const idleSec = this.getIdleSec();
    const idle = idleSec >= this.config.idleAfterSec;

    let sample = { t: now, idle };
    if (!idle) {
      const win = await this.getActiveWindow();
      if (win) {
        // strip invisible bidi marks some apps (WhatsApp) embed in their name
        sample.app = (win.owner?.name || 'Unknown').replace(/[‎‏⁦-⁩‪-‮]/g, '').trim() || 'Unknown';
        if (sample.app === 'Electron') sample.app = 'LEO';
        sample.title = win.title || '';
        if (win.url) sample.url = win.url;
      } else {
        sample.app = 'Unknown';
      }
      sample.cat = categorize(sample, this.config);
      // Claude-judged YouTube titles override the default, unless the user
      // pinned youtube.com to a category themselves.
      if (!(this.config.domains || {})['youtube.com']) {
        const judged = classifier.lookup(sample);
        if (judged) sample.cat = judged;
        else classifier.maybeClassify(sample);
      }
      this.trackingError = null;
    }
    store.appendSample(sample);
    this.emit('sample', sample);

    const interval = this.config.pollIntervalSec;

    if (idle) {
      this.workRunSec = 0;
      this.distractionRunSec = 0;
      this.setMood('sleeping');
      return;
    }

    if (sample.cat === 'work') {
      this.workRunSec += interval;
      this.distractionRunSec = 0;
      this.lastWorkContext = { app: sample.app, title: sample.title, t: now };
      this.todayWorkSec += interval;
      this.workSecSinceGold += interval;
      while (this.workSecSinceGold >= 60) {
        this.workSecSinceGold -= 60;
        this.mintGold(1);
      }
      if (this.workRunSec > this.bestWorkStreakToday) {
        this.bestWorkStreakToday = this.workRunSec;
        if (this.workRunSec > (this.state.bestFocusStreakSec || 0) && this.workRunSec >= 30 * 60) {
          this.state.bestFocusStreakSec = this.workRunSec;
          store.saveState(this.state);
          this.celebrate(`NEW RECORD! ${fmtDuration(this.workRunSec)} of unbroken focus. The empire grows. 👑`);
        }
      }
    } else if (sample.cat === 'distraction') {
      this.distractionRunSec += interval;
      this.workRunSec = 0;
      this.todayDistractionSec += interval;
      this.maybeRemind(now, sample);
    } else {
      // neutral keeps runs alive but doesn't grow them
    }

    if (now < this.celebrateUntil) return; // let the celebration play out
    if (this.distractionRunSec >= 5 * 60) this.setMood('judging');
    else if (this.workRunSec >= 10 * 60) this.setMood('focused');
    else if (this.workRunSec >= 60) this.setMood('working');
    else this.setMood('neutral');
  }

  maybeRemind(now, sample) {
    const inFocus = this.focus && this.focus.phase === 'focus';
    const threshold = inFocus ? 60 : this.config.distractionReminderMin * 60;
    const repeat = (inFocus ? 3 : this.config.reminderRepeatMin) * 60 * 1000;
    if (this.distractionRunSec < threshold) return;
    if (now - this.lastReminderAt < repeat) return;
    this.lastReminderAt = now;

    const here = sample.app || 'that app';
    const mins = Math.round(this.distractionRunSec / 60);
    let text;
    if (inFocus) {
      text = `🦁 FOCUS SESSION IS LIVE and you're on ${here}. Back to work. Now.`;
    } else if (this.lastWorkContext) {
      const ctx = this.lastWorkContext.title
        ? `"${truncate(this.lastWorkContext.title, 50)}" in ${this.lastWorkContext.app}`
        : this.lastWorkContext.app;
      text = `🦁 ${mins} min on ${here}... You were working on ${ctx}. The empire doesn't build itself.`;
    } else {
      text = `🦁 ${mins} min on ${here}. Trillionaires aren't made here, bro.`;
    }
    this.setMood('judging', true);
    this.emit('reminder', { text, mins, app: here });
  }

  mintGold(n) {
    this.state.gold += n;
    this.todayGold += n;
    const newLevel = LEVELS.filter(g => this.state.gold >= g).length;
    const leveled = newLevel > this.state.level;
    this.state.level = Math.max(this.state.level, newLevel);
    store.saveState(this.state);
    this.emit('gold', { total: this.state.gold, today: this.todayGold, level: this.state.level });
    if (leveled) {
      this.celebrate(`LEVEL ${this.state.level}! Your lion grows mightier. 🦁👑`);
      this.emit('level', this.state.level);
    }
  }

  celebrate(text) {
    this.celebrateUntil = Date.now() + CELEBRATE_MS;
    this.setMood('celebrating', true);
    this.emit('celebrate', { text });
    setTimeout(() => { if (Date.now() >= this.celebrateUntil) this.setMood('neutral', true); }, CELEBRATE_MS + 100);
  }

  setMood(mood, force = false) {
    if (!force && Date.now() < this.celebrateUntil) return;
    if (mood === this.mood) return;
    this.mood = mood;
    this.emit('mood', mood);
  }

  // ---- focus timer ---------------------------------------------------------

  startFocus(minutes) {
    const mins = minutes || this.config.focusMin;
    this.focus = { phase: 'focus', endsAt: Date.now() + mins * 60000, totalSec: mins * 60 };
    this.emit('focus', this.focusStatus());
    this.emit('reminder', { text: `🦁 Focus session started — ${mins} minutes. I'm watching. Make it count.` });
  }

  stopFocus(silent = false) {
    this.focus = null;
    this.emit('focus', null);
    if (!silent) this.emit('reminder', { text: '🦁 Focus session ended early. We don\'t quit hunts halfway... but okay.' });
  }

  focusStatus() {
    if (!this.focus) return null;
    return {
      phase: this.focus.phase,
      remainingSec: Math.max(0, Math.round((this.focus.endsAt - Date.now()) / 1000)),
      totalSec: this.focus.totalSec,
    };
  }

  tickClock() {
    if (!this.focus) return;
    const st = this.focusStatus();
    this.emit('focus', st);
    if (st.remainingSec > 0) return;
    if (this.focus.phase === 'focus') {
      this.state.focusSessionsCompleted = (this.state.focusSessionsCompleted || 0) + 1;
      store.saveState(this.state);
      this.mintGold(25); // completion bonus
      this.celebrate(`Focus session complete! +25 gold bonus. That's ${this.state.focusSessionsCompleted} hunts finished. 🏆`);
      const breakMin = this.config.breakMin;
      this.focus = { phase: 'break', endsAt: Date.now() + breakMin * 60000, totalSec: breakMin * 60 };
      this.emit('focus', this.focusStatus());
    } else {
      this.focus = null;
      this.emit('focus', null);
      this.emit('reminder', { text: '🦁 Break\'s over. Back to the hunt?' });
    }
  }

  // ---- day rollover & streaks ----------------------------------------------

  rolloverIfNeeded() {
    const today = store.dayKey();
    if (today === this.day) return;
    this.finalizeDay(this.day);
    classifier.resetDaily();
    this.day = today;
    this.todayWorkSec = 0;
    this.todayDistractionSec = 0;
    this.todayGold = 0;
    this.bestWorkStreakToday = 0;
    this.workRunSec = 0;
    this.distractionRunSec = 0;
  }

  finalizeDay(key) {
    const stats = aggregateDay(store.readDay(key), this.config);
    const hitGoal = stats.byCategory.work >= this.state.dailyGoalMin * 60;
    this.state.records[key] = {
      workSec: stats.byCategory.work,
      distractionSec: stats.byCategory.distraction,
      goldEarned: Math.floor(stats.byCategory.work / 60),
      hitGoal,
    };
    if (hitGoal) {
      const prevDay = new Date(key); prevDay.setDate(prevDay.getDate() - 1);
      const prevKey = store.dayKey(prevDay);
      this.state.streakDays = (this.state.lastStreakDay === prevKey) ? this.state.streakDays + 1 : 1;
      this.state.lastStreakDay = key;
    } else if (this.state.lastStreakDay !== key) {
      // a missed day breaks the streak (checked lazily on rollover)
      const last = this.state.lastStreakDay;
      if (last && daysBetween(last, key) > 1) this.state.streakDays = 0;
    }
    store.saveState(this.state);
  }

  snapshot() {
    return {
      mood: this.mood,
      paused: this.paused,
      gold: this.state.gold,
      todayGold: this.todayGold,
      level: this.state.level,
      streakDays: this.state.streakDays,
      todayWorkSec: this.todayWorkSec,
      todayDistractionSec: this.todayDistractionSec,
      bestWorkStreakToday: this.bestWorkStreakToday,
      bestFocusStreakSec: this.state.bestFocusStreakSec,
      dailyGoalMin: this.state.dailyGoalMin,
      focus: this.focusStatus(),
      focusSessionsCompleted: this.state.focusSessionsCompleted || 0,
      trackingError: this.trackingError,
    };
  }
}

function truncate(s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}

module.exports = { Brain, LEVELS };
