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

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.6, 6.2], target: [0.0, 0.35, 0.0] };
const WIRE_L = -2.4;
const WIRE_R = 2.4;

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Potentiometer lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  let trueIntR = Number((1.4 + rng() * 3.2).toFixed(2));
  const cellEmfV = 1.48;
  const driverGradVPerCm = 0.0044; // 1.48 V balances around 336 cm
  let shuntROhm = 5.0;
  let k2Closed = false;
  let k2OpenTime = 0;
  let jockeyCm = 250; // 0..400 cm
  let savedL1Cm: number | null = null;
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
        <span class="sim-pill">K2: <strong data-r="k2">OPEN</strong></span>
        <span class="sim-pill">Shunt R: <strong data-r="r">5.0</strong> Ω</span>
        <span class="sim-pill">l: <strong data-r="l">250.0</strong> cm</span>
        <span class="sim-pill">G: <strong data-r="g">0.0</strong> div</span>
        <span class="sim-pill">l₁: <strong data-r="l1">-</strong></span>
        <span class="sim-pill">Logged: <strong data-r="cnt">0/3</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <label class="sim-focus-slider" style="max-width:190px;">
            <span>Shunt R</span>
            <input type="range" min="2" max="15" step="0.5" value="5" data-ctrl="r" />
          </label>
          <button type="button" class="btn btn-sm" data-act="k2">Push K2 Plug</button>
          <button type="button" class="btn btn-sm" data-act="save-l1">Save l₁ (Open)</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log (R, l₁, l₂)</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const rInput = root.querySelector<HTMLInputElement>('[data-ctrl="r"]')!;
  const k2Btn = root.querySelector<HTMLButtonElement>('[data-act="k2"]')!;
  const rK2 = root.querySelector<HTMLElement>('[data-r="k2"]')!;
  const rR = root.querySelector<HTMLElement>('[data-r="r"]')!;
  const rL = root.querySelector<HTMLElement>('[data-r="l"]')!;
  const rG = root.querySelector<HTMLElement>('[data-r="g"]')!;
  const rL1 = root.querySelector<HTMLElement>('[data-r="l1"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'wood' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Potentiometer: Internal Resistance of a Cell',
    subtitle: 'Find open-circuit balance length l₁ with K2 open, then close shunt key K2 and slide the jockey to find shorter length l₂.',
    bullets: [
      '<strong>1. Find l₁:</strong> Keep <strong>K2 OPEN</strong>, slide the jockey until G = 0, click <em>Save l₁</em>.',
      '<strong>2. Close K2:</strong> Set Shunt R, push K2 IN, and slide jockey left to locate shorter null l₂.',
      '<strong>3. Avoid Polarization:</strong> Log promptly and open K2 between trials!',
    ],
  });

  // 4-wire potentiometer board
  const board = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 1.9), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.78 }));
  board.position.y = 0.12;
  lab.scene.add(board);
  for (let i = 0; i < 4; i++) {
    const w = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 4.8, 10),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 })
    );
    w.rotation.z = Math.PI / 2;
    w.position.set(0, 0.26, -0.35 + i * 0.3);
    lab.scene.add(w);
  }
  const pLbl = createLabelSprite('400 cm Potentiometer', 'rgba(15,23,42,0.9)');
  pLbl.position.set(-1.3, 0.9, -0.9);
  lab.scene.add(pLbl);

  // Galvanometer dial
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 256;
  gCanvas.height = 160;
  const gCtx = gCanvas.getContext('2d')!;
  const gTex = new THREE.CanvasTexture(gCanvas);
  gTex.colorSpace = THREE.SRGBColorSpace;
  const gBox = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.95, 0.6), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
  gBox.position.set(0.8, 0.65, -1.6);
  const gFace = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.68), new THREE.MeshBasicMaterial({ map: gTex }));
  gFace.position.set(0.8, 0.7, -1.29);
  lab.scene.add(gBox, gFace);

  const jockey = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.38, 0.28), new THREE.MeshStandardMaterial({ color: 0x0d9488 }));
  jockey.position.set(WIRE_L + (jockeyCm / 400) * (WIRE_R - WIRE_L), 0.44, 0.55);
  lab.scene.add(jockey);

  lab.registerDraggable(jockey, {
    id: 'pot-jockey',
    label: 'Slide Jockey along 400 cm scale to zero G',
    carryY: 0.44,
    constrain: (pos) => {
      const x = clamp(pos.x, WIRE_L, WIRE_R);
      jockeyCm = ((x - WIRE_L) / (WIRE_R - WIRE_L)) * 400;
      return new THREE.Vector3(x, 0.44, 0.55);
    },
  });

  const getTrueNullCm = () => {
    if (!k2Closed) return cellEmfV / driverGradVPerCm;
    const polDrop = clamp(k2OpenTime * 0.008, 0, 0.08);
    const vTerm = (cellEmfV - polDrop) * (shuntROhm / (shuntROhm + trueIntR));
    return vTerm / driverGradVPerCm;
  };
  const getDefl = () => clamp((jockeyCm - getTrueNullCm()) * 0.42, -30, 30);

  const drawGalv = (div: number) => {
    gCtx.fillStyle = '#f8fafc';
    gCtx.fillRect(0, 0, 256, 160);
    const cx = 128;
    const cy = 136;
    const rad = 96;
    gCtx.strokeStyle = '#1e293b';
    gCtx.lineWidth = 3;
    gCtx.beginPath();
    gCtx.arc(cx, cy, rad, Math.PI * 1.2, Math.PI * 1.8);
    gCtx.stroke();
    gCtx.fillStyle = '#0f172a';
    gCtx.font = '700 13px ui-monospace';
    gCtx.textAlign = 'center';
    gCtx.fillText('0', cx, 36);
    const a = -Math.PI / 2 + clamp(div / 30, -1, 1) * (Math.PI * 0.3);
    gCtx.strokeStyle = Math.abs(div) < 0.7 ? '#15803d' : '#dc2626';
    gCtx.lineWidth = 4;
    gCtx.beginPath();
    gCtx.moveTo(cx, cy);
    gCtx.lineTo(cx + Math.cos(a) * (rad - 10), cy + Math.sin(a) * (rad - 10));
    gCtx.stroke();
    gTex.needsUpdate = true;
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((dt) => {
    if (k2Closed) {
      k2OpenTime += dt;
      if (k2OpenTime > 12) {
        ctx.onFaultTrigger('k2-polarization', 'K2 left closed too long; cell is polarizing!');
      }
    } else {
      k2OpenTime = Math.max(0, k2OpenTime - dt * 2);
    }
    const defl = getDefl();
    drawGalv(defl);
    rK2.textContent = k2Closed ? 'CLOSED' : 'OPEN';
    rR.textContent = formatFixed(shuntROhm, 1);
    rL.textContent = formatFixed(jockeyCm, 1);
    rG.textContent = formatFixed(defl, 1);
    rL1.textContent = savedL1Cm !== null ? `${formatFixed(savedL1Cm, 1)} cm` : '-';
    rCnt.textContent = `${loggedCount}/3`;

    if (loggedCount < 3) {
      const bal = Math.abs(defl) < 0.8;
      lab.setBeaconTarget(bal ? null : jockey, bal ? 0x22c55e : 0x38bdf8);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 2,
        title: savedL1Cm === null ? 'Find Open Balance l₁' : !k2Closed ? 'Close K2 & Set R' : bal ? 'Null l₂ Found!' : 'Slide Left for l₂',
        action: savedL1Cm === null ? 'With K2 OPEN, slide jockey until G = 0 and click Save l₁.' : !k2Closed ? 'Push K2 Plug IN to shunt the primary cell.' : bal ? 'Click Log (R, l₁, l₂)!' : 'Slide the Teal Jockey until G = 0.',
        tone: bal ? 'success' : 'info',
        progressPct: 15 + loggedCount * 28,
      });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 2, totalSteps: 2, title: 'Complete!', action: 'View mean internal resistance r in Tab 4.', tone: 'success', progressPct: 100 });
    }
  });

  k2Btn.addEventListener('click', () => {
    k2Closed = !k2Closed;
    k2Btn.textContent = k2Closed ? 'Open K2 Plug' : 'Push K2 Plug';
    k2Btn.classList.toggle('btn-primary', k2Closed);
    if (k2Closed) ctx.onStepComplete('set-shunt');
  });
  rInput.addEventListener('input', () => { shuntROhm = Number(rInput.value); });

  root.querySelector('[data-act="save-l1"]')?.addEventListener('click', () => {
    if (k2Closed) {
      guide.showToast('Open K2 first to measure open-circuit l₁!', 'warning');
      return;
    }
    if (Math.abs(getDefl()) >= 1.5) {
      ctx.onFaultTrigger('l2-not-balanced', 'Saved l₁ while galvanometer still showed deflection!');
      guide.showToast('Balance G to zero before saving l₁.', 'warning');
      return;
    }
    savedL1Cm = snapToLeastCount(jockeyCm + randomGaussian(rng, 0, 0.3), 0.1);
    ctx.onStepComplete('find-l1');
    guide.showToast(`Saved l₁ = ${formatFixed(savedL1Cm, 1)} cm! Now push K2 Plug IN.`, 'success');
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    if (savedL1Cm === null || !k2Closed) {
      guide.showToast('Save l₁ (K2 open), then close K2 to log l₂!', 'warning');
      return;
    }
    if (Math.abs(getDefl()) >= 1.5) {
      ctx.onFaultTrigger('l2-not-balanced', 'Logged l₂ while galvanometer still showed deflection!');
      guide.showToast('Slide jockey until G reads ~0 before logging!', 'warning');
      return;
    }
    const l2 = snapToLeastCount(jockeyCm + randomGaussian(rng, 0, 0.3), 0.1);
    const rCalc = (shuntROhm * (savedL1Cm - l2)) / l2;
    ctx.onLogRow('pot-readings', {
      rOhm: Number(formatFixed(shuntROhm, 1)),
      l1Cm: Number(formatFixed(savedL1Cm, 1)),
      l2Cm: Number(formatFixed(l2, 1)),
      internalROhm: Number(formatFixed(rCalc, 2)),
    });
    loggedCount += 1;
    ctx.onStepComplete('find-l2');
    if (loggedCount >= 3) ctx.onStepComplete('compute-r');
    guide.showToast(`Logged #${loggedCount}: R=${formatFixed(shuntROhm, 1)} Ω, l₂=${formatFixed(l2, 1)} cm -> r=${formatFixed(rCalc, 2)} Ω`, 'success');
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
      trueIntR = Number((1.4 + rng() * 3.2).toFixed(2));
      shuntROhm = 5.0; rInput.value = '5'; k2Closed = false; k2Btn.textContent = 'Push K2 Plug';
      savedL1Cm = null; loggedCount = 0; jockeyCm = 250;
      ctx.onClearFault();
      guide.showToast('New primary cell loaded!', 'info');
    },
  };
}
