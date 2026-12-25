import * as THREE from 'three';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { clamp, createSeededRng, randomGaussian } from '../../core/math';
import { formatFixed, snapToLeastCount } from '../../core/validation';
import {
  createGlassMaterial,
  createLabScene3D,
  createLabelSprite,
  createPourStream,
  isWebGLAvailable,
  type CameraPreset,
} from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.8, 5.2], target: [0.0, 0.45, 0.0] };
const CAM_TOP: CameraPreset = { pos: [0.0, 4.3, 0.85], target: [0.0, 0.25, 0.0] };
const POS_HCL_REST = new THREE.Vector3(2.2, 0.0, 0.25);

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Kinetics lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  const baseK = 1480 + rng() * 260; // t ~ k / V_thio (at 50 mL -> ~30 s; at 10 mL -> ~150 s)
  let volThioMl = 50;
  let volWaterMl = 0;
  let reacting = false;
  let elapsedSec = 0;
  let targetTimeSec = 30;
  let pouringHcl = false;
  let loggedCount = 0;

  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn" data-cam="bench">Bench</button>
        <button type="button" class="lab3d-cam-btn" data-cam="top">Top (X)</button>
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">Full Screen</button>
      </div>
    </div>
    <div class="sim-controls">
      <div class="sim-readout-strip">
        <span class="sim-pill">V(Na₂S₂O₃): <strong data-r="vt">50</strong> mL</span>
        <span class="sim-pill">V(H₂O): <strong data-r="vw">0</strong> mL</span>
        <span class="sim-pill">Timer: <strong data-r="time">0.0</strong> s</span>
        <span class="sim-pill">Turbidity: <strong data-r="turb">0%</strong></span>
        <span class="sim-pill">Logged: <strong data-r="cnt">0/4</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <label class="sim-focus-slider" style="max-width:210px;">
            <span>Na₂S₂O₃ (<strong data-r="vtsl">50</strong> mL)</span>
            <input type="range" min="10" max="50" step="10" value="50" data-ctrl="vt" />
          </label>
          <span class="sim-focus-label">Drag <strong>HCl Cylinder</strong> → Flask</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="stop">Stop &amp; Log</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="reset-flask">Next Trial</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const vtInput = root.querySelector<HTMLInputElement>('[data-ctrl="vt"]')!;
  const rVt = root.querySelector<HTMLElement>('[data-r="vt"]')!;
  const rVtsl = root.querySelector<HTMLElement>('[data-r="vtsl"]')!;
  const rVw = root.querySelector<HTMLElement>('[data-r="vw"]')!;
  const rTime = root.querySelector<HTMLElement>('[data-r="time"]')!;
  const rTurb = root.querySelector<HTMLElement>('[data-r="turb"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Thiosulphate + HCl Kinetics (Disappearing X)',
    subtitle: 'Vary Na₂S₂O₃ concentration (keeping total volume 50 mL), drag the HCl cylinder over the flask to pour, and stop the timer when yellow sulphur hides the black X!',
    bullets: [
      '<strong>1. Set Volume:</strong> Pick 50, 40, 30, 20, or 10 mL of 0.1 M Na₂S₂O₃ (water adjusts automatically to total 50 mL).',
      '<strong>2. Pour HCl:</strong> Drag the <em>1.0 M HCl Cylinder</em> above the conical flask to start the reaction and stopwatch.',
      '<strong>3. Watch Top View:</strong> Click <em>Top (X)</em> and press <em>Stop &amp; Log</em> right as the black X vanishes under colloidal sulphur.',
    ],
  });

  // White tile with black X painted on canvas
  const xCanvas = document.createElement('canvas');
  xCanvas.width = 256;
  xCanvas.height = 256;
  const xCtx = xCanvas.getContext('2d')!;
  xCtx.fillStyle = '#ffffff';
  xCtx.fillRect(0, 0, 256, 256);
  xCtx.strokeStyle = '#0f172a';
  xCtx.lineWidth = 26;
  xCtx.beginPath();
  xCtx.moveTo(46, 46); xCtx.lineTo(210, 210);
  xCtx.moveTo(210, 46); xCtx.lineTo(46, 210);
  xCtx.stroke();
  const xTex = new THREE.CanvasTexture(xCanvas);
  xTex.colorSpace = THREE.SRGBColorSpace;
  const tile = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 1.4), new THREE.MeshBasicMaterial({ map: xTex }));
  tile.position.set(0, 0.025, 0);
  lab.scene.add(tile);

  // Conical flask
  const flaskBody = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.56, 0.92, 28, 1, true), createGlassMaterial(0xf8fafc, 0.3));
  flaskBody.position.set(0, 0.51, 0);
  const flaskNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.32, 24, 1, true), createGlassMaterial(0xf8fafc, 0.32));
  flaskNeck.position.set(0, 1.12, 0);
  const liqMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.25, roughness: 0.18 });
  const liqMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.52, 0.42, 26), liqMat);
  liqMesh.position.set(0, 0.26, 0);
  lab.scene.add(flaskBody, flaskNeck, liqMesh);

  // Draggable HCl Cylinder
  const hclCyl = new THREE.Group();
  hclCyl.position.copy(POS_HCL_REST);
  const cBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.78, 18), createGlassMaterial(0xfef3c7, 0.55));
  cBody.position.y = 0.39;
  const cLiq = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.45, 16), new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.7 }));
  cLiq.position.y = 0.24;
  const cLbl = createLabelSprite('1.0 M HCl (5 mL)', 'rgba(180,83,9,0.9)');
  cLbl.position.set(0, 1.05, 0);
  hclCyl.add(cBody, cLiq, cLbl);
  lab.scene.add(hclCyl);

  const pourStream = createPourStream(0xfde68a, 0.025);
  lab.scene.add(pourStream.group);

  const zoneFlask = lab.addSnapZone({
    id: 'flask-mouth',
    pos: new THREE.Vector3(0, 1.25, 0),
    radius: 0.9,
    accepts: ['hcl-cyl'],
    color: 0xf59e0b,
    label: 'Pour 5 mL HCl (starts timer!)',
  });

  const startReaction = () => {
    if (reacting) return;
    reacting = true;
    elapsedSec = 0;
    targetTimeSec = (baseK / Math.max(5, volThioMl)) * (0.95 + rng() * 0.1);
    lab.focusCamera(CAM_TOP);
    guide.showToast('HCl added! Timer running — watch the black X from above!', 'warning');
  };

  lab.registerDraggable(hclCyl, {
    id: 'hcl-cyl',
    label: 'Drag HCl Cylinder over Flask to pour & start timer',
    carryY: 1.5,
    onDragMove: (_pos, zone) => {
      pouringHcl = zone?.id === zoneFlask.id && !reacting;
      hclCyl.rotation.z = pouringHcl ? 0.9 : 0;
      if (pouringHcl) startReaction();
    },
    onDrop: () => {
      pouringHcl = false;
      hclCyl.rotation.z = 0;
      hclCyl.position.copy(POS_HCL_REST);
    },
  });

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((dt, elapsed) => {
    pourStream.update(
      hclCyl.position.clone().add(new THREE.Vector3(-0.24, 0.48, 0)),
      new THREE.Vector3(0, 1.05, 0),
      pouringHcl,
      elapsed
    );

    if (reacting) {
      elapsedSec += dt * 3.0; // gentle 3x real-time acceleration so students don't wait 2.5 minutes!
    }
    const turb = reacting ? clamp(elapsedSec / Math.max(1, targetTimeSec), 0, 1.15) : 0;
    if (turb < 0.05) {
      liqMat.color.setHex(0xe2e8f0);
      liqMat.opacity = 0.22;
    } else {
      liqMat.color.setRGB(0.95, 0.92 - clamp(turb, 0, 1) * 0.15, 0.55 - clamp(turb, 0, 1) * 0.25);
      liqMat.opacity = clamp(0.22 + turb * 0.78, 0.22, 0.98);
    }

    rVt.textContent = String(volThioMl);
    rVtsl.textContent = String(volThioMl);
    rVw.textContent = String(volWaterMl);
    rTime.textContent = formatFixed(elapsedSec, 1);
    rTurb.textContent = `${Math.round(clamp(turb * 100, 0, 100))}%`;
    rCnt.textContent = `${loggedCount}/4`;

    if (!reacting) {
      lab.setBeaconTarget(hclCyl, 0xf59e0b);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 2,
        title: `Trial ${loggedCount + 1}: Mix & Pour HCl`,
        action: `Selected ${volThioMl} mL Na₂S₂O₃ + ${volWaterMl} mL H₂O. Drag HCl Cylinder onto flask!`,
        progressPct: 15 + loggedCount * 22,
      });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({
        stepNumber: 2,
        totalSteps: 2,
        title: turb >= 0.92 ? 'X Mark Vanished!' : 'Reaction in Progress...',
        action: turb >= 0.92 ? 'Click Stop & Log immediately!' : 'Watch colloidal yellow sulphur build up over the black X.',
        tone: turb >= 0.92 ? 'success' : 'warning',
        progressPct: clamp(20 + loggedCount * 22 + turb * 15, 20, 98),
      });
    }
  });

  vtInput.addEventListener('input', () => {
    volThioMl = Number(vtInput.value);
    volWaterMl = 50 - volThioMl;
    ctx.onStepComplete('mix-thio');
  });

  root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => lab.focusCamera(btn.dataset['cam'] === 'top' ? CAM_TOP : CAM_BENCH));
  });

  root.querySelector('[data-act="stop"]')?.addEventListener('click', () => {
    if (!reacting) {
      guide.showToast('Pour HCl into the flask first to start the reaction!', 'warning');
      return;
    }
    const turb = elapsedSec / targetTimeSec;
    if (turb < 0.8) {
      ctx.onFaultTrigger('premature-stop', 'Stopped timer before yellow sulphur hid the black X!');
      guide.showToast('Too early! The black X is still visible.', 'danger');
      return;
    }
    const obsT = snapToLeastCount(elapsedSec + randomGaussian(rng, 0, 0.3), 0.1);
    const invT = 1 / obsT;
    ctx.onLogRow('kinetics-readings', {
      volThioMl,
      volWaterMl,
      timeSec: Number(formatFixed(obsT, 1)),
      rateInvS: Number(formatFixed(invT, 4)),
    });
    loggedCount += 1;
    reacting = false;
    ctx.onStepComplete('add-hcl');
    ctx.onStepComplete('mark-x');
    if (loggedCount >= 4) ctx.onStepComplete('plot-rate');
    guide.showToast(`Logged #${loggedCount}: ${volThioMl} mL -> t=${formatFixed(obsT, 1)} s, 1/t=${formatFixed(invT, 4)} s⁻¹`, 'success');
  });

  root.querySelector('[data-act="reset-flask"]')?.addEventListener('click', () => {
    reacting = false;
    elapsedSec = 0;
    lab.focusCamera(CAM_BENCH);
    guide.showToast('Fresh clear flask ready! Pick a new Na₂S₂O₃ volume.', 'info');
  });

  return {
    dispose: () => {
      disposeFs();
      pourStream.dispose();
      xTex.dispose();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') rng = createSeededRng(newSeed);
      volThioMl = 50; volWaterMl = 0; vtInput.value = '50';
      reacting = false; elapsedSec = 0; loggedCount = 0;
      ctx.onClearFault();
      lab.focusCamera(CAM_BENCH);
      guide.showToast('New kinetics session ready!', 'info');
    },
  };
}
