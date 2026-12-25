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

const KMNO4_MOLAR_MASS = 158.04;
const MOHR_MOLAR_MASS = 392.14;
const TARGET_MASS_G = 4.902; // 250 mL of M/20 (0.050 M) Mohr's salt
const PIPETTE_VOL_ML = 20.0;

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.6, 8.2], target: [0.0, 1.15, 0.0] };
const POS_SPATULA = new THREE.Vector3(-3.3, 0.14, 1.0);
const POS_JAR = new THREE.Vector3(-3.6, 0, -0.5);
const POS_BAL = new THREE.Vector3(-2.4, 0.5, 0.15);
const POS_VOL = new THREE.Vector3(-1.05, 0, 0.05);
const POS_TILE = new THREE.Vector3(1.55, 0.12, 0.05);
const POS_ACID = new THREE.Vector3(3.0, 0, 0.25);

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = "WebGL is required for the 3D Mohr's Salt Titration lab.";
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  let trueKmno4M = Number((0.010 + rng() * 0.005).toFixed(4)); // 20 mL of 0.05 M Fe2+ -> ~13-20 mL KMnO4
  let massG = 0;
  let stdReady = false;
  let oxInFlask = 0;
  let acidInFlask = 0;
  let pouringAcid = false;
  let initialMl = 0;
  let buretteMl = 0;
  let stopcock = 0;
  let pink = 0;
  let mnO2 = 0;
  let trials = 0;
  let dropCooldown = 0;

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
        <span class="sim-pill">Mohr's Mass: <strong data-r="mass">0.000</strong> / 4.902 g</span>
        <span class="sim-pill">Mohr's in Flask: <strong data-r="fe">0</strong> mL</span>
        <span class="sim-pill">H₂SO₄: <strong data-r="ac">0</strong> mL</span>
        <span class="sim-pill">Burette: <strong data-r="bur">0.0</strong> mL</span>
        <span class="sim-pill">Trials: <strong data-r="tr">0</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <button type="button" class="btn btn-sm" data-act="scoop">+ Scoop (1.0 g)</button>
          <button type="button" class="btn btn-sm" data-act="pinch">+ Fine (0.1 g)</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="make-std">Make 250 mL M/20</button>
          <button type="button" class="btn btn-sm" data-act="pipette">Pipette 20 mL</button>
          <label class="sim-focus-slider" style="max-width:155px;">
            <span>Stopcock</span>
            <input type="range" min="0" max="100" step="2" value="0" data-ctrl="stopcock" />
          </label>
          <button type="button" class="btn btn-sm btn-primary" data-act="drop">+0.1 mL</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="record">Record</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="fresh">Fresh Flask</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const scInput = root.querySelector<HTMLInputElement>('[data-ctrl="stopcock"]')!;
  const rMass = root.querySelector<HTMLElement>('[data-r="mass"]')!;
  const rFe = root.querySelector<HTMLElement>('[data-r="fe"]')!;
  const rAc = root.querySelector<HTMLElement>('[data-r="ac"]')!;
  const rBur = root.querySelector<HTMLElement>('[data-r="bur"]')!;
  const rTr = root.querySelector<HTMLElement>('[data-r="tr"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: "KMnO₄ vs. M/20 Mohr's Salt (Cold Titration)",
    subtitle: "Weigh 4.902 g pale-green Mohr's salt for 250 mL M/20 solution, drag dil. H₂SO₄ over the conical flask, and titrate COLD (no heating needed!).",
    bullets: [
      '<strong>1. Weigh:</strong> Use Scoop/Fine buttons or drag Spatula from jar to balance to hit ~4.902 g.',
      '<strong>2. Acidify (Cold!):</strong> Pipette 20 mL into conical flask and drag the amber <em>dil. H₂SO₄ Bottle</em> over it to pour ~20 mL. Do NOT heat!',
      '<strong>3. Titrate:</strong> Open the stopcock slowly to reach permanent pale pink and record concordant trials.',
    ],
  });

  // Mohr's salt jar, balance, vol flask
  const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.65, 18), new THREE.MeshStandardMaterial({ color: 0x86efac, roughness: 0.45 }));
  jar.position.copy(POS_JAR).add(new THREE.Vector3(0, 0.32, 0));
  const jLbl = createLabelSprite("Mohr's Salt", 'rgba(21,128,61,0.9)');
  jLbl.position.copy(POS_JAR).add(new THREE.Vector3(0, 0.95, 0));
  const bal = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.46, 1.0), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }));
  bal.position.set(POS_BAL.x, 0.23, POS_BAL.z);
  const vf = new THREE.Mesh(new THREE.SphereGeometry(0.48, 22, 18), createGlassMaterial(0x86efac, 0.42));
  vf.position.set(POS_VOL.x, 0.48, POS_VOL.z);
  const spMesh = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.04, 0.14), new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85 }));
  spMesh.position.copy(POS_SPATULA);
  lab.scene.add(jar, jLbl, bal, vf, spMesh);

  // Burette + stand + conical flask
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 12), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85 }));
  rod.position.set(POS_TILE.x - 0.65, 1.7, POS_TILE.z - 0.15);
  const burTube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.9, 18, 1, true), createGlassMaterial(0xe0e7ff, 0.36));
  burTube.position.set(POS_TILE.x, 2.38, POS_TILE.z);
  const burLiq = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1, 16), new THREE.MeshBasicMaterial({ color: 0x6b21a8 }));
  burLiq.position.set(POS_TILE.x, 2.38, POS_TILE.z);
  const tile = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, 0.85), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  tile.position.set(POS_TILE.x, 0.06, POS_TILE.z);
  const cf = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.42, 0.72, 22, 1, true), createGlassMaterial(0xf8fafc, 0.32));
  cf.position.set(POS_TILE.x, 0.46, POS_TILE.z);
  const cfLiqMat = new THREE.MeshPhysicalMaterial({ color: 0xdcfce7, transparent: true, opacity: 0.55 });
  const cfLiq = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.32, 20), cfLiqMat);
  cfLiq.position.set(POS_TILE.x, 0.28, POS_TILE.z);
  cfLiq.visible = false;
  lab.scene.add(rod, burTube, burLiq, tile, cf, cfLiq);

  // Draggable dil. H2SO4 bottle
  const acidBot = new THREE.Group();
  acidBot.position.copy(POS_ACID);
  const ab = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.78, 18), new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.3 }));
  ab.position.y = 0.39;
  const al = createLabelSprite('dil. H₂SO₄', 'rgba(180,83,9,0.9)');
  al.position.set(0, 1.05, 0);
  acidBot.add(ab, al);
  lab.scene.add(acidBot);

  const acidStream = createPourStream(0xfde68a, 0.028);
  lab.scene.add(acidStream.group);

  const zBal = lab.addSnapZone({ id: 'bal', pos: POS_BAL.clone(), radius: 0.7, accepts: ['spat'], color: 0x22c55e, label: 'Drop on Balance' });
  const zFlask = lab.addSnapZone({ id: 'flask', pos: new THREE.Vector3(POS_TILE.x, 0.92, POS_TILE.z), radius: 0.85, accepts: ['acid'], color: 0xf59e0b, label: 'Pour dil. H₂SO₄' });

  lab.registerDraggable(spMesh, {
    id: 'spat',
    label: 'Drag Spatula → Balance (+0.9 g)',
    carryY: 0.95,
    onDragMove: (_pos, z) => {
      if (z?.id === zBal.id) {
        massG = clamp(massG + 0.9, 0, 7);
      }
    },
    onDrop: () => { spMesh.position.copy(POS_SPATULA); },
  });

  lab.registerDraggable(acidBot, {
    id: 'acid',
    label: 'Drag dil. H₂SO₄ Bottle over Conical Flask',
    carryY: 1.55,
    onDragMove: (_pos, z) => {
      pouringAcid = z?.id === zFlask.id && oxInFlask >= 10 && acidInFlask < 20;
      acidBot.rotation.z = pouringAcid ? 0.9 : 0;
    },
    onDrop: () => { pouringAcid = false; acidBot.rotation.z = 0; acidBot.position.copy(POS_ACID); },
  });

  const getEqMl = () => {
    const m2 = stdReady ? massG / (MOHR_MOLAR_MASS * 0.25) : 0.05;
    return (m2 * PIPETTE_VOL_ML) / (5 * trueKmno4M);
  };
  const getDelivered = () => Math.max(0, buretteMl - initialMl);

  const addDrop = (dm: number) => {
    if (oxInFlask < 10) { guide.showToast('Pipette 20 mL Mohr\'s salt first!', 'warning'); stopcock = 0; scInput.value = '0'; return; }
    buretteMl = clamp(buretteMl + dm, 0, 50);
    if (acidInFlask < 10) {
      mnO2 = 1;
      ctx.onFaultTrigger('missing-h2so4-mohr', 'Brown MnO₂ formed because dil. H₂SO₄ was missing!');
      guide.showToast('Brown MnO₂! Drag dil. H₂SO₄ bottle onto flask.', 'danger');
    } else {
      const rem = getEqMl() - getDelivered();
      if (rem > 0.08) pink = 0.1;
      else if (rem >= -0.22) pink = 0.45;
      else {
        pink = 0.95;
        ctx.onFaultTrigger('overshoot-mohr', 'Overshot past pale pink endpoint!');
      }
    }
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((dt, elapsed) => {
    if (pouringAcid) {
      acidInFlask = clamp(acidInFlask + dt * 18, 0, 20);
      if (acidInFlask >= 19.8) { pouringAcid = false; mnO2 = 0; ctx.onClearFault(); guide.showToast('20 mL dil. H₂SO₄ added! Titrate cold KMnO₄.', 'success'); }
    }
    acidStream.update(acidBot.position.clone().add(new THREE.Vector3(-0.3, 0.5, 0)), new THREE.Vector3(POS_TILE.x, 0.85, POS_TILE.z), pouringAcid, elapsed);

    if (stopcock > 0.02) {
      dropCooldown -= dt;
      if (dropCooldown <= 0) {
        addDrop(0.06 + stopcock * 0.25);
        dropCooldown = 0.12;
      }
    }

    const fillFrac = clamp((50 - buretteMl) / 50, 0.02, 1);
    burLiq.scale.y = 1.9 * fillFrac;
    burLiq.position.y = 1.43 + (1.9 * fillFrac) / 2;

    cfLiq.visible = oxInFlask > 0;
    if (mnO2 > 0.5) cfLiqMat.color.setHex(0x78350f);
    else if (pink > 0.7) cfLiqMat.color.setHex(0x9333ea);
    else if (pink > 0.3) cfLiqMat.color.setHex(0xf9a8d4);
    else cfLiqMat.color.setHex(0xdcfce7);

    rMass.textContent = formatFixed(massG, 3);
    rFe.textContent = String(Math.round(oxInFlask));
    rAc.textContent = String(Math.round(acidInFlask));
    rBur.textContent = formatFixed(buretteMl, 1);
    rTr.textContent = String(trials);

    if (!stdReady) {
      lab.setBeaconTarget(bal, 0x22c55e);
      guide.updateQuest({ stepNumber: 1, totalSteps: 3, title: 'Weigh 4.902 g Mohr\'s Salt', action: 'Use Scoop/Fine to hit ~4.902 g, then click Make 250 mL M/20.', progressPct: 20 });
    } else if (oxInFlask < 15) {
      lab.setBeaconTarget(vf, 0x22c55e);
      guide.updateQuest({ stepNumber: 2, totalSteps: 3, title: 'Pipette 20 mL', action: 'Click Pipette 20 mL to transfer Mohr\'s salt to the conical flask.', progressPct: 45 });
    } else if (acidInFlask < 15) {
      lab.setBeaconTarget(acidBot, 0xf59e0b);
      guide.updateQuest({ stepNumber: 2, totalSteps: 3, title: 'Pour dil. H₂SO₄', action: 'Drag amber dil. H₂SO₄ Bottle over the conical flask (no heating!).', progressPct: 60 });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 3, totalSteps: 3, title: `Cold Titration (${trials} logged)`, action: 'Open stopcock slider slowly to permanent pale pink, then click Record.', tone: pink > 0.3 && pink < 0.7 ? 'success' : 'info', progressPct: clamp(65 + trials * 12, 65, 100) });
    }
  });

  root.querySelector('[data-act="scoop"]')?.addEventListener('click', () => { massG = clamp(massG + 1.0 + randomGaussian(rng, 0, 0.02), 0, 7); });
  root.querySelector('[data-act="pinch"]')?.addEventListener('click', () => { massG = clamp(massG + 0.1 + randomGaussian(rng, 0, 0.005), 0, 7); });
  root.querySelector('[data-act="make-std"]')?.addEventListener('click', () => {
    if (Math.abs(massG - TARGET_MASS_G) > 0.15) { guide.showToast('Aim closer to 4.902 g first!', 'warning'); return; }
    stdReady = true;
    ctx.onStepComplete('weigh-mohr');
    ctx.onStepComplete('prep-mohr');
    guide.showToast('Standard M/20 Mohr\'s salt solution prepared!', 'success');
  });
  root.querySelector('[data-act="pipette"]')?.addEventListener('click', () => {
    if (!stdReady) { guide.showToast('Prepare M/20 Mohr\'s salt first!', 'warning'); return; }
    oxInFlask = 20;
    guide.showToast('20.0 mL Mohr\'s salt transferred into conical flask!', 'success');
  });
  scInput.addEventListener('input', () => { stopcock = Number(scInput.value) / 100; });
  root.querySelector('[data-act="drop"]')?.addEventListener('click', () => addDrop(0.1));
  root.querySelector('[data-act="fresh"]')?.addEventListener('click', () => {
    initialMl = snapToLeastCount(buretteMl, 0.1);
    oxInFlask = 0; acidInFlask = 0; pink = 0; mnO2 = 0; stopcock = 0; scInput.value = '0';
    ctx.onClearFault();
    guide.showToast(`Fresh flask ready. Initial burette: ${formatFixed(initialMl, 1)} mL`, 'info');
  });
  root.querySelector('[data-act="record"]')?.addEventListener('click', () => {
    const vol = snapToLeastCount(getDelivered() + randomGaussian(rng, 0, 0.02), 0.1);
    if (vol < 0.2) { guide.showToast('Titrate first!', 'warning'); return; }
    ctx.onLogRow('mohr-burette-readings', {
      initialMl: Number(formatFixed(initialMl, 1)),
      finalMl: Number(formatFixed(buretteMl, 1)),
      volumeMl: Number(formatFixed(vol, 1)),
    });
    trials += 1;
    ctx.onStepComplete('titrate-mohr');
    if (trials >= 3) ctx.onStepComplete('record-mohr');
    const m1 = (0.05 * 20) / (5 * vol);
    guide.showToast(`Trial ${trials} saved: ${formatFixed(vol, 1)} mL (M₁≈${formatFixed(m1, 4)} M, Str≈${formatFixed(m1 * KMNO4_MOLAR_MASS, 2)} g/L)`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      acidStream.dispose();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') rng = createSeededRng(newSeed);
      trueKmno4M = Number((0.010 + rng() * 0.005).toFixed(4));
      massG = 0; stdReady = false; oxInFlask = 0; acidInFlask = 0;
      initialMl = 0; buretteMl = 0; stopcock = 0; pink = 0; mnO2 = 0; trials = 0; scInput.value = '0';
      ctx.onClearFault();
      guide.showToast("New randomized KMnO₄ vs Mohr's salt session ready!", 'info');
    },
  };
}
