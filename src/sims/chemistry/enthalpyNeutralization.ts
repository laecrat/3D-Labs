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

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.0, 6.2], target: [0.0, 0.75, 0.0] };
const POS_HCL_REST = new THREE.Vector3(-2.35, 0.0, 0.25);
const POS_NAOH_REST = new THREE.Vector3(2.35, 0.0, 0.25);

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Calorimeter lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  const volEachMl = 50;
  const molarity = 1.0;
  let tInitC = Number((24.0 + rng() * 4.5).toFixed(1));
  let hclMl = 0;
  let naohMl = 0;
  let pouringHcl = false;
  let pouringNaoh = false;
  let mixedProgress = 0; // 0..1 stirring completes thermal equilibrium
  let lidClosed = false;
  let tempC = tInitC;
  let logged = false;

  const expectedDeltaT = (0.05 * 57300) / (100 * 4.184 + 12); // ~6.66 C with small W=12 J/K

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
        <span class="sim-pill">HCl: <strong data-r="hcl">0</strong>/50 mL</span>
        <span class="sim-pill">NaOH: <strong data-r="naoh">0</strong>/50 mL</span>
        <span class="sim-pill">Stir: <strong data-r="mix">0%</strong></span>
        <span class="sim-pill">Lid: <strong data-r="lid">OPEN</strong></span>
        <span class="sim-pill">T: <strong data-r="temp">26.0</strong> °C</span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <span class="sim-focus-label">Drag <strong>HCl</strong> &amp; <strong>NaOH</strong> Beakers → Calorimeter Cup!</span>
          <button type="button" class="btn btn-sm" data-act="lid">Close Lid</button>
          <button type="button" class="btn btn-sm" data-act="stir">Stir Solution</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log ΔH_neut</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const lidBtn = root.querySelector<HTMLButtonElement>('[data-act="lid"]')!;
  const rHcl = root.querySelector<HTMLElement>('[data-r="hcl"]')!;
  const rNaoh = root.querySelector<HTMLElement>('[data-r="naoh"]')!;
  const rMix = root.querySelector<HTMLElement>('[data-r="mix"]')!;
  const rLid = root.querySelector<HTMLElement>('[data-r="lid"]')!;
  const rTemp = root.querySelector<HTMLElement>('[data-r="temp"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Heat of Neutralization (HCl + NaOH)',
    subtitle: 'Pour 50 mL of 1.0 M HCl and 50 mL of 1.0 M NaOH into the insulated calorimeter cup, close the lid, stir, and measure ΔT!',
    bullets: [
      '<strong>1. Pour HCl:</strong> Drag the amber <em>1.0 M HCl Beaker</em> above the central calorimeter cup.',
      '<strong>2. Pour NaOH:</strong> Drag the blue <em>1.0 M NaOH Beaker</em> above the cup.',
      '<strong>3. Close Lid &amp; Stir:</strong> Close the insulated lid immediately to avoid heat loss, stir gently, watch T climb, and log ΔH!',
    ],
  });

  // Insulated polystyrene calorimeter cup
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.56, 1.15, 28),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 })
  );
  cup.position.set(0, 0.575, 0);
  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 0.1, 28),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 })
  );
  lid.position.set(0, 1.48, 0);
  const thermTube = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.65, 12), createGlassMaterial(0xffffff, 0.5));
  thermTube.position.set(0.18, 1.38, 0);
  const mercuryMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.45 });
  const mercuryCol = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.25, 10), mercuryMat);
  mercuryCol.position.set(0.18, 0.9, 0);
  const cupLbl = createLabelSprite('Calorimeter Cup', 'rgba(15,23,42,0.9)');
  cupLbl.position.set(0, 2.35, 0);
  lab.scene.add(cup, lid, thermTube, mercuryCol, cupLbl);

  // Draggable HCl beaker
  const hclBeaker = new THREE.Group();
  hclBeaker.position.copy(POS_HCL_REST);
  hclBeaker.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.72, 20), createGlassMaterial(0xfef3c7, 0.58)));
  const hclLiq = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.45, 18), new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.7 }));
  hclLiq.position.y = -0.1;
  hclBeaker.position.y = 0.36;
  const hclLbl = createLabelSprite('1.0 M HCl (50 mL)', 'rgba(180,83,9,0.9)');
  hclLbl.position.set(0, 0.76, 0);
  hclBeaker.add(hclLiq, hclLbl);
  lab.scene.add(hclBeaker);

  // Draggable NaOH beaker
  const naohBeaker = new THREE.Group();
  naohBeaker.position.copy(POS_NAOH_REST);
  naohBeaker.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.72, 20), createGlassMaterial(0xe0f2fe, 0.58)));
  const naohLiq = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.45, 18), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.6 }));
  naohLiq.position.y = -0.1;
  naohBeaker.position.y = 0.36;
  const naohLbl = createLabelSprite('1.0 M NaOH (50 mL)', 'rgba(2,132,199,0.9)');
  naohLbl.position.set(0, 0.76, 0);
  naohBeaker.add(naohLiq, naohLbl);
  lab.scene.add(naohBeaker);

  const sHcl = createPourStream(0xfde68a, 0.032);
  const sNaoh = createPourStream(0x38bdf8, 0.032);
  lab.scene.add(sHcl.group, sNaoh.group);

  const zoneCup = lab.addSnapZone({
    id: 'cal-cup',
    pos: new THREE.Vector3(0, 1.25, 0),
    radius: 0.95,
    accepts: ['hcl-beaker', 'naoh-beaker'],
    color: 0xf97316,
    label: 'Pour into Calorimeter',
  });

  lab.registerDraggable(hclBeaker, {
    id: 'hcl-beaker',
    label: 'Drag HCl Beaker over Calorimeter to pour',
    carryY: 1.55,
    onDragMove: (_pos, zone) => {
      pouringHcl = zone?.id === zoneCup.id && hclMl < volEachMl;
      hclBeaker.rotation.z = pouringHcl ? -0.9 : 0;
    },
    onDrop: () => {
      pouringHcl = false;
      hclBeaker.rotation.z = 0;
      hclBeaker.position.set(POS_HCL_REST.x, 0.36, POS_HCL_REST.z);
    },
  });

  lab.registerDraggable(naohBeaker, {
    id: 'naoh-beaker',
    label: 'Drag NaOH Beaker over Calorimeter to pour',
    carryY: 1.55,
    onDragMove: (_pos, zone) => {
      pouringNaoh = zone?.id === zoneCup.id && naohMl < volEachMl;
      naohBeaker.rotation.z = pouringNaoh ? 0.9 : 0;
    },
    onDrop: () => {
      pouringNaoh = false;
      naohBeaker.rotation.z = 0;
      naohBeaker.position.set(POS_NAOH_REST.x, 0.36, POS_NAOH_REST.z);
    },
  });

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((dt, elapsed) => {
    if (pouringHcl) {
      hclMl = clamp(hclMl + dt * 36, 0, volEachMl);
      if (hclMl >= volEachMl) { pouringHcl = false; ctx.onStepComplete('pour-hcl'); guide.showToast('50 mL HCl poured!', 'success'); }
    }
    if (pouringNaoh) {
      naohMl = clamp(naohMl + dt * 36, 0, volEachMl);
      if (naohMl >= volEachMl) { pouringNaoh = false; ctx.onStepComplete('pour-naoh'); guide.showToast('50 mL NaOH poured! Close lid & stir immediately.', 'success'); }
    }

    sHcl.update(hclBeaker.position.clone().add(new THREE.Vector3(0.32, 0.25, 0)), new THREE.Vector3(0, 1.15, 0), pouringHcl, elapsed);
    sNaoh.update(naohBeaker.position.clone().add(new THREE.Vector3(-0.32, 0.25, 0)), new THREE.Vector3(0, 1.15, 0), pouringNaoh, elapsed);
    lid.position.y = THREE.MathUtils.lerp(lid.position.y, lidClosed ? 1.18 : 1.58, dt * 8);

    const reactedFrac = Math.min(hclMl, naohMl) / volEachMl;
    const lossFactor = lidClosed ? 1.0 : 0.84;
    const targetT = tInitC + reactedFrac * expectedDeltaT * (0.25 + 0.75 * mixedProgress) * lossFactor;
    tempC += (targetT - tempC) * clamp(dt * 3.5, 0, 1);

    const tFrac = clamp((tempC - 20) / 20, 0.1, 1);
    mercuryCol.scale.y = tFrac * 3.8;
    mercuryCol.position.y = 0.75 + tFrac * 0.45;

    rHcl.textContent = String(Math.round(hclMl));
    rNaoh.textContent = String(Math.round(naohMl));
    rMix.textContent = `${Math.round(mixedProgress * 100)}%`;
    rLid.textContent = lidClosed ? 'CLOSED' : 'OPEN';
    rTemp.textContent = formatFixed(tempC, 1);

    if (hclMl < volEachMl) {
      lab.setBeaconTarget(hclBeaker, 0xf59e0b);
      guide.updateQuest({ stepNumber: 1, totalSteps: 3, title: 'Pour 50 mL HCl', action: 'Drag the amber HCl Beaker over the Calorimeter Cup.', progressPct: 20 });
    } else if (naohMl < volEachMl) {
      lab.setBeaconTarget(naohBeaker, 0x38bdf8);
      guide.updateQuest({ stepNumber: 2, totalSteps: 3, title: 'Pour 50 mL NaOH', action: 'Drag the blue NaOH Beaker over the Calorimeter Cup.', progressPct: 45 });
    } else if (mixedProgress < 0.9 || !lidClosed) {
      lab.setBeaconTarget(cup, 0xf97316);
      guide.updateQuest({ stepNumber: 3, totalSteps: 3, title: 'Close Lid & Stir', action: 'Click Close Lid and tap Stir Solution until mixed (100%)!', tone: 'warning', progressPct: 75 });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 3, totalSteps: 3, title: logged ? 'Complete!' : 'Peak Temperature Ready!', action: logged ? 'Check ΔH_neut in Tab 4.' : 'Click Log ΔH_neut to save your calculation!', tone: 'success', progressPct: 100 });
    }
  });

  lidBtn.addEventListener('click', () => {
    lidClosed = !lidClosed;
    lidBtn.textContent = lidClosed ? 'Open Lid' : 'Close Lid';
    lidBtn.classList.toggle('btn-primary', !lidClosed);
  });

  root.querySelector('[data-act="stir"]')?.addEventListener('click', () => {
    if (hclMl < volEachMl || naohMl < volEachMl) {
      guide.showToast('Pour both HCl and NaOH first!', 'warning');
      return;
    }
    mixedProgress = clamp(mixedProgress + 0.35, 0, 1);
    if (mixedProgress >= 0.95) ctx.onStepComplete('stir-peak');
    guide.showToast(`Stirred (${Math.round(mixedProgress * 100)}%) — T = ${formatFixed(tempC, 1)} °C`, 'info');
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    if (hclMl < volEachMl || naohMl < volEachMl) {
      guide.showToast('Pour both reagents into the calorimeter first!', 'warning');
      return;
    }
    if (!lidClosed) ctx.onFaultTrigger('no-lid-loss', 'Lid was open! Heat escaped to surroundings, lowering |ΔH|.');
    if (mixedProgress < 0.8) ctx.onFaultTrigger('unstirred-mix', 'Solution not stirred fully before recording T_max!');
    const tMax = snapToLeastCount(tempC + randomGaussian(rng, 0, 0.08), 0.1);
    const dT = Math.max(0.1, tMax - tInitC);
    const qJ = (100 * 4.184 + 12) * dT;
    const moles = molarity * (volEachMl / 1000);
    const deltaH = -qJ / (1000 * moles);
    ctx.onReplaceRows('thermo-readings', [
      {
        volEachMl,
        tInitC: Number(formatFixed(tInitC, 1)),
        tMaxC: Number(formatFixed(tMax, 1)),
        deltaH: Number(formatFixed(deltaH, 2)),
      },
    ]);
    logged = true;
    ctx.onStepComplete('log-dh');
    guide.showToast(`Saved! ΔT=${formatFixed(dT, 1)} °C -> ΔH=${formatFixed(deltaH, 2)} kJ/mol`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      sHcl.dispose();
      sNaoh.dispose();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') rng = createSeededRng(newSeed);
      tInitC = Number((24.0 + rng() * 4.5).toFixed(1));
      tempC = tInitC; hclMl = 0; naohMl = 0; mixedProgress = 0; lidClosed = false; logged = false;
      lidBtn.textContent = 'Close Lid';
      ctx.onClearFault();
      guide.showToast('New calorimeter run ready!', 'info');
    },
  };
}
