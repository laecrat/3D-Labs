import * as THREE from 'three';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { clamp, createSeededRng, randomGaussian } from '../../core/math';
import { formatFixed, snapToLeastCount } from '../../core/validation';
import {
  createLabScene3D,
  createLabelSprite,
  isWebGLAvailable,
  type CameraPreset,
} from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.3, 6.0], target: [0.0, 0.5, 0.0] };

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Galvanometer lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  const emfV = 2.0;
  let trueGOhm = Math.round(70 + rng() * 60); // 70 - 130 ohm
  let trueK = Number(((1.5 + rng() * 1.2) * 1e-5).toFixed(6)); // A/div
  let rOhm = 5000;
  let sOhm = 100;
  let k1Closed = false;
  let k2Closed = false;
  let loggedCount = 0;

  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">Full Screen</button>
      </div>
    </div>
    <div class="sim-controls">
      <div class="sim-readout-strip">
        <span class="sim-pill">R: <strong data-r="r">5000</strong> Ω</span>
        <span class="sim-pill">S: <strong data-r="s">100</strong> Ω</span>
        <span class="sim-pill">Deflection: <strong data-r="th">0.0</strong> div</span>
        <span class="sim-pill">Logged: <strong data-r="cnt">0/3</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <label class="sim-focus-slider" style="max-width:190px;">
            <span>High R</span>
            <input type="range" min="1000" max="10000" step="100" value="5000" data-ctrl="r" />
          </label>
          <label class="sim-focus-slider" style="max-width:170px;">
            <span>Shunt S</span>
            <input type="range" min="20" max="250" step="1" value="100" data-ctrl="s" />
          </label>
          <button type="button" class="btn btn-sm" data-act="k1">K1: OPEN</button>
          <button type="button" class="btn btn-sm" data-act="k2">K2: OPEN</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log Set</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const rInput = root.querySelector<HTMLInputElement>('[data-ctrl="r"]')!;
  const sInput = root.querySelector<HTMLInputElement>('[data-ctrl="s"]')!;
  const k1Btn = root.querySelector<HTMLButtonElement>('[data-act="k1"]')!;
  const k2Btn = root.querySelector<HTMLButtonElement>('[data-act="k2"]')!;
  const rR = root.querySelector<HTMLElement>('[data-r="r"]')!;
  const rS = root.querySelector<HTMLElement>('[data-r="s"]')!;
  const rTh = root.querySelector<HTMLElement>('[data-r="th"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Galvanometer Half-Deflection Method',
    subtitle: 'Find galvanometer coil resistance G and figure of merit k by pushing keys K1 & K2 and tuning shunt S to exactly half deflection.',
    bullets: [
      '<strong>1. Full Deflection:</strong> Keep <strong>K2 OPEN</strong>, set high R, push <strong>K1</strong> in and note θ.',
      '<strong>2. Half Deflection:</strong> Push <strong>K2</strong> in and dial shunt <strong>S</strong> until needle drops to θ/2.',
      '<strong>3. Repeat 3 Times:</strong> Log 3 sets at different R values to compute mean G and k.',
    ],
  });

  // Live Weston Galvanometer dial
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 256;
  gCanvas.height = 170;
  const gCtx = gCanvas.getContext('2d')!;
  const gTex = new THREE.CanvasTexture(gCanvas);
  gTex.colorSpace = THREE.SRGBColorSpace;
  const gBox = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.25, 0.72), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
  gBox.position.set(0, 0.65, -0.75);
  const gFace = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.94), new THREE.MeshBasicMaterial({ map: gTex }));
  gFace.position.set(0, 0.72, -0.38);
  lab.scene.add(gBox, gFace);

  const k1Plug = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.35, 16), new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.8 }));
  k1Plug.position.set(-1.35, 0.55, 0.85);
  const k2Plug = k1Plug.clone();
  k2Plug.position.x = 1.35;
  const k1Lbl = createLabelSprite('Key K1 (Series)', 'rgba(15,23,42,0.9)');
  k1Lbl.position.set(-1.35, 1.05, 0.85);
  const k2Lbl = createLabelSprite('Key K2 (Shunt)', 'rgba(15,23,42,0.9)');
  k2Lbl.position.set(1.35, 1.05, 0.85);
  lab.scene.add(k1Plug, k2Plug, k1Lbl, k2Lbl);

  lab.registerInteractive(k1Plug, 'k1', 'Click: Toggle Series Plug Key K1');
  lab.registerInteractive(k2Plug, 'k2', 'Click: Toggle Shunt Plug Key K2');

  const computeDefl = (closed1: boolean, closed2: boolean) => {
    if (!closed1) return { div: 0, overload: false };
    if (!closed2) {
      const iG = emfV / (rOhm + trueGOhm);
      const div = iG / trueK;
      return { div: clamp(div, 0, 32), overload: div > 30 };
    }
    const rPar = (trueGOhm * sOhm) / (trueGOhm + sOhm);
    const iTot = emfV / (rOhm + rPar);
    const iG = iTot * (sOhm / (trueGOhm + sOhm));
    const div = iG / trueK;
    return { div: clamp(div, 0, 32), overload: div > 30 };
  };

  const drawDial = (val: number) => {
    gCtx.fillStyle = '#f8fafc';
    gCtx.fillRect(0, 0, 256, 170);
    const cx = 128;
    const cy = 148;
    const rad = 108;
    gCtx.strokeStyle = '#1e293b';
    gCtx.lineWidth = 3;
    gCtx.beginPath();
    gCtx.arc(cx, cy, rad, Math.PI * 1.15, Math.PI * 1.85);
    gCtx.stroke();
    gCtx.font = '700 12px ui-monospace';
    gCtx.fillStyle = '#0f172a';
    gCtx.textAlign = 'center';
    for (let d = 0; d <= 30; d += 5) {
      const a = Math.PI * 1.15 + (d / 30) * Math.PI * 0.7;
      gCtx.fillText(String(d), cx + Math.cos(a) * (rad - 20), cy + Math.sin(a) * (rad - 20) + 4);
    }
    const na = Math.PI * 1.15 + clamp(val / 30, 0, 1.05) * Math.PI * 0.7;
    gCtx.strokeStyle = val > 30 ? '#dc2626' : '#0f766e';
    gCtx.lineWidth = 4;
    gCtx.beginPath();
    gCtx.moveTo(cx, cy);
    gCtx.lineTo(cx + Math.cos(na) * (rad - 8), cy + Math.sin(na) * (rad - 8));
    gCtx.stroke();
    gCtx.fillStyle = '#0f172a';
    gCtx.font = '700 16px ui-monospace';
    gCtx.fillText(`${formatFixed(val, 1)} div`, cx, 118);
    gTex.needsUpdate = true;
  };

  const toggleK1 = () => {
    k1Closed = !k1Closed;
    k1Btn.textContent = k1Closed ? 'K1: CLOSED' : 'K1: OPEN';
    k1Btn.classList.toggle('btn-primary', k1Closed);
    if (k1Closed && computeDefl(true, false).overload) {
      ctx.onFaultTrigger('r-too-low', 'Series R too low — galvanometer needle slammed off-scale!');
      guide.showToast('Overload! Raise high R before closing K1.', 'danger');
    }
  };
  const toggleK2 = () => {
    k2Closed = !k2Closed;
    k2Btn.textContent = k2Closed ? 'K2: CLOSED' : 'K2: OPEN';
    k2Btn.classList.toggle('btn-primary', k2Closed);
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onInteract((id) => {
    if (id === 'k1') toggleK1();
    else if (id === 'k2') toggleK2();
  });

  lab.onTick((dt) => {
    k1Plug.position.y = THREE.MathUtils.lerp(k1Plug.position.y, k1Closed ? 0.2 : 0.62, dt * 12);
    k2Plug.position.y = THREE.MathUtils.lerp(k2Plug.position.y, k2Closed ? 0.2 : 0.62, dt * 12);
    const cur = computeDefl(k1Closed, k2Closed);
    const full = computeDefl(true, false);
    drawDial(cur.div);
    rR.textContent = String(rOhm);
    rS.textContent = String(sOhm);
    rTh.textContent = formatFixed(cur.div, 1);
    rCnt.textContent = `${loggedCount}/3`;

    if (loggedCount < 3) {
      const targetHalf = full.div / 2;
      const isHalf = k1Closed && k2Closed && Math.abs(cur.div - targetHalf) <= 0.4;
      lab.setBeaconTarget(!k1Closed ? k1Plug : !k2Closed ? k2Plug : null, isHalf ? 0x22c55e : 0x38bdf8);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 2,
        title: !k1Closed ? 'Close K1 First' : !k2Closed ? `Full θ = ${formatFixed(full.div, 1)} div` : isHalf ? 'Exact Half Deflection!' : `Tune S toward ${formatFixed(targetHalf, 1)} div`,
        action: !k1Closed ? 'Click plug K1 (with high R) to note full deflection θ.' : !k2Closed ? 'Now close shunt key K2 and adjust S to reach θ/2.' : isHalf ? 'Click Log Set!' : `Current: ${formatFixed(cur.div, 1)} div (target ${formatFixed(targetHalf, 1)} div).`,
        tone: isHalf ? 'success' : 'info',
        progressPct: 15 + loggedCount * 28,
      });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 2, totalSteps: 2, title: 'Complete!', action: 'Check mean G and k in Tab 4.', tone: 'success', progressPct: 100 });
    }
  });

  rInput.addEventListener('input', () => { rOhm = Number(rInput.value); ctx.onStepComplete('set-r'); });
  sInput.addEventListener('input', () => { sOhm = Number(sInput.value); });
  k1Btn.addEventListener('click', toggleK1);
  k2Btn.addEventListener('click', toggleK2);

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    const full = computeDefl(true, false);
    const shunted = computeDefl(true, true);
    if (!k1Closed || !k2Closed || full.overload) {
      guide.showToast('Close K1 and K2 with valid deflection first!', 'warning');
      return;
    }
    if (Math.abs(shunted.div - full.div / 2) > 0.6) {
      ctx.onFaultTrigger('not-half-defl', 'Logged S before reaching exact half deflection θ/2!');
      guide.showToast('Adjust Shunt S until needle sits at exactly θ/2!', 'warning');
      return;
    }
    const gObs = snapToLeastCount((rOhm * sOhm) / (rOhm - sOhm) + randomGaussian(rng, 0, 0.8), 0.1);
    ctx.onLogRow('galv-readings', {
      rOhm,
      thetaDiv: Number(formatFixed(full.div, 1)),
      sOhm,
      gOhm: Number(formatFixed(gObs, 1)),
    });
    loggedCount += 1;
    ctx.onStepComplete('shunt-half');
    if (loggedCount >= 3) ctx.onStepComplete('log-trials');
    guide.showToast(`Logged #${loggedCount}: R=${rOhm} Ω, θ=${formatFixed(full.div, 1)}, S=${sOhm} Ω -> G=${formatFixed(gObs, 1)} Ω`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      gTex.dispose();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') rng = createSeededRng(newSeed);
      trueGOhm = Math.round(70 + rng() * 60);
      trueK = Number(((1.5 + rng() * 1.2) * 1e-5).toFixed(6));
      rOhm = 5000; sOhm = 100; k1Closed = false; k2Closed = false; loggedCount = 0;
      rInput.value = '5000'; sInput.value = '100';
      k1Btn.textContent = 'K1: OPEN'; k2Btn.textContent = 'K2: OPEN';
      ctx.onClearFault();
      guide.showToast('New randomized galvanometer loaded!', 'info');
    },
  };
}
