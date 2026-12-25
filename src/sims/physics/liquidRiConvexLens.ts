import * as THREE from 'three';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { clamp, createSeededRng, randomGaussian } from '../../core/math';
import { formatFixed, snapToLeastCount } from '../../core/validation';
import {
  createGlassMaterial,
  createLabScene3D,
  createLabelSprite,
  isWebGLAvailable,
  type CameraPreset,
} from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

const CAM_BENCH: CameraPreset = { pos: [0.0, 2.8, 5.2], target: [0.0, 1.35, 0.0] };
const POS_DROPPER_REST = new THREE.Vector3(1.85, 0.25, 0.35);

const LIQUIDS = [
  { name: 'Water', n: 1.333 },
  { name: 'Turpentine Oil', n: 1.472 },
  { name: 'Glycerine', n: 1.473 },
];

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Liquid RI lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  let liquidIdx = Math.floor(rng() * LIQUIDS.length);
  let trueFg = Number((14 + rng() * 6).toFixed(1)); // 14-20 cm
  let trueR = Number((18 + rng() * 8).toFixed(1)); // 18-26 cm
  let hasLiquid = false;
  let pinHeightCm = 12;
  let savedFg: number | null = null;
  let logged = false;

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
        <span class="sim-pill">Liquid: <strong data-r="liq">Water</strong></span>
        <span class="sim-pill">R: <strong data-r="rad">20.0</strong> cm</span>
        <span class="sim-pill">Pin h: <strong data-r="h">12.0</strong> cm</span>
        <span class="sim-pill">Parallax: <strong data-r="px">0</strong>%</span>
        <span class="sim-pill">f_g: <strong data-r="fg">-</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <label class="sim-focus-slider" style="max-width:230px;">
            <span>Pin Height (<strong data-r="hsl">12.0</strong> cm)</span>
            <input type="range" min="8" max="48" step="0.1" value="12" data-ctrl="h" />
          </label>
          <button type="button" class="btn btn-sm" data-act="save-fg">Save f_g</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Save F &amp; Compute n</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const hInput = root.querySelector<HTMLInputElement>('[data-ctrl="h"]')!;
  const rLiq = root.querySelector<HTMLElement>('[data-r="liq"]')!;
  const rRad = root.querySelector<HTMLElement>('[data-r="rad"]')!;
  const rH = root.querySelector<HTMLElement>('[data-r="h"]')!;
  const rHsl = root.querySelector<HTMLElement>('[data-r="hsl"]')!;
  const rPx = root.querySelector<HTMLElement>('[data-r="px"]')!;
  const rFg = root.querySelector<HTMLElement>('[data-r="fg"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Refractive Index of Liquid (Convex Lens & Mirror)',
    subtitle: 'Find focal length f_g without liquid, drag the dropper to add liquid under the lens, find F, and calculate refractive index n.',
    bullets: [
      '<strong>1. Find f_g:</strong> Adjust the vertical optical pin height until parallax reaches 0% and click <em>Save f_g</em>.',
      '<strong>2. Add Liquid:</strong> Drag the <em>Dropper Bottle</em> over the plane mirror beneath the convex lens.',
      '<strong>3. Find F &amp; n:</strong> Raise the pin to zero parallax again and click <em>Save F &amp; Compute n</em>.',
    ],
  });

  // Retort stand + vertical pin
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 1.3), new THREE.MeshStandardMaterial({ color: 0x334155 }));
  base.position.set(0, 0.05, 0);
  const mirrorDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.04, 28), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.95, roughness: 0.06 }));
  mirrorDisc.position.set(0, 0.12, 0);
  const liquidLayer = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.03, 24), createGlassMaterial(0x38bdf8, 0.55));
  liquidLayer.position.set(0, 0.15, 0);
  liquidLayer.visible = false;
  const lensMesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), createGlassMaterial(0xe0f2fe, 0.42));
  lensMesh.scale.set(1, 0.24, 1);
  lensMesh.position.set(0, 0.24, 0);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 3.0, 12), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85 }));
  rod.position.set(-0.62, 1.55, 0);
  lab.scene.add(base, mirrorDisc, liquidLayer, lensMesh, rod);

  // Moving pin + parallax shadow tip
  const pinGroup = new THREE.Group();
  const clampBar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: 0x0d9488 }));
  clampBar.position.x = -0.35;
  const realPin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.34, 10), new THREE.MeshStandardMaterial({ color: 0xef4444 }));
  realPin.rotation.z = -Math.PI / 2;
  const imgPin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.34, 10), new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 }));
  imgPin.rotation.z = Math.PI / 2;
  imgPin.position.x = 0.26;
  pinGroup.add(clampBar, realPin, imgPin);
  lab.scene.add(pinGroup);

  // Draggable Dropper Bottle
  const dropper = new THREE.Group();
  dropper.position.copy(POS_DROPPER_REST);
  dropper.add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.5, 18), createGlassMaterial(0x7dd3fc, 0.65)));
  const dBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.2, 14), new THREE.MeshStandardMaterial({ color: 0x0284c7 }));
  dBulb.position.y = 0.34;
  dropper.add(dBulb);
  const dLbl = createLabelSprite('Liquid Dropper', 'rgba(2,132,199,0.9)');
  dLbl.position.set(0, 0.72, 0);
  dropper.add(dLbl);
  lab.scene.add(dropper);

  const zoneLens = lab.addSnapZone({
    id: 'lens-liquid',
    pos: new THREE.Vector3(0, 0.28, 0),
    radius: 0.85,
    accepts: ['dropper'],
    color: 0x38bdf8,
    label: 'Add Liquid Beneath Lens',
  });

  lab.registerDraggable(dropper, {
    id: 'dropper',
    label: 'Drag Dropper over Convex Lens to add liquid',
    carryY: 0.85,
    onDragMove: (_pos, zone) => {
      if (zone?.id === zoneLens.id && !hasLiquid) {
        hasLiquid = true;
        ctx.onStepComplete('add-liquid');
        guide.showToast(`Added ${LIQUIDS[liquidIdx]!.name} beneath convex lens! Now raise pin to find F.`, 'success');
      }
      dropper.rotation.z = zone?.id === zoneLens.id ? 2.2 : 0;
    },
    onDrop: () => {
      dropper.rotation.z = 0;
      dropper.position.copy(POS_DROPPER_REST);
    },
  });

  const getTargetF = () => {
    const liq = LIQUIDS[liquidIdx]!;
    if (!hasLiquid) return trueFg;
    const fl = -trueR / (liq.n - 1);
    return (trueFg * fl) / (fl + trueFg);
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick(() => {
    liquidLayer.visible = hasLiquid;
    const tgt = getTargetF();
    const diff = pinHeightCm - tgt;
    const parallaxPct = Math.round(clamp(Math.abs(diff) * 14, 0, 100));
    pinGroup.position.set(0, 0.45 + (pinHeightCm / 48) * 2.1, 0);
    imgPin.position.z = clamp(diff * 0.08, -0.45, 0.45);
    imgPin.position.x = 0.26 + Math.abs(diff) * 0.015;

    rLiq.textContent = LIQUIDS[liquidIdx]!.name;
    rRad.textContent = formatFixed(trueR, 1);
    rH.textContent = formatFixed(pinHeightCm, 1);
    rHsl.textContent = formatFixed(pinHeightCm, 1);
    rPx.textContent = String(parallaxPct);
    rFg.textContent = savedFg !== null ? `${formatFixed(savedFg, 1)} cm` : '-';

    if (savedFg === null) {
      lab.setBeaconTarget(parallaxPct <= 6 ? null : pinGroup, parallaxPct <= 6 ? 0x22c55e : 0x38bdf8);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 3,
        title: parallaxPct <= 6 ? 'f_g Found!' : 'Measure Glass Lens f_g',
        action: parallaxPct <= 6 ? 'Click Save f_g!' : 'Slide Pin Height until red & blue pin tips align (0% parallax).',
        tone: parallaxPct <= 6 ? 'success' : 'info',
        progressPct: 20,
      });
    } else if (!hasLiquid) {
      lab.setBeaconTarget(dropper, 0x38bdf8);
      guide.updateQuest({ stepNumber: 2, totalSteps: 3, title: 'Add Liquid Drop', action: 'Drag the blue Liquid Dropper over the convex lens on the mirror!', progressPct: 50 });
    } else if (!logged) {
      lab.setBeaconTarget(parallaxPct <= 6 ? null : pinGroup, parallaxPct <= 6 ? 0x22c55e : 0xf59e0b);
      guide.updateQuest({
        stepNumber: 3,
        totalSteps: 3,
        title: parallaxPct <= 6 ? 'Combo F Found!' : 'Measure Combo Focal Length F',
        action: parallaxPct <= 6 ? 'Click Save F & Compute n!' : 'Raise Pin Height until tip-to-tip parallax drops to ~0%.',
        tone: parallaxPct <= 6 ? 'success' : 'warning',
        progressPct: 75,
      });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 3, totalSteps: 3, title: 'Complete!', action: 'View calculated refractive index n in Tab 4.', tone: 'success', progressPct: 100 });
    }
  });

  hInput.addEventListener('input', () => { pinHeightCm = Number(hInput.value); });

  root.querySelector('[data-act="save-fg"]')?.addEventListener('click', () => {
    if (hasLiquid) {
      guide.showToast('f_g must be measured BEFORE adding liquid!', 'warning');
      return;
    }
    if (Math.abs(pinHeightCm - trueFg) > 0.6) {
      ctx.onFaultTrigger('parallax-remaining', 'Saved f_g while parallax remained!');
      guide.showToast('Align pin tips closer (parallax <= 6%) before saving f_g.', 'warning');
      return;
    }
    savedFg = snapToLeastCount(pinHeightCm + randomGaussian(rng, 0, 0.1), 0.1);
    ctx.onStepComplete('measure-fg');
    guide.showToast(`Saved f_g = ${formatFixed(savedFg, 1)} cm! Now drag Dropper onto the lens.`, 'success');
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    if (!hasLiquid) {
      ctx.onFaultTrigger('no-liquid-added', 'Must add liquid beneath convex lens before measuring F!');
      guide.showToast('Drag Liquid Dropper onto lens first!', 'warning');
      return;
    }
    if (savedFg === null) {
      guide.showToast('Reset and save f_g before adding liquid.', 'warning');
      return;
    }
    const tgt = getTargetF();
    if (Math.abs(pinHeightCm - tgt) > 0.7) {
      ctx.onFaultTrigger('parallax-remaining', 'Logged F while parallax remained!');
      guide.showToast('Eliminate parallax (<= 6%) first!', 'warning');
      return;
    }
    const fCombo = snapToLeastCount(pinHeightCm + randomGaussian(rng, 0, 0.15), 0.1);
    const fl = (fCombo * savedFg) / (savedFg - fCombo);
    const nObs = 1 + trueR / Math.abs(fl);
    ctx.onReplaceRows('ri-readings', [
      {
        liquidName: LIQUIDS[liquidIdx]!.name,
        fgCm: Number(formatFixed(savedFg, 1)),
        fComboCm: Number(formatFixed(fCombo, 1)),
        radiusCm: Number(formatFixed(trueR, 1)),
        nLiquid: Number(formatFixed(nObs, 2)),
      },
    ]);
    logged = true;
    ctx.onStepComplete('measure-F');
    ctx.onStepComplete('compute-n');
    guide.showToast(`Saved! F=${formatFixed(fCombo, 1)} cm -> n=${formatFixed(nObs, 2)}`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') rng = createSeededRng(newSeed);
      liquidIdx = Math.floor(rng() * LIQUIDS.length);
      trueFg = Number((14 + rng() * 6).toFixed(1));
      trueR = Number((18 + rng() * 8).toFixed(1));
      hasLiquid = false; savedFg = null; logged = false; pinHeightCm = 12; hInput.value = '12';
      ctx.onClearFault();
      guide.showToast(`New randomized liquid sample (${LIQUIDS[liquidIdx]!.name}) loaded!`, 'info');
    },
  };
}
