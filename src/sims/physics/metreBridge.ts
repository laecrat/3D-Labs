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
const WIRE_LEFT_X = -2.4;
const WIRE_RIGHT_X = 2.4;

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Metre Bridge lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  let trueXOhm = Number((4.5 + rng() * 8.5).toFixed(2));
  let knownROhm = 5.0;
  let jockeyCm = 50;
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
        <span class="sim-pill">Known R: <strong data-r="rbox">5.0</strong> Ω</span>
        <span class="sim-pill">Jockey l: <strong data-r="l">50.0</strong> cm</span>
        <span class="sim-pill">Galv: <strong data-r="g">0.0</strong> div</span>
        <span class="sim-pill">Logged: <strong data-r="cnt">0/3</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <label class="sim-focus-slider" style="max-width:240px;">
            <span>Resistance Box R (<strong data-r="rsl">5.0</strong> Ω)</span>
            <input type="range" min="1" max="20" step="0.5" value="5" data-ctrl="rbox" />
          </label>
          <span class="sim-focus-label">Drag <strong>Teal Jockey</strong> to zero the needle!</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log Null Reading</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const rInput = root.querySelector<HTMLInputElement>('[data-ctrl="rbox"]')!;
  const rRbox = root.querySelector<HTMLElement>('[data-r="rbox"]')!;
  const rRsl = root.querySelector<HTMLElement>('[data-r="rsl"]')!;
  const rL = root.querySelector<HTMLElement>('[data-r="l"]')!;
  const rG = root.querySelector<HTMLElement>('[data-r="g"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Metre Bridge: Unknown Resistance & Resistivity',
    subtitle: 'Pick known resistance R in the box and physically slide the jockey along the 100 cm wire to find the Wheatstone null point.',
    bullets: [
      '<strong>1. Select R:</strong> Slide the Resistance Box dial so the null point lies between 30 cm and 70 cm.',
      '<strong>2. Find Null:</strong> Drag the <em>Teal Jockey</em> left-right along the 100 cm wire until the galvanometer needle centers at 0.',
      '<strong>3. Repeat 3 Times:</strong> Log 3 readings at different R values to average unknown resistance X.',
    ],
  });

  // Wooden metre bridge base
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 0.24, 1.8),
    new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.78 })
  );
  board.position.y = 0.12;
  board.receiveShadow = true;
  lab.scene.add(board);

  // Metre scale ruler strip
  const scaleStrip = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 0.03, 0.26),
    new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.6 })
  );
  scaleStrip.position.set(0, 0.255, 0.42);
  lab.scene.add(scaleStrip);

  // 100 cm constantan wire
  const wireMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, 4.8, 12),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 })
  );
  wireMesh.rotation.z = Math.PI / 2;
  wireMesh.position.set(0, 0.28, 0.65);
  lab.scene.add(wireMesh);

  // Thick copper L-strips
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, metalness: 0.78, roughness: 0.25 });
  const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.55), copperMat);
  stripL.position.set(-2.05, 0.26, -0.35);
  const stripM = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.26), copperMat);
  stripM.position.set(0, 0.26, -0.5);
  const stripR = stripL.clone();
  stripR.position.x = 2.05;
  lab.scene.add(stripL, stripM, stripR);

  // Resistance box & unknown wire coil labels
  const rBoxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.48, 0.62), new THREE.MeshStandardMaterial({ color: 0x334155 }));
  rBoxMesh.position.set(1.15, 0.48, -0.95);
  const rLbl = createLabelSprite('Known R Box', 'rgba(15,23,42,0.9)');
  rLbl.position.set(1.15, 1.0, -0.95);
  const xLbl = createLabelSprite('Unknown Wire X', 'rgba(180,83,9,0.9)');
  xLbl.position.set(-1.15, 0.92, -0.95);
  lab.scene.add(rBoxMesh, rLbl, xLbl);

  // Live center-zero Galvanometer dial
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 256;
  gCanvas.height = 170;
  const gCtx = gCanvas.getContext('2d')!;
  const gTex = new THREE.CanvasTexture(gCanvas);
  gTex.colorSpace = THREE.SRGBColorSpace;
  const galvBox = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.95, 0.62), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
  galvBox.position.set(0, 0.65, -1.75);
  const galvFace = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.72), new THREE.MeshBasicMaterial({ map: gTex }));
  galvFace.position.set(0, 0.72, -1.43);
  lab.scene.add(galvBox, galvFace);

  const drawGalv = (div: number) => {
    gCtx.fillStyle = '#f8fafc';
    gCtx.fillRect(0, 0, 256, 170);
    const cx = 128;
    const cy = 142;
    const r = 100;
    gCtx.strokeStyle = '#1e293b';
    gCtx.lineWidth = 3;
    gCtx.beginPath();
    gCtx.arc(cx, cy, r, Math.PI * 1.2, Math.PI * 1.8);
    gCtx.stroke();
    gCtx.font = '700 13px ui-monospace';
    gCtx.fillStyle = '#0f172a';
    gCtx.textAlign = 'center';
    gCtx.fillText('0', cx, 36);
    gCtx.fillText('-30', 38, 92);
    gCtx.fillText('+30', 218, 92);
    const ratio = clamp(div / 30, -1, 1);
    const a = -Math.PI / 2 + ratio * (Math.PI * 0.3);
    gCtx.strokeStyle = Math.abs(div) < 0.6 ? '#15803d' : '#dc2626';
    gCtx.lineWidth = 4;
    gCtx.beginPath();
    gCtx.moveTo(cx, cy);
    gCtx.lineTo(cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10));
    gCtx.stroke();
    gCtx.fillStyle = '#0f172a';
    gCtx.font = '800 18px system-ui';
    gCtx.fillText('G', cx, 118);
    gTex.needsUpdate = true;
  };

  // Draggable Teal Jockey
  const jockey = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.36, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.3 })
  );
  jockey.position.set(0, 0.44, 0.65);
  jockey.castShadow = true;
  lab.scene.add(jockey);

  lab.registerDraggable(jockey, {
    id: 'jockey',
    label: 'Slide Jockey along 100 cm wire to find null',
    carryY: 0.44,
    constrain: (pos) => {
      const x = clamp(pos.x, WIRE_LEFT_X, WIRE_RIGHT_X);
      jockeyCm = ((x - WIRE_LEFT_X) / (WIRE_RIGHT_X - WIRE_LEFT_X)) * 100;
      return new THREE.Vector3(x, 0.44, 0.65);
    },
  });

  const getTrueNullCm = () => (100 * trueXOhm) / (trueXOhm + knownROhm);
  const getDeflection = () => {
    const nullCm = getTrueNullCm();
    return clamp((jockeyCm - nullCm) * 0.95, -30, 30);
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick(() => {
    const defl = getDeflection();
    drawGalv(defl);
    rRbox.textContent = formatFixed(knownROhm, 1);
    rRsl.textContent = formatFixed(knownROhm, 1);
    rL.textContent = formatFixed(jockeyCm, 1);
    rG.textContent = formatFixed(defl, 1);
    rCnt.textContent = `${loggedCount}/3`;

    if (loggedCount < 3) {
      const nullCm = getTrueNullCm();
      const balanced = Math.abs(defl) < 0.7;
      lab.setBeaconTarget(balanced ? null : jockey, balanced ? 0x22c55e : 0x38bdf8);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 2,
        title: balanced ? 'Null Point Found!' : `Find Balance (${loggedCount}/3)`,
        action: balanced
          ? 'Galvanometer reads 0! Click Log Null Reading, then pick a new R.'
          : nullCm < 25 || nullCm > 75
            ? 'Adjust R so the balance falls between 30 cm and 70 cm.'
            : 'Slide the Teal Jockey until G reads 0.0 div.',
        tone: balanced ? 'success' : nullCm < 25 || nullCm > 75 ? 'warning' : 'info',
        progressPct: 15 + loggedCount * 28,
      });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 2, totalSteps: 2, title: 'Complete!', action: 'View mean unknown resistance X in Tab 4.', tone: 'success', progressPct: 100 });
    }
  });

  rInput.addEventListener('input', () => {
    knownROhm = Number(rInput.value);
    ctx.onStepComplete('pick-r');
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    const defl = getDeflection();
    if (Math.abs(defl) >= 1.5) {
      ctx.onFaultTrigger('non-null-log', 'Logged length while galvanometer still showed deflection!');
      guide.showToast('Not at null point! Slide jockey until G reads ~0.', 'warning');
      return;
    }
    const obsL = clamp(snapToLeastCount(jockeyCm + randomGaussian(rng, 0, 0.15), 0.1), 1, 99);
    if (obsL < 20 || obsL > 80) {
      ctx.onFaultTrigger('end-zone-null', 'Null point near wire ends amplifies end-resistance error!');
    } else {
      ctx.onClearFault();
    }
    const xCalc = (knownROhm * obsL) / (100 - obsL);
    ctx.onLogRow('mb-readings', {
      rBoxOhm: Number(formatFixed(knownROhm, 1)),
      nullCm: Number(formatFixed(obsL, 1)),
      xOhm: Number(formatFixed(xCalc, 2)),
    });
    loggedCount += 1;
    ctx.onStepComplete('find-null');
    if (loggedCount >= 3) {
      ctx.onStepComplete('log-trials');
      ctx.onStepComplete('measure-d');
    }
    guide.showToast(`Logged #${loggedCount}: R=${formatFixed(knownROhm, 1)} Ω, l=${formatFixed(obsL, 1)} cm -> X=${formatFixed(xCalc, 2)} Ω`, 'success');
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
      trueXOhm = Number((4.5 + rng() * 8.5).toFixed(2));
      knownROhm = 5.0;
      rInput.value = '5';
      jockeyCm = 50;
      jockey.position.x = 0;
      loggedCount = 0;
      ctx.onClearFault();
      lab.focusCamera(CAM_BENCH);
      guide.showToast('New randomized unknown wire loaded!', 'info');
    },
  };
}
