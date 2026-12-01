// LEO the lion — procedural low-poly 3D model + animation rig.
import * as THREE from 'three';

const PALETTE = {
  body: 0xcf9140,
  belly: 0xe8bf7e,
  maneOuter: 0x8a4517,
  maneInner: 0xb5651d,
  maneCore: 0xd97a24,
  muzzle: 0xe9c488,
  nose: 0x4a2c1a,
  inner: 0x3a2516,
  eyeWhite: 0xfff6e0,
  pupil: 0x241509,
  gold: 0xffc83d,
  goldDeep: 0xe8a820,
  tuft: 0x6e3613,
};

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, metalness: 0.02, ...opts });
}
const goldMat = () => new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 0.95, roughness: 0.28, emissive: 0x663c00, emissiveIntensity: 0.25 });

function sphere(r, color, seg = 10, opts) {
  return new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)), mat(color, opts));
}

export class Lion {
  constructor() {
    this.group = new THREE.Group();
    this.mood = 'neutral';
    this.level = 1;
    this.t = 0;
    this.blinkT = 0, this.nextBlink = 2.5;
    this.eyeOpen = 1; this.eyeTarget = 1;
    this.pose = { headRX: 0, headRZ: 0, headRY: 0, bodyY: 0, bodyRX: 0, browA: 0, tailSpeed: 1, glow: 0.0, lie: 0 };
    this.target = { ...this.pose };
    this.burst = [];
    this._build();
  }

  _build() {
    const g = this.group;

    // ---- body ----
    this.bodyGroup = new THREE.Group();
    g.add(this.bodyGroup);

    const haunchL = sphere(0.52, PALETTE.body, 9); haunchL.position.set(-0.5, 0.5, -0.15); haunchL.scale.set(1, 0.95, 1.15);
    const haunchR = haunchL.clone(); haunchR.position.x = 0.5;
    this.bodyGroup.add(haunchL, haunchR);

    const torso = sphere(0.62, PALETTE.body, 10);
    torso.position.set(0, 0.98, 0.18); torso.scale.set(1.0, 1.35, 0.95);
    this.bodyGroup.add(torso);

    const chest = sphere(0.45, PALETTE.belly, 9);
    chest.position.set(0, 0.95, 0.52); chest.scale.set(0.85, 1.15, 0.6);
    this.bodyGroup.add(chest);

    // front legs
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.95, 8), mat(PALETTE.body));
      leg.position.set(sx * 0.3, 0.48, 0.52);
      const paw = sphere(0.17, PALETTE.belly, 8);
      paw.position.set(sx * 0.3, 0.09, 0.6); paw.scale.set(1, 0.65, 1.25);
      this.bodyGroup.add(leg, paw);
    }
    // back paws peeking out
    for (const sx of [-1, 1]) {
      const paw = sphere(0.16, PALETTE.belly, 8);
      paw.position.set(sx * 0.55, 0.1, 0.42); paw.scale.set(1, 0.6, 1.3);
      this.bodyGroup.add(paw);
    }

    // ---- tail ----
    this.tail = new THREE.Group();
    this.tail.position.set(0.62, 0.52, -0.55);
    let prev = this.tail;
    this.tailSegs = [];
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Group();
      const ball = sphere(0.09 - i * 0.012, PALETTE.body, 7);
      seg.add(ball); seg.position.set(0.12, 0.02 + i * 0.02, -0.1);
      prev.add(seg); this.tailSegs.push(seg); prev = seg;
    }
    const tuft = sphere(0.14, PALETTE.tuft, 7); tuft.position.set(0.06, 0.04, -0.06);
    prev.add(tuft);
    this.bodyGroup.add(this.tail);

    // ---- head ----
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.82, 0.3);
    this.bodyGroup.add(this.headGroup);

    // mane — two rings of cones + a disc core behind the face
    this.maneMats = [];
    const maneCfg = [
      { n: 11, r: 0.52, len: 0.55, color: PALETTE.maneOuter, z: -0.12, spread: 1.15 },
      { n: 9, r: 0.42, len: 0.42, color: PALETTE.maneInner, z: -0.02, spread: 1.0 },
    ];
    this.maneGroup = new THREE.Group();
    for (const cfg of maneCfg) {
      const m = new THREE.MeshStandardMaterial({ color: cfg.color, flatShading: true, roughness: 0.7, emissive: 0xff9a1f, emissiveIntensity: 0 });
      this.maneMats.push(m);
      for (let i = 0; i < cfg.n; i++) {
        const a = (i / cfg.n) * Math.PI * 2 + (cfg.n % 2 ? 0.3 : 0);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, cfg.len + (i % 3) * 0.08, 5), m);
        cone.position.set(Math.cos(a) * cfg.r * cfg.spread, Math.sin(a) * cfg.r, cfg.z);
        cone.rotation.z = a - Math.PI / 2;
        cone.rotation.x = -0.25;
        this.maneGroup.add(cone);
      }
    }
    const maneCore = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.18, 12), mat(PALETTE.maneCore, { roughness: 0.75 }));
    maneCore.rotation.x = Math.PI / 2; maneCore.position.z = -0.08;
    this.maneGroup.add(maneCore);
    this.headGroup.add(this.maneGroup);

    // face
    const head = sphere(0.4, PALETTE.body, 12); head.position.z = 0.12; head.scale.set(1, 0.95, 0.9);
    this.headGroup.add(head);

    const muzzle = sphere(0.22, PALETTE.muzzle, 9);
    muzzle.position.set(0, -0.12, 0.42); muzzle.scale.set(1.25, 0.8, 0.8);
    this.headGroup.add(muzzle);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.09, 4), mat(PALETTE.nose, { roughness: 0.5 }));
    nose.position.set(0, -0.035, 0.62); nose.rotation.x = Math.PI; nose.rotation.y = Math.PI / 4;
    this.headGroup.add(nose);

    // ears
    for (const sx of [-1, 1]) {
      const ear = sphere(0.13, PALETTE.body, 8); ear.position.set(sx * 0.3, 0.38, 0.0);
      const inner = sphere(0.075, PALETTE.inner, 6); inner.position.set(sx * 0.3, 0.38, 0.06);
      this.headGroup.add(ear, inner);
      if (sx === -1) this.earL = ear; else this.earR = ear;
    }

    // eyes — whites + pupils; openness = Y scale of the whole eye
    this.eyes = [];
    for (const sx of [-1, 1]) {
      const eye = new THREE.Group();
      const white = sphere(0.085, PALETTE.eyeWhite, 8, { roughness: 0.3 });
      const pupil = sphere(0.045, PALETTE.pupil, 8, { roughness: 0.2 });
      pupil.position.z = 0.055;
      eye.add(white, pupil);
      eye.position.set(sx * 0.17, 0.08, 0.42);
      this.headGroup.add(eye);
      this.eyes.push(eye);
    }

    // brows — angle them for the judging face
    this.brows = [];
    for (const sx of [-1, 1]) {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.05), mat(0x8a5a22));
      brow.position.set(sx * 0.17, 0.2, 0.43);
      this.headGroup.add(brow);
      this.brows.push({ mesh: brow, sx });
    }

    // crown (level 3+)
    this.crown = new THREE.Group();
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.1, 10, 1, true), goldMat());
    this.crown.add(band);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 4), goldMat());
      spike.position.set(Math.cos(a) * 0.24, 0.1, Math.sin(a) * 0.24);
      this.crown.add(spike);
      const jewel = sphere(0.028, 0xe0314b, 6, { metalness: 0.4, roughness: 0.2, emissive: 0x7a0f20, emissiveIntensity: 0.6 });
      jewel.position.set(Math.cos(a) * 0.25, 0.02, Math.sin(a) * 0.25);
      this.crown.add(jewel);
    }
    this.crown.position.set(0, 0.52, 0.05);
    this.crown.rotation.x = 0.12;
    this.crown.visible = false;
    this.headGroup.add(this.crown);

    // ---- gold pile ----
    const coinGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.035, 10);
    this.coinMat = goldMat();
    this.coins = new THREE.InstancedMesh(coinGeo, this.coinMat, 60);
    const dummy = new THREE.Object3D();
    let idx = 0;
    // stacked pile: rough pyramid rows front-left of the lion
    for (let layer = 0; layer < 5 && idx < 60; layer++) {
      const perLayer = [20, 15, 11, 8, 6][layer];
      for (let i = 0; i < perLayer && idx < 60; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = (0.42 - layer * 0.07) * Math.sqrt(Math.random());
        dummy.position.set(-0.95 + Math.cos(a) * r, 0.03 + layer * 0.045, 0.75 + Math.sin(a) * r * 0.8);
        dummy.rotation.set((Math.random() - 0.5) * 0.4, Math.random() * Math.PI, (Math.random() - 0.5) * 0.4);
        dummy.updateMatrix();
        this.coins.setMatrixAt(idx++, dummy.matrix);
      }
    }
    this.coins.count = 0;
    g.add(this.coins);

    // ---- soft shadow ----
    const shadowTex = makeRadialTexture();
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 2.2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.4, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.005;
    g.add(shadow);
  }

  setLevel(level) {
    this.level = level;
    const maneScale = 1 + Math.min(level - 1, 5) * 0.06;
    this.maneGroup.scale.setScalar(maneScale);
    this.crown.visible = level >= 3;
    const bigCrown = level >= 5 ? 1.25 : 1;
    this.crown.scale.setScalar(bigCrown);
  }

  setGold(todayGold) {
    // one visible coin per 10 minutes of work today, capped at the pile size
    this.coins.count = Math.min(60, Math.floor(todayGold / 10) + (todayGold > 0 ? 1 : 0));
  }

  setMood(mood) {
    this.mood = mood;
    const T = this.target;
    T.headRX = 0; T.headRZ = 0; T.headRY = 0; T.browA = 0; T.bodyRX = 0;
    T.tailSpeed = 1; T.glow = 0; T.lie = 0; this.eyeTarget = 1;
    switch (mood) {
      case 'working': T.tailSpeed = 1.6; break;
      case 'focused': T.bodyRX = -0.05; T.glow = 0.3; T.tailSpeed = 0.7; this.eyeTarget = 0.8; break;
      case 'judging': T.headRZ = 0.26; T.browA = 0.45; T.tailSpeed = 2.8; this.eyeTarget = 0.35; break;
      case 'sleeping': T.lie = 1; this.eyeTarget = 0.04; T.tailSpeed = 0.3; break;
      case 'celebrating': T.glow = 1; T.tailSpeed = 3.2; this.eyeTarget = 1; break;
    }
  }

  coinBurst(scene) {
    const geo = new THREE.CylinderGeometry(0.07, 0.07, 0.03, 8);
    for (let i = 0; i < 14; i++) {
      const c = new THREE.Mesh(geo, this.coinMat);
      c.position.set(0, 1.4, 0.4);
      scene.add(c);
      this.burst.push({
        mesh: c,
        vel: new THREE.Vector3((Math.random() - 0.5) * 2.4, 2.2 + Math.random() * 1.6, (Math.random() - 0.2) * 1.6),
        spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 1.6,
      });
    }
  }

  update(dt, scene) {
    this.t += dt;
    const t = this.t, P = this.pose, T = this.target;
    const k = 1 - Math.pow(0.0001, dt); // smooth exponential approach

    for (const key of Object.keys(P)) P[key] += (T[key] - P[key]) * k;

    // blink
    this.blinkT += dt;
    let eye = this.eyeTarget;
    if (this.mood !== 'sleeping' && this.blinkT > this.nextBlink) {
      const phase = this.blinkT - this.nextBlink;
      if (phase < 0.12) eye = this.eyeTarget * Math.abs(Math.cos((phase / 0.12) * Math.PI));
      else { this.blinkT = 0; this.nextBlink = 2 + Math.random() * 4; }
    }
    this.eyeOpen += (eye - this.eyeOpen) * Math.min(1, dt * 22);
    for (const e of this.eyes) e.scale.y = Math.max(0.04, this.eyeOpen);

    // brows
    for (const b of this.brows) {
      b.mesh.rotation.z = -b.sx * P.browA;
      b.mesh.position.y = 0.2 - P.browA * 0.045;
    }

    // breathing + posture
    const breath = this.mood === 'sleeping' ? Math.sin(t * 1.4) * 0.025 : Math.sin(t * 2.4) * 0.012;
    const bounce = this.mood === 'celebrating' ? Math.abs(Math.sin(t * 7)) * 0.3 : 0;
    this.bodyGroup.scale.y = (1 + breath) * (1 - P.lie * 0.32);
    this.bodyGroup.scale.x = 1 + P.lie * 0.12;
    this.bodyGroup.position.y = P.bodyY + bounce - P.lie * 0.02;
    this.bodyGroup.rotation.x = P.bodyRX + P.lie * 0.12;

    // head
    const shake = this.mood === 'judging' ? Math.sin(t * 1.2) > 0.92 ? Math.sin(t * 18) * 0.08 : 0 : 0;
    const nod = this.mood === 'working' ? Math.sin(t * 3.1) * 0.02 : 0;
    const sway = this.mood === 'celebrating' ? Math.sin(t * 7) * 0.12 : Math.sin(t * 0.6) * 0.02;
    this.headGroup.rotation.x = P.headRX + nod + P.lie * 0.55;
    this.headGroup.rotation.z = P.headRZ + sway * 0.4;
    this.headGroup.rotation.y = P.headRY + shake;
    this.headGroup.position.y = 1.82 - P.lie * 0.52;

    // mane glow + slow shimmer
    for (const m of this.maneMats) m.emissiveIntensity = P.glow * (0.5 + Math.sin(t * 5) * 0.15);
    this.maneGroup.rotation.z = Math.sin(t * 0.4) * 0.015;

    // tail swish
    const ts = P.tailSpeed;
    this.tailSegs.forEach((seg, i) => {
      seg.rotation.y = Math.sin(t * 2.2 * ts + i * 0.7) * (0.35 + i * 0.12);
      seg.rotation.x = Math.cos(t * 1.7 * ts + i * 0.5) * 0.08;
    });

    // ear twitch
    const twitch = Math.sin(t * 0.9) > 0.985 ? 1.25 : 1;
    this.earL.scale.setScalar(twitch); this.earR.scale.setScalar(twitch === 1 ? (Math.cos(t * 1.1) > 0.985 ? 1.25 : 1) : 1);

    // coin burst physics
    for (let i = this.burst.length - 1; i >= 0; i--) {
      const b = this.burst[i];
      b.life -= dt;
      b.vel.y -= 6.5 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.mesh.rotation.x += b.spin.x * dt; b.mesh.rotation.y += b.spin.y * dt;
      if (b.mesh.position.y < 0.04) { b.mesh.position.y = 0.04; b.vel.y *= -0.35; b.vel.x *= 0.7; b.vel.z *= 0.7; }
      if (b.life <= 0) { scene.remove(b.mesh); this.burst.splice(i, 1); }
    }

    // whole-lion idle sway
    this.group.rotation.y = Math.sin(t * 0.25) * 0.04;
  }
}

function makeRadialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}
