// Empire Dashboard — stats, charts, focus timer, recap, settings.
const C = { work: '#c08418', distraction: '#e0568c', neutral: '#6c83dd' };
const CAT_LABEL = { work: 'Work', distraction: 'Distraction', neutral: 'Neutral' };
const CATS = ['work', 'distraction', 'neutral'];

const $ = (id) => document.getElementById(id);
const tip = $('tip');

function fmt(sec) {
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---- tabs ----
document.querySelectorAll('nav button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    $('page-' + btn.dataset.page).classList.add('active');
    if (btn.dataset.page === 'week') renderWeek();
    if (btn.dataset.page === 'recap') loadRecap();
  });
});

// ---- tooltip ----
function showTip(html, ev) {
  tip.innerHTML = html;
  tip.classList.add('show');
  moveTip(ev);
}
function moveTip(ev) {
  const pad = 14;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  const r = tip.getBoundingClientRect();
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
function hideTip() { tip.classList.remove('show'); }
function tipRows(title, rows) {
  return `<div class="t-title">${esc(title)}</div>` +
    rows.map(([color, label, val]) =>
      `<div class="t-row"><i style="background:${color}"></i>${esc(label)}<b>${esc(val)}</b></div>`).join('');
}

// ---- stat tiles ----
const LEVELS = [0, 500, 1500, 3500, 7000, 12000, 20000, 32000];
function renderTiles(snap, stats) {
  const goalPct = Math.min(100, Math.round(snap.todayWorkSec / (snap.dailyGoalMin * 60) * 100));

  // hero goal ring
  $('heroGoalPct').textContent = goalPct + '%';
  $('heroWork').textContent = fmt(snap.todayWorkSec);
  $('heroGoalSub').textContent = `goal: ${Math.round(snap.dailyGoalMin / 60 * 10) / 10}h · best streak today ${fmt(snap.bestWorkStreakToday)}`;
  $('goalRingFg').style.strokeDashoffset = (301.6 * (1 - goalPct / 100)).toFixed(1);
  const h = new Date().getHours();
  $('greeting').textContent = h < 12 ? 'Morning hunt' : h < 18 ? 'The grind' : 'Evening ledger';

  $('tiles').innerHTML = `
    <div class="tile"><div class="icon">🍿</div><div class="label">Distraction</div><div class="value">${fmt(snap.todayDistractionSec)}</div><div class="hint">longest binge ${fmt(stats.longestDistractionSec)}</div></div>
    <div class="tile gold"><div class="icon">🪙</div><div class="label">Gold today</div><div class="value">${snap.todayGold}</div><div class="hint">${snap.gold} lifetime · level ${snap.level}</div></div>
    <div class="tile"><div class="icon">🔥</div><div class="label">Streak</div><div class="value">${snap.streakDays}d</div><div class="hint">best focus ever ${fmt(snap.bestFocusStreakSec || 0)}</div></div>
    <div class="tile"><div class="icon">🔀</div><div class="label">Switches</div><div class="value">${stats.contextSwitches}</div><div class="hint">app changes today</div></div>`;

  // sidebar level chip
  const cur = LEVELS[Math.min(snap.level - 1, LEVELS.length - 1)];
  const next = LEVELS[Math.min(snap.level, LEVELS.length - 1)];
  const pct = next > cur ? Math.min(100, Math.round((snap.gold - cur) / (next - cur) * 100)) : 100;
  $('lcLevel').textContent = `LEVEL ${snap.level}`;
  $('lcGold').textContent = `${snap.gold} 🪙 → L${Math.min(snap.level + 1, 8)}`;
  $('lcBar').style.width = pct + '%';
}

// ---- category split bar (stacked horizontal, 2px gaps, direct labels) ----
function renderSplitBar(stats) {
  const total = CATS.reduce((a, c) => a + stats.byCategory[c], 0);
  $('catLegend').innerHTML = CATS.map(c =>
    `<span><i style="background:${C[c]}"></i>${CAT_LABEL[c]} · ${fmt(stats.byCategory[c])}</span>`).join('');
  if (!total) { $('splitBar').innerHTML = '<div class="recap-empty">No activity recorded yet today.</div>'; return; }
  const W = $('splitBar').clientWidth || 900, H = 34;
  let x = 0, parts = '';
  for (const c of CATS) {
    const w = stats.byCategory[c] / total * W;
    if (w < 1) continue;
    parts += `<rect x="${x}" y="6" width="${Math.max(0, w - 2)}" height="22" rx="4" fill="${C[c]}"
      data-tip='${esc(JSON.stringify([c, stats.byCategory[c], Math.round(stats.byCategory[c] / total * 100)]))}'/>`;
    if (w > 70) parts += `<text class="val-label" x="${x + 8}" y="21" dominant-baseline="middle" fill="#0d0b14" style="fill:#0d0b14">${Math.round(stats.byCategory[c] / total * 100)}%</text>`;
    x += w;
  }
  $('splitBar').innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}">${parts}</svg>`;
  $('splitBar').querySelectorAll('rect').forEach(r => {
    r.addEventListener('mousemove', ev => {
      const [c, sec, pct] = JSON.parse(r.dataset.tip);
      showTip(tipRows(CAT_LABEL[c], [[C[c], 'time', fmt(sec)], [C[c], 'share', pct + '%']]), ev);
    });
    r.addEventListener('mouseleave', hideTip);
  });
}

// ---- hourly stacked columns ----
function renderHourly(stats) {
  const el = $('hourlyChart');
  const W = el.clientWidth || 440, H = 180, padB = 20, padT = 8;
  const hours = stats.hourly.map((h, i) => ({ i, work: h.work / 60, distraction: h.distraction / 60 }));
  const max = Math.max(10, ...hours.map(h => h.work + h.distraction));
  const bw = W / 24;
  let svg = '';
  // gridlines at 15/30/45/60 min
  for (const g of [15, 30, 45, 60]) {
    if (g > max) break;
    const y = padT + (H - padB - padT) * (1 - g / max);
    svg += `<line class="gridline" x1="0" x2="${W}" y1="${y}" y2="${y}"/><text class="axis-label" x="2" y="${y - 3}">${g}m</text>`;
  }
  for (const h of hours) {
    let y = H - padB;
    for (const c of ['work', 'distraction']) {
      const v = h[c];
      if (v <= 0.3) continue;
      const hh = (H - padB - padT) * (v / max);
      y -= hh;
      svg += `<rect x="${h.i * bw + 2}" y="${y}" width="${bw - 4}" height="${Math.max(1, hh - 2)}" rx="3" fill="${C[c]}" data-h="${h.i}"/>`;
    }
    if (h.i % 4 === 0) svg += `<text class="axis-label" x="${h.i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${h.i}:00</text>`;
  }
  el.innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>`;
  el.querySelectorAll('rect').forEach(r => {
    r.addEventListener('mousemove', ev => {
      const h = hours[+r.dataset.h];
      showTip(tipRows(`${h.i}:00 – ${h.i + 1}:00`, [
        [C.work, 'Work', Math.round(h.work) + 'm'],
        [C.distraction, 'Distraction', Math.round(h.distraction) + 'm'],
      ]), ev);
    });
    r.addEventListener('mouseleave', hideTip);
  });
}

// ---- top apps with categorize pills ----
let currentConfig = null;
let expandedApp = null; // survives refreshes so the drill-down stays open
function renderTopApps(apps) {
  const max = Math.max(1, ...apps.map(a => a.sec));
  $('topApps').innerHTML = apps.map(a => {
    const titles = Object.entries(a.titles || {});
    const open = expandedApp === a.app;
    const tmax = Math.max(1, ...titles.map(([, t]) => t.sec));
    const breakdown = titles.length ? titles.map(([name, t]) => `
        <div class="bd-row">
          <i style="background:${C[t.cat] || C.neutral}"></i>
          <span class="bd-name" title="${esc(name)}">${esc(name)}</span>
          <div class="bd-bar-bg"><div class="bd-bar" style="width:${t.sec / tmax * 100}%;background:${C[t.cat] || C.neutral}"></div></div>
          <span class="bd-time">${fmt(t.sec)}</span>
        </div>`).join('')
      : '<div class="bd-empty">No page-level detail for this app (it reports no window titles).</div>';
    return `
    <div class="app-row ${open ? 'open' : ''}" data-app="${esc(a.app)}">
      <span class="chev">▸</span>
      <span class="name" title="${esc(a.app)}">${esc(a.app)}</span>
      <div class="bar-bg"><div class="bar" style="width:${a.sec / max * 100}%;background:${C[a.category]}"></div></div>
      <span class="time">${fmt(a.sec)}</span>
      <span class="cat-pills">${CATS.map(c =>
        `<button class="${a.category === c ? 'on-' + c : ''}" data-cat="${c}">${CAT_LABEL[c][0]}</button>`).join('')}
      </span>
    </div>
    <div class="breakdown" style="display:${open ? 'block' : 'none'}">${breakdown}</div>`;
  }).join('');
  $('topApps').querySelectorAll('.cat-pills button').forEach(btn => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation(); // don't toggle the drill-down
      const app = btn.closest('.app-row').dataset.app;
      await window.leo.setCategory('apps', app, btn.dataset.cat);
      loadToday();
    });
  });
  $('topApps').querySelectorAll('.app-row').forEach(row => {
    row.addEventListener('click', () => {
      // toggle in place — no re-render, nothing to go wrong
      const bd = row.nextElementSibling;
      const nowOpen = bd.style.display === 'none';
      bd.style.display = nowOpen ? 'block' : 'none';
      row.classList.toggle('open', nowOpen);
      expandedApp = nowOpen ? row.dataset.app : null;
      // collapse any other open row
      $('topApps').querySelectorAll('.app-row').forEach(r => {
        if (r !== row) { r.classList.remove('open'); r.nextElementSibling.style.display = 'none'; }
      });
    });
  });
  // table view
  $('appTable').innerHTML = `<tr><th>App</th><th>Time</th><th>Category</th><th>Top pages</th></tr>` +
    apps.map(a => `<tr><td>${esc(a.app)}</td><td>${fmt(a.sec)}</td><td>${CAT_LABEL[a.category]}</td><td>${esc(Object.keys(a.titles).slice(0, 2).join(' · '))}</td></tr>`).join('');
}

// ---- week chart ----
async function renderWeek() {
  const week = await window.leo.statsWeek();
  const el = $('weekChart');
  const W = el.clientWidth || 900, H = 240, padB = 26, padT = 10;
  const max = Math.max(3600, ...week.map(d => d.work + d.distraction));
  const bw = W / 7;
  $('weekLegend').innerHTML = ['work', 'distraction'].map(c =>
    `<span><i style="background:${C[c]}"></i>${CAT_LABEL[c]}</span>`).join('');
  let svg = '';
  for (let g = 1; g * 3600 < max; g++) {
    const y = padT + (H - padB - padT) * (1 - g * 3600 / max);
    svg += `<line class="gridline" x1="0" x2="${W}" y1="${y}" y2="${y}"/><text class="axis-label" x="2" y="${y - 3}">${g}h</text>`;
  }
  week.forEach((d, i) => {
    let y = H - padB;
    for (const c of ['work', 'distraction']) {
      if (d[c] <= 0) continue;
      const hh = (H - padB - padT) * (d[c] / max);
      y -= hh;
      svg += `<rect x="${i * bw + bw * 0.22}" y="${y}" width="${bw * 0.56}" height="${Math.max(1, hh - 2)}" rx="4" fill="${C[c]}" data-i="${i}"/>`;
    }
    const day = new Date(d.key + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' });
    svg += `<text class="axis-label" x="${i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${day} ${d.key.slice(8)}</text>`;
    if (d.work > 0) svg += `<text class="val-label" x="${i * bw + bw / 2}" y="${y - 6}" text-anchor="middle">${fmt(d.work)}</text>`;
  });
  el.innerHTML = `<svg height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>`;
  el.querySelectorAll('rect').forEach(r => {
    r.addEventListener('mousemove', ev => {
      const d = week[+r.dataset.i];
      showTip(tipRows(d.key, [
        [C.work, 'Work', fmt(d.work)],
        [C.distraction, 'Distraction', fmt(d.distraction)],
        [C.neutral, 'Neutral', fmt(d.neutral)],
      ]), ev);
    });
    r.addEventListener('mouseleave', hideTip);
  });
  $('weekTable').innerHTML = `<tr><th>Day</th><th>Work</th><th>Distraction</th><th>Neutral</th></tr>` +
    week.map(d => `<tr><td>${d.key}</td><td>${fmt(d.work)}</td><td>${fmt(d.distraction)}</td><td>${fmt(d.neutral)}</td></tr>`).join('');
}

// ---- focus ----
let focusState = null;
function renderFocus(st) {
  focusState = st;
  const ring = $('ringFg'), clock = $('focusClock'), phase = $('focusPhase'), btn = $('focusBtn');
  if (!st) {
    ring.style.strokeDashoffset = 465;
    ring.style.stroke = 'var(--gold)';
    clock.textContent = '25:00'; phase.textContent = 'READY';
    btn.textContent = 'Start 25 min hunt';
    return;
  }
  const frac = st.remainingSec / st.totalSec;
  ring.style.strokeDashoffset = 465 * frac;
  ring.style.stroke = st.phase === 'focus' ? 'var(--gold)' : 'var(--good)';
  const m = Math.floor(st.remainingSec / 60), s = st.remainingSec % 60;
  clock.textContent = `${m}:${String(s).padStart(2, '0')}`;
  phase.textContent = st.phase.toUpperCase();
  btn.textContent = 'Stop session';
}
$('focusBtn').addEventListener('click', () => focusState ? window.leo.stopFocus() : window.leo.startFocus());
document.querySelectorAll('.preset button').forEach(b =>
  b.addEventListener('click', () => window.leo.startFocus(+b.dataset.min)));
window.leo.onDashFocus(renderFocus);

// ---- recap ----
function mdToHtml(md) {
  return md.split('\n').map(line => {
    line = esc(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
    if (/^[-•] /.test(line)) return `<li>${line.slice(2)}</li>`;
    if (/^#+ /.test(line)) return `<h3>${line.replace(/^#+ /, '')}</h3>`;
    if (!line.trim()) return '';
    return `<p>${line}</p>`;
  }).join('');
}
async function loadRecap() {
  const r = await window.leo.recapLatest();
  if (!r) return;
  $('recapMeta').textContent = `${r.kind === 'weekly' ? 'Weekly report' : 'Daily recap'} · ${r.key}`;
  $('recapText').innerHTML = mdToHtml(r.text);
}
$('recapBtn').addEventListener('click', async () => {
  $('recapText').innerHTML = '<div class="recap-empty">🦁 LEO is judging your day…</div>';
  const r = await window.leo.recapNow();
  if (r) { $('recapMeta').textContent = `Daily recap · ${r.key}`; $('recapText').innerHTML = mdToHtml(r.text); }
});
window.leo.onDashRecap((r) => { if (r.kind === 'daily') { $('recapMeta').textContent = `Daily recap · ${r.key}`; $('recapText').innerHTML = mdToHtml(r.text); } });

// ---- settings ----
async function loadSettings() {
  const c = await window.leo.getConfig();
  currentConfig = c;
  $('setRecapHour').value = c.recapHour;
  $('setReminder').value = c.distractionReminderMin;
  $('setFocus').value = c.focusMin;
  $('setBreak').value = c.breakMin;
  $('setIdle').value = c.idleAfterSec;
  const snap = await window.leo.snapshot();
  $('setGoal').value = snap.dailyGoalMin;
}
$('saveSettings').addEventListener('click', async () => {
  await window.leo.setConfig({
    recapHour: +$('setRecapHour').value,
    distractionReminderMin: +$('setReminder').value,
    focusMin: +$('setFocus').value,
    breakMin: +$('setBreak').value,
    idleAfterSec: +$('setIdle').value,
  });
  $('saveMsg').style.opacity = 1;
  setTimeout(() => $('saveMsg').style.opacity = 0, 1800);
});

// ---- today loader ----
async function loadToday() {
  const [snap, day] = await Promise.all([window.leo.snapshot(), window.leo.statsDay()]);
  renderTiles(snap, day.stats);
  renderSplitBar(day.stats);
  renderHourly(day.stats);
  renderTopApps(day.topApps);
  renderFocus(snap.focus);
  const MOODS = { neutral: 'watching', working: 'you\'re working 🛠️', focused: 'deep focus 🔥', judging: 'judging you 😾', sleeping: 'you\'re away 💤', celebrating: 'celebrating 👑' };
  $('liveStatus').textContent = snap.paused ? 'tracking paused' : (MOODS[snap.mood] || 'watching…');
  $('focusStats').textContent = `${snap.focusSessionsCompleted} sessions completed all-time · +25 gold per completed session`;
}

window.leo.onDashSnapshot(() => loadToday());
loadToday();
loadSettings();
loadRecap();
setInterval(loadToday, 60000);
window.addEventListener('resize', () => { loadToday(); if ($('page-week').classList.contains('active')) renderWeek(); });
