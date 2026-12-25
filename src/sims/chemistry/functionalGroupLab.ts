import * as THREE from 'three';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { createSeededRng } from '../../core/math';
import {
  createFlameRig,
  createGlassMaterial,
  createLabScene3D,
  createLabelSprite,
  isWebGLAvailable,
  type CameraPreset,
} from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

interface TestSpec {
  id: string;
  reagent: string;
  color: number;
  needsHeat: boolean;
  resultColor: number;
  observation: string;
  inference: string;
  bubbles?: boolean;
}

const CAM_BENCH: CameraPreset = { pos: [0.0, 2.7, 6.2], target: [0.0, 0.85, 0.0] };

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Functional Group lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  const pid = ctx.practical.id;
  const isCooh = pid.includes('carboxylic');
  const isAlc = pid.includes('alcoholic');

  const groupLabel = isCooh ? 'Carboxylic Acid (-COOH)' : isAlc ? 'Alcoholic (-OH)' : 'Aldehydic (-CHO)';
  const tableId = isCooh ? 'fg-cooh-table' : isAlc ? 'fg-alc-table' : 'fg-cho-table';

  const tests: TestSpec[] = isCooh
    ? [
        { id: 'litmus', reagent: 'Blue Litmus', color: 0x2563eb, needsHeat: false, resultColor: 0xef4444, observation: 'Blue litmus turned red', inference: 'Acidic compound' },
        { id: 'nahco3', reagent: 'NaHCO₃', color: 0xe2e8f0, needsHeat: false, resultColor: 0xf8fafc, observation: 'Brisk effervescence (CO₂ gas)', inference: '-COOH confirmed', bubbles: true },
        { id: 'ester', reagent: 'EtOH + H₂SO₄', color: 0xfde68a, needsHeat: true, resultColor: 0xfef3c7, observation: 'Pleasant fruity ester odour', inference: 'Carboxylic acid confirmed' },
      ]
    : isAlc
      ? [
          { id: 'na', reagent: 'Sodium (Na)', color: 0x94a3b8, needsHeat: false, resultColor: 0xe2e8f0, observation: 'Brisk H₂ bubbles evolved', inference: 'Active -OH group', bubbles: true },
          { id: 'can', reagent: 'CAN Reagent', color: 0xfacc15, needsHeat: false, resultColor: 0x991b1b, observation: 'Yellow turned wine-red', inference: 'Alcoholic -OH confirmed' },
          { id: 'ester', reagent: 'AcOH + H₂SO₄', color: 0xfde68a, needsHeat: true, resultColor: 0xfef3c7, observation: 'Fruity ethyl acetate odour', inference: 'Alcohol confirmed' },
        ]
      : [
          { id: 'dnp', reagent: '2,4-DNP', color: 0xf59e0b, needsHeat: false, resultColor: 0xea580c, observation: 'Orange-yellow crystalline ppt', inference: 'Carbonyl (>C=O) present' },
          { id: 'schiff', reagent: "Schiff's", color: 0xfce7f3, needsHeat: false, resultColor: 0xdb2777, observation: 'Turned bright pink/magenta', inference: 'Aldehyde (-CHO) present' },
          { id: 'tollens', reagent: "Tollens'", color: 0xcbd5e1, needsHeat: true, resultColor: 0xe2e8f0, observation: 'Shiny metallic silver mirror', inference: 'Aldehyde confirmed' },
          { id: 'fehling', reagent: "Fehling's A+B", color: 0x2563eb, needsHeat: true, resultColor: 0xb91c1c, observation: 'Brick-red Cu₂O precipitate', inference: 'Aliphatic aldehyde confirmed' },
        ];

  let rng = createSeededRng(ctx.seed);
  void rng;
  const completed = new Set<string>();
  const addedReagent = new Set<string>();
  let lampLit = false;
  let tubeHeat = new Map<string, number>();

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
        <span class="sim-pill">Group: <strong>${groupLabel}</strong></span>
        <span class="sim-pill">Tests Done: <strong data-r="cnt">0/${tests.length}</strong></span>
        <span class="sim-pill">Spirit Lamp: <strong data-r="lamp">OFF</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <button type="button" class="btn btn-sm" data-act="lamp">Light Spirit Lamp</button>
          <span class="sim-focus-label">Drag each <strong>Reagent Bottle</strong> → its Test Tube, warm heated tubes!</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="save">Save Results to Tab 4</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const lampBtn = root.querySelector<HTMLButtonElement>('[data-act="lamp"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const rLamp = root.querySelector<HTMLElement>('[data-r="lamp"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: `${groupLabel} Identification`,
    subtitle: 'Drag reagent bottles onto the sample test tubes in the rack and warm heated tests over the spirit lamp!',
    bullets: tests.map((t) => `<strong>${t.reagent}:</strong> ${t.needsHeat ? 'Add to tube, then click/drag tube over lit spirit lamp.' : 'Drag bottle onto tube for immediate result.'}`),
  });

  // Spirit lamp
  const lampGroup = new THREE.Group();
  lampGroup.position.set(2.85, 0, 0.2);
  lampGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.26, 18), createGlassMaterial(0xf1f5f9, 0.55)));
  const flameRig = createFlameRig();
  flameRig.group.position.y = 0.24;
  lampGroup.add(flameRig.group);
  const lampLbl = createLabelSprite('Spirit Lamp', 'rgba(194,65,12,0.9)');
  lampLbl.position.set(0, 0.85, 0);
  lampGroup.add(lampLbl);
  lab.scene.add(lampGroup);

  const zLamp = lab.addSnapZone({ id: 'fg-lamp', pos: new THREE.Vector3(2.85, 0.55, 0.2), radius: 0.72, accepts: tests.map((t) => `tube:${t.id}`), color: 0xf97316, label: 'Warm Tube over Flame' });

  // Rack + Test Tubes + Reagent Bottles
  const rackBase = new THREE.Mesh(new THREE.BoxGeometry(tests.length * 1.15 + 0.8, 0.14, 0.72), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 }));
  rackBase.position.set(-0.6, 0.07, -0.35);
  lab.scene.add(rackBase);

  const tubeMeshes = new Map<string, { group: THREE.Group; liqMat: THREE.MeshPhysicalMaterial; rest: THREE.Vector3 }>();

  tests.forEach((t, i) => {
    const x = -0.6 + (i - (tests.length - 1) / 2) * 1.15;
    const tRest = new THREE.Vector3(x, 0.58, -0.35);
    const tg = new THREE.Group();
    tg.position.copy(tRest);
    tg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.92, 18), createGlassMaterial(0xf8fafc, 0.36)));
    const liqMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.52, roughness: 0.15 });
    const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.42, 16), liqMat);
    liq.position.y = -0.22;
    tg.add(liq);
    const tLbl = createLabelSprite(t.reagent, 'rgba(15,23,42,0.88)');
    tLbl.scale.set(0.95, 0.25, 1);
    tLbl.position.set(0, 0.65, 0);
    tg.add(tLbl);
    lab.scene.add(tg);
    tubeMeshes.set(t.id, { group: tg, liqMat, rest: tRest });

    const zTube = lab.addSnapZone({ id: `z:${t.id}`, pos: tRest.clone(), radius: 0.62, accepts: [`bot:${t.id}`], color: t.color, label: `Add ${t.reagent}` });

    // Draggable reagent bottle
    const bRest = new THREE.Vector3(x, 0.28, 1.05);
    const bg = new THREE.Group();
    bg.position.copy(bRest);
    bg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.54, 16), new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.3 })));
    const bLbl = createLabelSprite(t.reagent, 'rgba(15,23,42,0.9)');
    bLbl.scale.set(0.92, 0.24, 1);
    bLbl.position.set(0, 0.52, 0);
    bg.add(bLbl);
    lab.scene.add(bg);

    lab.registerDraggable(bg, {
      id: `bot:${t.id}`,
      label: `Drag ${t.reagent} → matching Test Tube`,
      carryY: 1.05,
      onDragMove: (_pos, zone) => {
        if (zone?.id === zTube.id && !addedReagent.has(t.id)) {
          addedReagent.add(t.id);
          if (!t.needsHeat) {
            completed.add(t.id);
            liqMat.color.setHex(t.resultColor);
            liqMat.opacity = 0.88;
            ctx.onStepComplete(t.id);
            guide.showToast(`${t.reagent}: ${t.observation}!`, 'success');
          } else {
            liqMat.color.setHex(t.color);
            liqMat.opacity = 0.65;
            guide.showToast(`${t.reagent} added! Now light spirit lamp & drag tube over flame.`, 'warning');
          }
        }
      },
      onDrop: () => { bg.position.copy(bRest); },
    });

    // Make tube draggable to spirit lamp if it needs heating
    lab.registerDraggable(tg, {
      id: `tube:${t.id}`,
      label: t.needsHeat ? `Drag tube over Spirit Lamp to warm!` : `${t.reagent} tube`,
      carryY: 1.0,
      canDrag: () => addedReagent.has(t.id),
      onDragMove: (_pos, zone) => {
        if (zone?.id === zLamp.id && t.needsHeat && lampLit) {
          const cur = (tubeHeat.get(t.id) ?? 0) + 0.04;
          tubeHeat.set(t.id, cur);
          if (cur >= 1 && !completed.has(t.id)) {
            completed.add(t.id);
            liqMat.color.setHex(t.resultColor);
            liqMat.opacity = 0.92;
            liqMat.metalness = t.id === 'tollens' ? 0.95 : 0;
            ctx.onStepComplete(t.id);
            guide.showToast(`${t.reagent} (warmed): ${t.observation}!`, 'success');
          }
        }
      },
      onDrop: () => { tg.position.copy(tRest); },
    });
  });

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((_dt, elapsed) => {
    flameRig.update(lampLit ? 'blue' : 'off', elapsed);
    rCnt.textContent = `${completed.size}/${tests.length}`;
    rLamp.textContent = lampLit ? 'LIT' : 'OFF';

    const next = tests.find((t) => !completed.has(t.id));
    if (!next) {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: tests.length, totalSteps: tests.length, title: 'All Tests Confirmed!', action: 'Click Save Results to Tab 4!', tone: 'success', progressPct: 100 });
    } else if (addedReagent.has(next.id) && next.needsHeat) {
      lab.setBeaconTarget(tubeMeshes.get(next.id)!.group, 0xf97316);
      guide.updateQuest({
        stepNumber: completed.size + 1,
        totalSteps: tests.length,
        title: `Warm ${next.reagent} Tube`,
        action: lampLit ? 'Drag this test tube back and forth above the lit Spirit Lamp!' : 'Click Light Spirit Lamp, then drag tube over the flame!',
        tone: 'warning',
        progressPct: (completed.size / tests.length) * 100,
      });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({
        stepNumber: completed.size + 1,
        totalSteps: tests.length,
        title: `Run ${next.reagent} Test`,
        action: `Drag the ${next.reagent} bottle over its matching test tube.`,
        progressPct: (completed.size / tests.length) * 100,
      });
    }
  });

  lampBtn.addEventListener('click', () => {
    lampLit = !lampLit;
    lampBtn.textContent = lampLit ? 'Extinguish Lamp' : 'Light Spirit Lamp';
    lampBtn.classList.toggle('btn-danger', lampLit);
  });

  root.querySelector('[data-act="save"]')?.addEventListener('click', () => {
    if (completed.size === 0) {
      guide.showToast('Perform at least one test first!', 'warning');
      return;
    }
    const rows = tests
      .filter((t) => completed.has(t.id))
      .map((t) => ({ testName: t.reagent, observation: t.observation, inference: t.inference }));
    ctx.onReplaceRows(tableId, rows);
    ctx.onStepComplete('log-fg');
    ctx.onStepComplete('log-alc');
    guide.showToast(`Saved ${rows.length} ${groupLabel} observations to Tab 4!`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: () => {
      completed.clear();
      addedReagent.clear();
      tubeHeat.clear();
      lampLit = false;
      lampBtn.textContent = 'Light Spirit Lamp';
      lampBtn.classList.remove('btn-danger');
      tubeMeshes.forEach(({ liqMat }) => {
        liqMat.color.setHex(0xe2e8f0);
        liqMat.opacity = 0.52;
        liqMat.metalness = 0;
      });
      ctx.onClearFault();
      guide.showToast('Reset functional group bench!', 'info');
    },
  };
}
