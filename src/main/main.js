const { app, BrowserWindow, Tray, Menu, ipcMain, screen, powerMonitor, nativeImage, Notification, shell, systemPreferences, desktopCapturer } = require('electron');
const path = require('path');
const { execFile } = require('child_process');
const store = require('./store');
const { Brain } = require('./brain');
const { aggregateDay, topApps, fmtDuration } = require('./aggregate');
const recap = require('./recap');

if (!app.requestSingleInstanceLock()) app.quit();

const IS_MAC = process.platform === 'darwin';
if (!IS_MAC) app.commandLine.appendSwitch('enable-transparent-visuals');

let petWin = null;
let dashWin = null;
let tray = null;
let brain = null;
let activeWindowFn = null;
let fullPermissions = false; // probed once at startup

const PET_SIZES = { small: [170, 215], medium: [230, 290], large: [300, 380] };
function petSize() {
  return PET_SIZES[store.getConfig().petSize] || PET_SIZES.small;
}

async function loadGetWindows() {
  try {
    const mod = await import('get-windows');
    activeWindowFn = mod.activeWindow;
  } catch (e) {
    console.error('get-windows failed to load:', e);
  }
}

// ---- browser tab reading via AppleScript (needs only Automation consent) ----

const CHROMIUM_BROWSERS = ['Brave Browser', 'Google Chrome', 'Microsoft Edge', 'Arc', 'Opera', 'Vivaldi'];

function runOsa(script) {
  return new Promise((resolve) => {
    execFile('osascript', ['-e', script], { timeout: 4000 }, (err, out) => {
      resolve(err ? null : (out || '').trim());
    });
  });
}

async function browserTab(appName) {
  let script = null;
  if (CHROMIUM_BROWSERS.includes(appName)) {
    script = `tell application "${appName}" to if (count of windows) > 0 then return (URL of active tab of front window) & "\\n" & (title of active tab of front window)`;
  } else if (appName === 'Safari') {
    script = `tell application "Safari" to if (count of documents) > 0 then return (URL of front document) & "\\n" & (name of front document)`;
  }
  if (!script) return null;
  const out = await runOsa(script);
  if (!out) return null;
  const nl = out.indexOf('\n');
  if (nl === -1) return { url: out, title: '' };
  return { url: out.slice(0, nl).trim(), title: out.slice(nl + 1).trim() };
}

function frontAppName() {
  return new Promise((resolve) => {
    execFile('/bin/sh', ['-c', 'lsappinfo info -only name "$(lsappinfo front)"'], { timeout: 3000 }, (err, out) => {
      const m = !err && out && out.match(/"LSDisplayName"="([^"]+)"/);
      resolve(m ? m[1] : null);
    });
  });
}

function createPetWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const [PET_W, PET_H] = petSize();
  if (petWin && !petWin.isDestroyed()) petWin.destroy();
  petWin = new BrowserWindow({
    width: PET_W, height: PET_H,
    x: workArea.x + workArea.width - PET_W - 12,
    y: workArea.y + workArea.height - PET_H,
    transparent: true, frame: false, resizable: false,
    hasShadow: false, alwaysOnTop: true, skipTaskbar: true,
    focusable: true, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js') },
  });
  petWin.setAlwaysOnTop(true, 'screen-saver');
  petWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  petWin.loadFile(path.join(__dirname, '..', 'renderer', 'pet.html'));
  petWin.once('ready-to-show', () => petWin.showInactive());
  // Start click-through; the renderer re-enables mouse when hovering the lion.
  petWin.setIgnoreMouseEvents(true, { forward: true });
}

function createDashboard() {
  if (dashWin && !dashWin.isDestroyed()) { dashWin.show(); dashWin.focus(); return; }
  dashWin = new BrowserWindow({
    width: 1060, height: 740, minWidth: 820, minHeight: 560,
    title: 'LEO — Empire Dashboard',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0d0b14',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js') },
  });
  dashWin.loadFile(path.join(__dirname, '..', 'renderer', 'dashboard.html'));
}

function trayIcon() {
  // macOS: empty icon, the 🦁 lives in the tray title. Linux: a real icon.
  if (IS_MAC) return nativeImage.createEmpty();
  return nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'tray.png'));
}

function setTrayTitle(t) {
  if (IS_MAC) tray.setTitle(t);
  else tray.setToolTip(`LEO ${t}`); // setTitle is macOS-only
}

function focusTrayTitle(st) {
  if (!st) return '🦁';
  const m = Math.floor(st.remainingSec / 60), s = st.remainingSec % 60;
  const icon = st.phase === 'focus' ? '🎯' : '☕️';
  return `${icon} ${m}:${String(s).padStart(2, '0')}`;
}

function buildTrayMenu() {
  const snap = brain.snapshot();
  const menu = Menu.buildFromTemplate([
    { label: `Level ${snap.level} · ${snap.gold} gold · ${snap.streakDays}🔥 streak`, enabled: false },
    { label: `Today: ${fmtDuration(snap.todayWorkSec)} work / ${fmtDuration(snap.todayDistractionSec)} play`, enabled: false },
    { type: 'separator' },
    { label: '📊 Open Dashboard', click: () => createDashboard() },
    {
      label: '🦁 Pet Size',
      submenu: ['small', 'medium', 'large'].map(s => ({
        label: s[0].toUpperCase() + s.slice(1),
        type: 'radio',
        checked: store.getConfig().petSize === s,
        click: () => { store.saveConfig({ petSize: s }); createPetWindow(); },
      })),
    },
    snap.focus
      ? { label: '⏹ Stop Focus Session', click: () => brain.stopFocus() }
      : { label: `🎯 Start Focus (${store.getConfig().focusMin} min)`, click: () => brain.startFocus() },
    { label: '📜 Generate Recap Now', click: () => doRecap(true) },
    { type: 'separator' },
    { label: snap.paused ? '▶️ Resume Tracking' : '⏸ Pause Tracking', click: () => { brain.setPaused(!brain.paused); refreshTray(); } },
    {
      label: '🚀 Launch at Login',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    { label: '📁 Open Data Folder', click: () => shell.openPath(store.DATA_DIR) },
    { type: 'separator' },
    { label: 'Quit LEO', click: () => { brain.stop(); app.quit(); } },
  ]);
  tray.setContextMenu(menu);
}

function refreshTray() {
  const st = brain.focusStatus();
  setTrayTitle(focusTrayTitle(st));
  buildTrayMenu();
}

function sendPet(channel, data) {
  if (petWin && !petWin.isDestroyed()) petWin.webContents.send(channel, data);
}
function sendDash(channel, data) {
  if (dashWin && !dashWin.isDestroyed()) dashWin.webContents.send(channel, data);
}

// ---- recap scheduling -------------------------------------------------------

let lastRecapDay = null;
async function doRecap(manual = false) {
  const key = store.dayKey();
  const cfg = store.getConfig();
  const snap = brain.snapshot();
  sendPet('pet:recap-pending', true);
  const daily = await recap.generateDaily(key, cfg, {
    streakDays: snap.streakDays, level: snap.level, goldTotal: snap.gold,
    focusSessionsCompletedToday: undefined,
  });
  lastRecapDay = key;
  sendPet('pet:recap-pending', false);
  sendPet('pet:recap', daily);
  sendDash('dash:recap', daily);
  new Notification({ title: '🦁 LEO — your day, judged', body: 'The end-of-day recap is ready. Click the lion.' }).show();

  if (manual || new Date().getDay() === cfg.weeklyReportDay) {
    const weekly = await recap.generateWeekly(key, cfg);
    if (weekly) { sendDash('dash:recap', weekly); }
  }
  return daily;
}

function scheduleRecapCheck() {
  setInterval(() => {
    const cfg = store.getConfig();
    const now = new Date();
    const key = store.dayKey();
    if (now.getHours() === cfg.recapHour && lastRecapDay !== key && !store.readRecap(key)) {
      doRecap().catch(console.error);
    }
  }, 60 * 1000);
}

// ---- IPC ---------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('snapshot', () => brain.snapshot());
  ipcMain.handle('config:get', () => store.getConfig());
  ipcMain.handle('config:set', (_e, patch) => { const c = store.saveConfig(patch); brain.reloadConfig(); return c; });
  ipcMain.handle('focus:start', (_e, min) => { brain.startFocus(min); refreshTray(); });
  ipcMain.handle('focus:stop', () => { brain.stopFocus(); refreshTray(); });
  ipcMain.handle('recap:now', () => doRecap(true));
  ipcMain.handle('recap:latest', () => {
    const today = store.readRecap(store.dayKey());
    if (today) return today;
    const d = new Date(); d.setDate(d.getDate() - 1);
    return store.readRecap(store.dayKey(d));
  });
  ipcMain.handle('dashboard:open', () => createDashboard());
  ipcMain.handle('pet:setMouse', (_e, interactive) => {
    if (petWin) petWin.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.handle('stats:day', (_e, key) => {
    const cfg = store.getConfig();
    const k = key || store.dayKey();
    const stats = aggregateDay(store.readDay(k), cfg);
    return { key: k, stats, topApps: topApps(stats, 12) };
  });
  ipcMain.handle('stats:week', () => {
    const cfg = store.getConfig();
    const out = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = store.dayKey(d);
      const s = aggregateDay(store.readDay(k), cfg);
      out.push({ key: k, work: s.byCategory.work, distraction: s.byCategory.distraction, neutral: s.byCategory.neutral });
    }
    return out;
  });
  ipcMain.handle('categorize:set', (_e, { kind, name, category }) => {
    const cfg = store.getConfig();
    const map = { ...(cfg[kind] || {}) };
    if (category === null) delete map[name]; else map[name] = category;
    const c = store.saveConfig({ [kind]: map });
    brain.reloadConfig();
    return c;
  });
}

// ---- wiring --------------------------------------------------------------------

app.whenReady().then(async () => {
  if (app.dock) app.dock.hide(); // menu-bar app, no Dock icon
  await loadGetWindows();

  brain = new Brain({
    getIdleSec: () => powerMonitor.getSystemIdleTime(),
    getActiveWindow: async () => {
      // Linux/Windows: get-windows works without any permission dance.
      if (!IS_MAC) {
        if (!activeWindowFn) return null;
        try { return await activeWindowFn(); } catch { return null; }
      }

      // 1. Front app name — zero permissions, always works.
      const rawName = await frontAppName();
      const name = rawName ? rawName.replace(/[‎‏⁦-⁩‪-‮]/g, '').trim() : null;

      // 2. Browsers: ask the browser itself for the active tab (Automation).
      if (name && (CHROMIUM_BROWSERS.includes(name) || name === 'Safari')) {
        const tab = await browserTab(name);
        if (tab) return { owner: { name }, title: tab.title, url: tab.url };
      }

      // 3. Other apps: best-effort window title via get-windows.
      if (activeWindowFn && fullPermissions) {
        try {
          const w = await activeWindowFn();
          if (w) return w;
        } catch { /* fall through */ }
      }
      return name ? { owner: { name }, title: '' } : null;
    },
  });

  registerIpc();
  createPetWindow();

  tray = new Tray(trayIcon());
  setTrayTitle('🦁');
  buildTrayMenu();
  tray.on('click', () => refreshTray());

  brain.on('mood', m => { sendPet('pet:mood', m); sendDash('dash:snapshot', brain.snapshot()); });
  brain.on('gold', g => { sendPet('pet:gold', g); sendDash('dash:snapshot', brain.snapshot()); });
  brain.on('reminder', r => { sendPet('pet:say', r); });
  brain.on('celebrate', c => { sendPet('pet:celebrate', c); });
  brain.on('level', l => { sendPet('pet:level', l); });
  brain.on('focus', st => { sendPet('pet:focus', st); sendDash('dash:focus', st); setTrayTitle(focusTrayTitle(st)); if (!st) buildTrayMenu(); });
  brain.on('sample', s => sendDash('dash:sample', s));
  brain.start();

  scheduleRecapCheck();
  setInterval(() => buildTrayMenu(), 60 * 1000); // keep tray stats fresh

  // Permission probe: retries every 30s until full mode (titles + URLs)
  // works, so permissions can be granted at any time without a restart.
  let probeCount = 0;
  const probe = async () => {
    if (!activeWindowFn || fullPermissions) return;
    try {
      await activeWindowFn(); // throws while permissions are missing
      fullPermissions = true;
      console.log('LEO: full permissions OK');
      store.writeJSON('status.json', { fullPermissions: true, screen: systemPreferences.getMediaAccessStatus('screen'), at: new Date().toISOString() });
      sendPet('pet:say', { text: '🦁 Full vision unlocked. Now I see everything — titles, tabs, the works.' });
    } catch (e) {
      probeCount++;
      const status = systemPreferences.getMediaAccessStatus('screen');
      console.log(`LEO: probe ${probeCount} — permissions missing (screen: ${status})`);
      store.writeJSON('status.json', { fullPermissions: false, screen: status, probeCount, lastError: String(e && e.message || e).slice(0, 180), at: new Date().toISOString() });
      if (status !== 'granted' && probeCount === 1) {
        // Trigger macOS's own screen-recording request so TCC registers the
        // app correctly (manual "+" entries sometimes don't bind).
        try { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }); } catch {}
      }
      if (probeCount === 2) {
        sendPet('pet:say', {
          text: '🦁 Setup: System Settings › Privacy & Security — turn ON "Electron" under BOTH Screen Recording and Accessibility. No restart needed, I keep checking.',
        });
      }
      setTimeout(probe, 30000);
    }
  };
  setTimeout(probe, 4000);
});

app.on('window-all-closed', (e) => e.preventDefault?.()); // keep running in tray
