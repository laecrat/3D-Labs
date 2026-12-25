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

const CAM_BENCH: CameraPreset = { pos: [0.0, 2.7, 6.2], target: [0.0, 0.7, 0.0] };
const CAM_TOP: CameraPreset = { pos: [0.0, 5.4, 2.0], target: [0.0, 0.4, 0.0] };

// Scale mapping: mirror pole sits at x = -2.4 in world units; 100 cm = 4.8 world units
const MIRROR_X = -2.4;
const CM_TO_WU = 0.048;

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Concave Mirror lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  let trueFCm = -(14 + Math.round(rng() * 60) / 10); // -14.0 to -20.0 cm
  let objDistCm = 36; // magnitude |u|
  let scrDistCm = 32; // magnitude |v|
  let loggedCount = 0;

  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn" data-cam="bench">Bench</button>
        <button type="button" class="lab3d-cam-btn" data-cam="top">Scale</button>
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">Full Screen</button>
      </div>
    </div>
    <div class="sim-controls">
      <div class="sim-readout-strip">
        <span class="sim-pill">u = <strong data-r="u">-36.0</strong> cm</span>
        <span class="sim-pill">v = <strong data-r="v">-32.0</strong> cm</span>
        <span class="sim-pill">Sharpness: <strong data-r="sharp">0%</strong></span>
        <span class="sim-pill">Logged: <strong data-r="cnt">0/5</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <span class="sim-focus-label">Drag <strong>Object (Candle)</strong> &amp; <strong>White Screen</strong> along the optical bench!</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log (u, v)</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const rU = root.querySelector<HTMLElement>('[data-r="u"]')!;
  const rV = root.querySelector<HTMLElement>('[data-r="v"]')!;
  const rSharp = root.querySelector<HTMLElement>('[data-r="sharp"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'wood' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Concave Mirror Focal Length (u-v Bench)',
    subtitle: 'Slide the illuminated object and white screen directly along the 3D optical bench until the inverted image snaps razor-sharp!',
    bullets: [
      '<strong>1. Position Object:</strong> Drag the <em>Candle Upright</em> along the steel rail to at least 5 positions beyond F.',
      '<strong>2. Focus Screen:</strong> Drag the <em>White Screen Upright</em> until the inverted image on it is sharp (>= 92%).',
      '<strong>3. Sign Convention:</strong> Real objects &amp; images in front of the mirror have negative u, v, and f!',
    ],
  });

  // Optical bench rails
  const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 });
  const rail1 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.14, 0.16), railMat);
  rail1.position.set(0.2, 0.18, -0.22);
  const rail2 = rail1.clone();
  rail2.position.z = 0.22;
  const benchScale = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 0.08, 0.65),
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.7 })
  );
  benchScale.position.set(0.2, 0.04, 0);
  lab.scene.add(rail1, rail2, benchScale);

  // Concave Mirror Upright (fixed at MIRROR_X)
  const mirrorGroup = new THREE.Group();
  mirrorGroup.position.set(MIRROR_X, 0.25, 0);
  const mBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.68), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
  const mStand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.82, 12), railMat);
  mStand.position.y = 0.48;
  const mDish = new THREE.Mesh(
    new THREE.SphereGeometry(0.9, 24, 16, Math.PI * 0.8, Math.PI * 0.4, Math.PI * 0.34, Math.PI * 0.32),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.96, roughness: 0.06, side: THREE.DoubleSide })
  );
  mDish.position.set(0.86, 0.92, 0);
  const mLbl = createLabelSprite('Concave Mirror', 'rgba(15,23,42,0.9)');
  mLbl.position.set(0, 1.55, 0);
  mirrorGroup.add(mBase, mStand, mDish, mLbl);
  lab.scene.add(mirrorGroup);

  // Draggable Object (Candle/Pin)
  const objGroup = new THREE.Group();
  objGroup.position.set(MIRROR_X + objDistCm * CM_TO_WU, 0.25, 0);
  objGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.62), new THREE.MeshStandardMaterial({ color: 0x0f766e })));
  const oRod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 10), railMat);
  oRod.position.y = 0.42;
  const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.28, 12), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
  flameMesh.position.y = 0.92;
  const oLbl = createLabelSprite('Object (Drag)', 'rgba(15,118,110,0.9)');
  oLbl.position.set(0, 1.35, 0);
  objGroup.add(oRod, flameMesh, oLbl);
  lab.scene.add(objGroup);

  // Draggable White Screen with live canvas texture showing blurred/sharp inverted flame!
  const scrCanvas = document.createElement('canvas');
  scrCanvas.width = 128;
  scrCanvas.height = 160;
  const scrCtx = scrCanvas.getContext('2d')!;
  const scrTex = new THREE.CanvasTexture(scrCanvas);
  scrTex.colorSpace = THREE.SRGBColorSpace;

  const scrGroup = new THREE.Group();
  scrGroup.position.set(MIRROR_X + scrDistCm * CM_TO_WU, 0.25, 0);
  scrGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.62), new THREE.MeshStandardMaterial({ color: 0x2563eb })));
  const sRod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.56, 10), railMat);
  sRod.position.y = 0.34;
  const sBoard = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.78, 0.62), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  sBoard.position.y = 0.92;
  const sFace = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.74), new THREE.MeshBasicMaterial({ map: scrTex }));
  sFace.rotation.y = -Math.PI / 2;
  sFace.position.set(-0.025, 0.92, 0);
  const sLbl = createLabelSprite('Screen (Drag)', 'rgba(37,99,235,0.9)');
  sLbl.position.set(0, 1.55, 0);
  scrGroup.add(sRod, sBoard, sFace, sLbl);
  lab.scene.add(scrGroup);

  const getRealImage = () => {
    const fAbs = Math.abs(trueFCm);
    if (objDistCm <= fAbs + 0.8) return { virtual: true, vMag: NaN, sharpness: 0 };
    const vMag = (objDistCm * fAbs) / (objDistCm - fAbs);
    const err = Math.abs(scrDistCm - vMag);
    const sharpness = clamp(100 - err * 12, 0, 100);
    return { virtual: false, vMag, sharpness };
  };

  lab.registerDraggable(objGroup, {
    id: 'obj-upright',
    label: 'Slide Object along optical bench',
    carryY: 0.25,
    constrain: (pos) => {
      const x = clamp(pos.x, MIRROR_X + 10 * CM_TO_WU, MIRROR_X + 95 * CM_TO_WU);
      objDistCm = (x - MIRROR_X) / CM_TO_WU;
      return new THREE.Vector3(x, 0.25, 0);
    },
  });

  lab.registerDraggable(scrGroup, {
    id: 'scr-upright',
    label: 'Slide Screen to focus inverted image',
    carryY: 0.25,
    constrain: (pos) => {
      const x = clamp(pos.x, MIRROR_X + 12 * CM_TO_WU, MIRROR_X + 105 * CM_TO_WU);
      scrDistCm = (x - MIRROR_X) / CM_TO_WU;
      return new THREE.Vector3(x, 0.25, 0);
    },
  });

  const drawScreen = () => {
    const { virtual, sharpness } = getRealImage();
    scrCtx.fillStyle = '#f8fafc';
    scrCtx.fillRect(0, 0, 128, 160);
    if (virtual) {
      scrCtx.fillStyle = '#ef4444';
      scrCtx.font = '700 13px system-ui';
      scrCtx.textAlign = 'center';
      scrCtx.fillText('VIRTUAL', 64, 74);
      scrCtx.fillText('Move u > |f|', 64, 96);
    } else {
      const blur = Math.max(0, (100 - sharpness) * 0.16);
      scrCtx.save();
      scrCtx.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : 'none';
      scrCtx.fillStyle = `rgba(249, 115, 22, ${(0.25 + (sharpness / 100) * 0.72).toFixed(2)})`;
      scrCtx.beginPath();
      // Inverted flame tip pointing down
      scrCtx.moveTo(64, 122);
      scrCtx.quadraticCurveTo(44, 78, 64, 48);
      scrCtx.quadraticCurveTo(84, 78, 64, 122);
      scrCtx.fill();
      scrCtx.restore();
    }
    scrTex.needsUpdate = true;
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick(() => {
    drawScreen();
    const { virtual, sharpness } = getRealImage();
    rU.textContent = `-${formatFixed(objDistCm, 1)}`;
    rV.textContent = `-${formatFixed(scrDistCm, 1)}`;
    rSharp.textContent = virtual ? 'VIRTUAL' : `${Math.round(sharpness)}%`;
    rCnt.textContent = `${loggedCount}/5`;

    if (virtual) {
      lab.setBeaconTarget(objGroup, 0xef4444);
      guide.updateQuest({ stepNumber: 1, totalSteps: 3, title: 'Virtual Image Zone!', action: 'Drag the Object farther right beyond F to form a real image.', tone: 'danger', progressPct: 20 });
    } else if (loggedCount < 5) {
      lab.setBeaconTarget(sharpness >= 90 ? null : scrGroup, sharpness >= 90 ? 0x22c55e : 0xf59e0b);
      guide.updateQuest({
        stepNumber: 2,
        totalSteps: 3,
        title: sharpness >= 90 ? 'Sharp Image Found!' : `Focus Screen (${loggedCount}/5 logged)`,
        action: sharpness >= 90 ? 'Click Log (u, v), then drag Object to a new position!' : 'Slide the blue White Screen until sharpness reaches >= 92%.',
        tone: sharpness >= 90 ? 'success' : 'info',
        progressPct: 20 + loggedCount * 16,
      });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 3, totalSteps: 3, title: 'Complete!', action: 'Check mean focal length f and u-v curve in Tab 4.', tone: 'success', progressPct: 100 });
    }
  });

  root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => lab.focusCamera(btn.dataset['cam'] === 'top' ? CAM_TOP : CAM_BENCH));
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    const { virtual, sharpness } = getRealImage();
    if (virtual) {
      ctx.onFaultTrigger('virtual-image-zone', 'Object is inside focal length F; no real image forms.');
      guide.showToast('Move Object beyond F before logging!', 'danger');
      return;
    }
    if (sharpness < 85) {
      ctx.onFaultTrigger('blurred-screen', 'Screen image was blurred! Adjust screen closer to true focus.');
      guide.showToast('Image is blurred! Slide screen until sharp (>= 85%).', 'warning');
      return;
    }
    const u = -snapToLeastCount(objDistCm + randomGaussian(rng, 0, 0.12), 0.1);
    const v = -snapToLeastCount(scrDistCm + randomGaussian(rng, 0, 0.15), 0.1);
    const f = (u * v) / (u + v);
    ctx.onLogRow('uv-readings', {
      uCm: Number(formatFixed(u, 1)),
      vCm: Number(formatFixed(v, 1)),
      fCm: Number(formatFixed(f, 2)),
    });
    loggedCount += 1;
    ctx.onStepComplete('find-rough-f');
    ctx.onStepComplete('drag-object');
    ctx.onStepComplete('focus-screen');
    if (loggedCount >= 5) ctx.onStepComplete('compute-f');
    guide.showToast(`Logged #${loggedCount}: u=${formatFixed(u, 1)}, v=${formatFixed(v, 1)}, f=${formatFixed(f, 2)} cm`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      scrTex.dispose();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') rng = createSeededRng(newSeed);
      trueFCm = -(14 + Math.round(rng() * 60) / 10);
      objDistCm = 36;
      scrDistCm = 32;
      objGroup.position.x = MIRROR_X + objDistCm * CM_TO_WU;
      scrGroup.position.x = MIRROR_X + scrDistCm * CM_TO_WU;
      loggedCount = 0;
      ctx.onClearFault();
      lab.focusCamera(CAM_BENCH);
      guide.showToast('New randomized concave mirror loaded!', 'info');
    },
  };
}
