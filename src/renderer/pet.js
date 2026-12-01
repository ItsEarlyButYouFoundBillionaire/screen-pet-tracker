// Pet window: renders LEO, reacts to brain events, handles bubbles & HUD.
import * as THREE from 'three';
import { Lion } from './lion.js';

const stage = document.getElementById('stage');
const bubble = document.getElementById('bubble');
const pill = document.getElementById('pill');
const goldTxt = document.getElementById('goldTxt');
const streakTxt = document.getElementById('streakTxt');
const moodTxt = document.getElementById('moodTxt');
const focusHud = document.getElementById('focusHud');
const focusLabel = document.getElementById('focusLabel');
const focusTime = document.getElementById('focusTime');
const hitzone = document.getElementById('hitzone');

// ---- three.js scene ----
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 50);
camera.position.set(0, 1.9, 6.4);
camera.lookAt(0, 1.15, 0);

scene.add(new THREE.AmbientLight(0xfff2dd, 0.55));
const key = new THREE.DirectionalLight(0xffe3b0, 1.5);
key.position.set(2.5, 4.5, 3.5);
scene.add(key);
const rim = new THREE.DirectionalLight(0xff9a3d, 0.9);
rim.position.set(-3, 2.5, -2.5);
scene.add(rim);
const fill = new THREE.PointLight(0xffd27a, 0.5, 12);
fill.position.set(-1.5, 1.2, 3);
scene.add(fill);

const lion = new Lion();
scene.add(lion.group);

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  lion.update(dt, scene);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---- speech bubble ----
let bubbleTimer = null;
function say(text, { gold = false, ms = 9000 } = {}) {
  bubble.textContent = text;
  bubble.classList.toggle('gold', gold);
  bubble.classList.add('show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.remove('show'), ms);
}

// ---- sleeping z's ----
let zzzTimer = null;
function setSleeping(on) {
  clearInterval(zzzTimer);
  if (!on) return;
  zzzTimer = setInterval(() => {
    const z = document.createElement('div');
    z.className = 'zzz';
    z.textContent = 'z';
    z.style.left = (innerWidth * 0.52 + Math.random() * innerWidth * 0.1) + 'px';
    z.style.top = (innerHeight * 0.36 + Math.random() * innerHeight * 0.06) + 'px';
    z.style.fontSize = (12 + Math.random() * 10) + 'px';
    document.body.appendChild(z);
    setTimeout(() => z.remove(), 3100);
  }, 1400);
}

const MOOD_EMOJI = {
  neutral: '👀', working: '🛠️', focused: '🔥', judging: '😾',
  sleeping: '💤', celebrating: '👑',
};

// ---- wire brain events ----
async function refresh() {
  const s = await window.leo.snapshot();
  lion.setMood(s.mood);
  lion.setLevel(s.level);
  lion.setGold(s.todayGold);
  goldTxt.textContent = `${s.todayGold} 🪙`;
  streakTxt.textContent = `${s.streakDays}🔥`;
  moodTxt.textContent = MOOD_EMOJI[s.mood] || '👀';
  setSleeping(s.mood === 'sleeping');
  updateFocusHud(s.focus);
}
refresh();
setInterval(refresh, 30000); // safety net

window.leo.onMood((m) => {
  lion.setMood(m);
  moodTxt.textContent = MOOD_EMOJI[m] || '👀';
  setSleeping(m === 'sleeping');
});

window.leo.onGold((g) => {
  lion.setGold(g.today);
  goldTxt.textContent = `${g.today} 🪙`;
});

window.leo.onLevel((l) => lion.setLevel(l));

window.leo.onSay((r) => say(r.text));

window.leo.onCelebrate((c) => {
  lion.setMood('celebrating');
  lion.coinBurst(scene);
  say(c.text, { gold: true });
});

window.leo.onRecap(() => {
  say('📜 Your end-of-day recap is ready. Click me to read the verdict.', { gold: true, ms: 30000 });
});
window.leo.onRecapPending((p) => { if (p) say('📜 Writing your recap…', { ms: 5000 }); });

function updateFocusHud(st) {
  if (!st) { focusHud.style.display = 'none'; return; }
  focusHud.style.display = 'flex';
  focusHud.classList.toggle('break', st.phase === 'break');
  focusLabel.textContent = st.phase === 'focus' ? 'FOCUS' : 'BREAK';
  const m = Math.floor(st.remainingSec / 60), s = st.remainingSec % 60;
  focusTime.textContent = `${m}:${String(s).padStart(2, '0')}`;
}
window.leo.onFocus(updateFocusHud);

// ---- mouse interactivity: window is click-through except over lion/pill ----
for (const el of [hitzone, pill]) {
  el.addEventListener('mouseenter', () => window.leo.setMouse(true));
  el.addEventListener('mouseleave', () => window.leo.setMouse(false));
}
document.getElementById('drag').addEventListener('mouseenter', () => window.leo.setMouse(true));
document.getElementById('drag').addEventListener('mouseleave', () => window.leo.setMouse(false));

hitzone.addEventListener('click', () => window.leo.openDashboard());
pill.addEventListener('click', () => window.leo.openDashboard());

// greeting
setTimeout(async () => {
  const s = await window.leo.snapshot();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Rise and grind' : hour < 18 ? 'Back at it' : 'Evening, hustler';
  say(`🦁 ${greet}. Level ${s.level}, ${s.streakDays}-day streak. I'm watching the clock so you don't have to.`);
}, 2500);
