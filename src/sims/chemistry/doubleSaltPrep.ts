import * as THREE from 'three';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { clamp, createSeededRng, randomGaussian } from '../../core/math';
import { formatFixed, snapToLeastCount } from '../../core/validation';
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

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.1, 6.4], target: [0.0, 0.7, 0.0] };
const POS_SALT1 = new THREE.Vector3(-2.6, 0.0, 0.1);
const POS_SALT2 = new THREE.Vector3(-1.85, 0.0, 0.7);
const POS_ACID = new THREE.Vector3(-1.25, 0.0, -0.5);
const POS_DISH_COOL = new THREE.Vector3(2.2, 0.08, 0.25);
const POS_TRIPOD_TOP = new THREE.Vector3(0.45, 0.94, 0.0);

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Salt Preparation lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  const isMohr = ctx.practical.id.includes('mohrs');
  const cfg = isMohr
    ? {
        title: "Preparation of Mohr's Salt",
        s1Name: 'FeSO₄·7H₂O', s1Mass: 7.0, s1Color: 0x86efac,
        s2Name: '(NH₄)₂SO₄', s2Mass: 3.3, s2Color: 0xf8fafc,
        crystalColor: 0x86efac, crystalName: 'pale green monoclinic',
        theoreticalG: 9.87, tableId: 'mohr-prep-readings',
        k1: 'feso4G', k2: 'nh4so4G',
        faultAcid: 'forgot-h2so4-prep', faultHeat: 'overheated-dry',
      }
    : {
        title: 'Preparation of Potash Alum',
        s1Name: 'K₂SO₄', s1Mass: 2.5, s1Color: 0xf8fafc,
        s2Name: 'Al₂(SO₄)₃·18H₂O', s2Mass: 10.0, s2Color: 0xe0f2fe,
        crystalColor: 0xe0f2fe, crystalName: 'colourless octahedral',
        theoreticalG: 13.6, tableId: 'alum-prep-readings',
        k1: 'k2so4G', k2: 'al2so4G',
        faultAcid: 'forgot-h2so4-alum', faultHeat: 'overheated-alum',
      };

  let rng = createSeededRng(ctx.seed);
  let hasS1 = false;
  let hasS2 = false;
  let hasAcid = false;
  let burnerLit = false;
  let dishPlace: 'cool' | 'tripod' = 'cool';
  let concPct = 0; // 0..100 crystallization point, > 125 = ruined/dry
  let crystalGrowth = 0;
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
        <span class="sim-pill">${cfg.s1Name}: <strong data-r="s1">NO</strong></span>
        <span class="sim-pill">${cfg.s2Name}: <strong data-r="s2">NO</strong></span>
        <span class="sim-pill">H₂SO₄: <strong data-r="ac">NO</strong></span>
        <span class="sim-pill">Conc: <strong data-r="co">0%</strong></span>
        <span class="sim-pill">Crystals: <strong data-r="cr">0%</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <button type="button" class="btn btn-sm" data-act="burner">Burner: OFF</button>
          <span class="sim-focus-label">Drag Salts + H₂SO₄ → Dish · Heat on Tripod → Cool Pad!</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Weigh &amp; Log Yield</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const burnerBtn = root.querySelector<HTMLButtonElement>('[data-act="burner"]')!;
  const rS1 = root.querySelector<HTMLElement>('[data-r="s1"]')!;
  const rS2 = root.querySelector<HTMLElement>('[data-r="s2"]')!;
  const rAc = root.querySelector<HTMLElement>('[data-r="ac"]')!;
  const rCo = root.querySelector<HTMLElement>('[data-r="co"]')!;
  const rCr = root.querySelector<HTMLElement>('[data-r="cr"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: cfg.title,
    subtitle: `Mix equimolar salts with dilute H₂SO₄, concentrate on the lit Bunsen burner to crystallization point, then cool slowly to grow ${cfg.crystalName} crystals.`,
    bullets: [
      `<strong>1. Mix Salts:</strong> Drag <em>${cfg.s1Name}</em>, <em>${cfg.s2Name}</em>, and <em>dil. H₂SO₄</em> into the China Dish.`,
      '<strong>2. Concentrate:</strong> Click <em>Burner ON</em> and drag the <em>China Dish</em> onto the <em>Tripod</em> until concentration hits 100%.',
      '<strong>3. Cool &amp; Grow:</strong> Drag the dish off the flame onto the blue <em>Cooling Pad</em> to grow pure crystals without boiling dry!',
    ],
  });

  // Salt jars & acid bottle
  const makeJar = (pos: THREE.Vector3, color: number, text: string) => {
    const g = new THREE.Group();
    g.position.copy(pos);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.56, 18), new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
    body.position.y = 0.28;
    const lbl = createLabelSprite(text, 'rgba(15,23,42,0.9)');
    lbl.position.set(0, 0.8, 0);
    g.add(body, lbl);
    lab.scene.add(g);
    return g;
  };
  const jar1 = makeJar(POS_SALT1, cfg.s1Color, `${cfg.s1Name}`);
  const jar2 = makeJar(POS_SALT2, cfg.s2Color, `${cfg.s2Name}`);
  const acidBottle = makeJar(POS_ACID, 0xfde68a, 'dil. H₂SO₄');

  // Bunsen burner + tripod
  const burnerRig = new THREE.Group();
  burnerRig.position.set(0.45, 0, 0);
  burnerRig.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.1, 18), new THREE.MeshStandardMaterial({ color: 0x334155 })));
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.5, 14), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85 }));
  tube.position.y = 0.3;
  burnerRig.add(tube);
  const flameRig = createFlameRig();
  flameRig.group.position.y = 0.55;
  burnerRig.add(flameRig.group);
  const gauze = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.03, 0.84), new THREE.MeshStandardMaterial({ color: 0x64748b }));
  gauze.position.y = 0.92;
  burnerRig.add(gauze);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.94, 8), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
    leg.position.set(Math.cos(a) * 0.4, 0.47, Math.sin(a) * 0.4);
    burnerRig.add(leg);
  }
  lab.scene.add(burnerRig);

  // Cooling pad
  const pad = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 1.1), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.5 }));
  pad.position.set(POS_DISH_COOL.x, 0.04, POS_DISH_COOL.z);
  const pLbl = createLabelSprite('Cooling Pad', 'rgba(2,132,199,0.9)');
  pLbl.position.set(POS_DISH_COOL.x, 0.95, POS_DISH_COOL.z);
  lab.scene.add(pad, pLbl);

  // Draggable China dish with solution + crystals
  const dishGroup = new THREE.Group();
  dishGroup.position.copy(POS_DISH_COOL);
  const dishBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.3, 0.24, 24), createGlassMaterial(0xf8fafc, 0.88));
  dishBowl.position.y = 0.12;
  const solMat = new THREE.MeshBasicMaterial({ color: cfg.crystalColor, transparent: true, opacity: 0 });
  const solDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.32, 0.06, 20), solMat);
  solDisc.position.y = 0.18;
  const crystalCluster = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const cg = new THREE.Mesh(new THREE.OctahedronGeometry(0.095), new THREE.MeshStandardMaterial({ color: cfg.crystalColor, roughness: 0.2 }));
    cg.position.set(Math.cos(i) * 0.16, 0.24, Math.sin(i) * 0.16);
    crystalCluster.add(cg);
  }
  crystalCluster.visible = false;
  dishGroup.add(dishBowl, solDisc, crystalCluster);
  lab.scene.add(dishGroup);

  const zDish = lab.addSnapZone({ id: 'dish-zone', pos: dishGroup.position.clone(), radius: 0.78, accepts: ['j1', 'j2', 'acid'], color: 0x38bdf8, label: 'Add to China Dish' });
  const zTripod = lab.addSnapZone({ id: 'tripod-zone', pos: POS_TRIPOD_TOP.clone(), radius: 0.82, accepts: ['dish'], color: 0xf97316, label: 'Heat on Tripod' });
  const zCool = lab.addSnapZone({ id: 'cool-zone', pos: POS_DISH_COOL.clone(), radius: 0.82, accepts: ['dish'], color: 0x0284c7, label: 'Cool & Crystallize' });

  const makeAdder = (obj: THREE.Object3D, id: string, rest: THREE.Vector3, onAdd: () => void, label: string) => {
    lab.registerDraggable(obj, {
      id,
      label,
      carryY: 1.0,
      onDragMove: (_pos, zone) => {
        if (zone?.id === zDish.id) onAdd();
      },
      onDrop: () => { obj.position.copy(rest); },
    });
  };
  makeAdder(jar1, 'j1', POS_SALT1, () => { if (!hasS1) { hasS1 = true; guide.showToast(`Added ${cfg.s1Name}!`, 'success'); } }, `Drag ${cfg.s1Name} → China Dish`);
  makeAdder(jar2, 'j2', POS_SALT2, () => { if (!hasS2) { hasS2 = true; guide.showToast(`Added ${cfg.s2Name}!`, 'success'); } }, `Drag ${cfg.s2Name} → China Dish`);
  makeAdder(acidBottle, 'acid', POS_ACID, () => { if (!hasAcid) { hasAcid = true; guide.showToast('Added dilute H₂SO₄ (prevents hydrolysis)!', 'success'); } }, 'Drag dil. H₂SO₄ → China Dish');

  lab.registerDraggable(dishGroup, {
    id: 'dish',
    label: 'Drag China Dish: Tripod (heat) ↔ Cooling Pad',
    carryY: 1.15,
    onDrop: (_pos, zone) => {
      if (zone?.id === zTripod.id) {
        dishPlace = 'tripod';
        dishGroup.position.copy(POS_TRIPOD_TOP);
      } else if (zone?.id === zCool.id) {
        dishPlace = 'cool';
        dishGroup.position.copy(POS_DISH_COOL);
      } else {
        dishGroup.position.copy(dishPlace === 'tripod' ? POS_TRIPOD_TOP : POS_DISH_COOL);
      }
      zDish.setPosition(dishGroup.position.clone());
    },
  });

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((dt, elapsed) => {
    flameRig.update(burnerLit ? 'blue' : 'off', elapsed);
    solMat.opacity = hasS1 || hasS2 ? 0.65 : 0;
    if (hasS1 && hasS2 && !hasAcid) solMat.color.setHex(0xb45309);
    else solMat.color.setHex(cfg.crystalColor);

    if (dishPlace === 'tripod' && burnerLit && hasS1 && hasS2) {
      concPct = clamp(concPct + dt * 20, 0, 140);
      if (concPct > 125) {
        ctx.onFaultTrigger(cfg.faultHeat, 'Overheated past crystallization point to dryness!');
      }
    }
    if (dishPlace === 'cool' && concPct >= 90 && concPct <= 125) {
      crystalGrowth = clamp(crystalGrowth + dt * 32, 0, 100);
      crystalCluster.visible = crystalGrowth > 8;
      const s = 0.25 + (crystalGrowth / 100) * 0.9;
      crystalCluster.scale.set(s, s, s);
    }

    rS1.textContent = hasS1 ? 'YES' : 'NO';
    rS2.textContent = hasS2 ? 'YES' : 'NO';
    rAc.textContent = hasAcid ? 'YES' : 'NO';
    rCo.textContent = `${Math.round(clamp(concPct, 0, 100))}%`;
    rCr.textContent = `${Math.round(crystalGrowth)}%`;

    if (!hasS1 || !hasS2 || !hasAcid) {
      lab.setBeaconTarget(!hasS1 ? jar1 : !hasS2 ? jar2 : acidBottle, 0x38bdf8);
      guide.updateQuest({ stepNumber: 1, totalSteps: 3, title: 'Mix Reagents', action: 'Drag both salt jars and dil. H₂SO₄ over the China Dish.', progressPct: 20 });
    } else if (concPct < 95) {
      lab.setBeaconTarget(dishPlace !== 'tripod' ? dishGroup : null, 0xf97316);
      guide.updateQuest({ stepNumber: 2, totalSteps: 3, title: 'Concentrate to 100%', action: burnerLit ? 'Wait on tripod until Conc hits 100%.' : 'Click Burner: ON and drag China Dish onto the Tripod!', tone: 'warning', progressPct: 35 + concPct * 0.35 });
    } else if (crystalGrowth < 95) {
      lab.setBeaconTarget(dishPlace !== 'cool' ? dishGroup : null, 0x0284c7);
      guide.updateQuest({ stepNumber: 3, totalSteps: 3, title: 'Cool & Crystallize', action: 'Move China Dish off the flame onto the blue Cooling Pad!', tone: 'success', progressPct: 75 + crystalGrowth * 0.2 });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 3, totalSteps: 3, title: logged ? 'Complete!' : 'Crystals Grown!', action: logged ? 'Check yield in Tab 4.' : 'Click Weigh & Log Yield!', tone: 'success', progressPct: 100 });
    }
  });

  burnerBtn.addEventListener('click', () => {
    burnerLit = !burnerLit;
    burnerBtn.textContent = burnerLit ? 'Burner: LIT' : 'Burner: OFF';
    burnerBtn.classList.toggle('btn-danger', burnerLit);
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    if (crystalGrowth < 70) {
      guide.showToast('Complete crystallization on the Cooling Pad first!', 'warning');
      return;
    }
    if (!hasAcid) ctx.onFaultTrigger(cfg.faultAcid, 'Dilute H₂SO₄ was omitted; partial hydrolysis occurred.');
    const yieldPct = clamp(74 + rng() * 14 + (hasAcid ? 0 : -18) + (concPct > 125 ? -22 : 0), 30, 94);
    const actualG = snapToLeastCount((cfg.theoreticalG * yieldPct) / 100 + randomGaussian(rng, 0, 0.08), 0.01);
    const pct = (actualG / cfg.theoreticalG) * 100;
    ctx.onReplaceRows(cfg.tableId, [
      { [cfg.k1]: cfg.s1Mass, [cfg.k2]: cfg.s2Mass, actualG: Number(formatFixed(actualG, 2)), yieldPct: Number(formatFixed(pct, 1)) },
    ]);
    logged = true;
    guide.showToast(`Obtained ${formatFixed(actualG, 2)} g of ${cfg.crystalName} crystals (${formatFixed(pct, 1)}% yield)!`, 'success');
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
      hasS1 = false; hasS2 = false; hasAcid = false; burnerLit = false; dishPlace = 'cool';
      concPct = 0; crystalGrowth = 0; logged = false; crystalCluster.visible = false;
      burnerBtn.textContent = 'Burner: OFF'; burnerBtn.classList.remove('btn-danger');
      dishGroup.position.copy(POS_DISH_COOL); zDish.setPosition(POS_DISH_COOL.clone());
      ctx.onClearFault();
      guide.showToast('Fresh preparation bench ready!', 'info');
    },
  };
}
