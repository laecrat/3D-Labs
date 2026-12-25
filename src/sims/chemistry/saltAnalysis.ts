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

const CATIONS = ['Na⁺', 'NH₄⁺', 'Pb²⁺', 'Cu²⁺', 'Fe³⁺', 'Zn²⁺', 'Ba²⁺'] as const;
const ANIONS = ['CO₃²⁻', 'Cl⁻', 'SO₄²⁻', 'NO₃⁻', 'CH₃COO⁻'] as const;
type CationId = (typeof CATIONS)[number];
type AnionId = (typeof ANIONS)[number];

const FLAME_COLOR: Record<CationId, number> = {
  'Na⁺': 0xfacc15,
  'NH₄⁺': 0x38bdf8,
  'Pb²⁺': 0x93c5fd,
  'Cu²⁺': 0x10b981,
  'Fe³⁺': 0xfb923c,
  'Zn²⁺': 0x38bdf8,
  'Ba²⁺': 0x84cc16,
};

const CAM_BENCH: CameraPreset = { pos: [0.0, 2.9, 6.8], target: [0.0, 0.8, 0.0] };
const POS_WIRE_REST = new THREE.Vector3(-2.6, 0.14, 1.15);

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Salt Analysis lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  let targetCation: CationId = CATIONS[Math.floor(rng() * CATIONS.length)]!;
  let targetAnion: AnionId = ANIONS[Math.floor(rng() * ANIONS.length)]!;
  let lampLit = true;
  let flameTint = 0x38bdf8;
  let wireHasSalt = false;
  let logRows: Array<Record<string, string>> = [];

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
        <span class="sim-pill">Tests Run: <strong data-r="cnt">0</strong></span>
        <span class="sim-pill">Last Observation: <strong data-r="obs">Drag flame wire or reagents!</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <select class="filter-select" style="padding:4px 8px;font-size:0.8rem;" data-pick="cat">
            ${CATIONS.map((c) => `<option value="${c}">${c}</option>`).join('')}
          </select>
          <select class="filter-select" style="padding:4px 8px;font-size:0.8rem;" data-pick="an">
            ${ANIONS.map((a) => `<option value="${a}">${a}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm btn-primary" data-act="check">Verify Salt</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const catSel = root.querySelector<HTMLSelectElement>('[data-pick="cat"]')!;
  const anSel = root.querySelector<HTMLSelectElement>('[data-pick="an"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const rObs = root.querySelector<HTMLElement>('[data-r="obs"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Qualitative Salt Analysis (1 Cation + 1 Anion)',
    subtitle: 'Perform a real flame test with the platinum wire, drag reagent bottles onto the anion and cation test tubes, and identify the unknown salt!',
    bullets: [
      '<strong>1. Flame Test:</strong> Drag the <em>Platinum Wire</em> into the unknown Salt Dish, then into the lit Bunsen flame (Na⁺ = golden yellow, Ba²⁺ = apple green, Cu²⁺ = bluish green!).',
      '<strong>2. Anion Tests:</strong> Drag <em>dil. H₂SO₄</em>, <em>AgNO₃</em>, <em>BaCl₂</em>, or <em>FeSO₄</em> onto the Anion Tube.',
      '<strong>3. Cation Tests:</strong> Drag <em>Nessler\'s</em>, <em>K₂CrO₄</em>, <em>NH₄OH</em>, or <em>K₄[Fe(CN)₆]</em> onto the Cation Tube.',
    ],
  });

  // Unknown salt dish
  const saltDish = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.14, 20), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
  saltDish.position.set(-3.1, 0.07, -0.15);
  const sLbl = createLabelSprite('Unknown Salt', 'rgba(15,23,42,0.9)');
  sLbl.position.set(-3.1, 0.65, -0.15);
  lab.scene.add(saltDish, sLbl);

  // Bunsen burner
  const bGroup = new THREE.Group();
  bGroup.position.set(-2.0, 0, -0.3);
  bGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.12, 16), new THREE.MeshStandardMaterial({ color: 0x334155 })));
  const bTube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.56, 14), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85 }));
  bTube.position.y = 0.34;
  const flameRig = createFlameRig();
  flameRig.group.position.y = 0.62;
  const flameTintMat = new THREE.MeshBasicMaterial({ color: flameTint, transparent: true, opacity: 0.6 });
  const flameAura = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 12), flameTintMat);
  flameAura.position.y = 0.82;
  bGroup.add(bTube, flameRig.group, flameAura);
  lab.scene.add(bGroup);

  // Draggable Platinum Flame Wire
  const wireMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.95 }));
  wireMesh.rotation.z = Math.PI / 2;
  wireMesh.position.copy(POS_WIRE_REST);
  lab.scene.add(wireMesh);

  // Anion & Cation test tubes
  const makeTube = (x: number, label: string) => {
    const g = new THREE.Group();
    g.position.set(x, 0.55, -0.35);
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.0, 18), createGlassMaterial(0xf8fafc, 0.38)));
    const liqMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.48 });
    const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.45, 16), liqMat);
    liq.position.y = -0.24;
    const lbl = createLabelSprite(label, 'rgba(15,23,42,0.9)');
    lbl.scale.set(1.05, 0.28, 1);
    lbl.position.set(0, 0.72, 0);
    g.add(liq, lbl);
    lab.scene.add(g);
    return { g, liqMat };
  };
  const anTube = makeTube(-0.1, 'Anion Tube');
  const catTube = makeTube(1.45, 'Cation Tube');

  const logTest = (reagent: string, obs: string, inf: string) => {
    logRows.push({ reagent, observation: obs, inference: inf });
    ctx.onReplaceRows('salt-log', logRows);
    rCnt.textContent = String(logRows.length);
    rObs.textContent = `${reagent}: ${obs}`;
    guide.showToast(`${reagent} -> ${obs}`, 'info');
  };

  const zSalt = lab.addSnapZone({ id: 'z-salt', pos: new THREE.Vector3(-3.1, 0.25, -0.15), radius: 0.65, accepts: ['wire'], color: 0xf8fafc, label: 'Dip Wire in Salt' });
  const zFlame = lab.addSnapZone({ id: 'z-flame', pos: new THREE.Vector3(-2.0, 0.75, -0.3), radius: 0.68, accepts: ['wire'], color: 0xf97316, label: 'Hold in Flame!' });
  const zAn = lab.addSnapZone({ id: 'z-an', pos: new THREE.Vector3(-0.1, 0.65, -0.35), radius: 0.65, accepts: ['r-h2so4', 'r-agno3', 'r-bacl2', 'r-feso4'], color: 0x38bdf8, label: 'Anion Tube' });
  const zCat = lab.addSnapZone({ id: 'z-cat', pos: new THREE.Vector3(1.45, 0.65, -0.35), radius: 0.65, accepts: ['r-nessler', 'r-k2cro4', 'r-nh4oh', 'r-ferro'], color: 0x22c55e, label: 'Cation Tube' });

  lab.registerDraggable(wireMesh, {
    id: 'wire',
    label: 'Drag Flame Wire: Salt Dish → Bunsen Flame',
    carryY: 0.85,
    onDragMove: (_pos, z) => {
      if (z?.id === zSalt.id) { wireHasSalt = true; guide.showToast('Picked up salt crystals on wire! Hold in flame.', 'info'); }
      if (z?.id === zFlame.id && wireHasSalt) {
        flameTint = FLAME_COLOR[targetCation];
        const msg = targetCation === 'Na⁺' ? 'Persistent golden yellow flame!'
          : targetCation === 'Ba²⁺' ? 'Apple-green flame!'
            : targetCation === 'Cu²⁺' ? 'Bluish-green flame!'
              : targetCation === 'Pb²⁺' ? 'Pale bluish flame!'
                : 'No strong diagnostic flame colour';
        logTest('Flame Test', msg, targetCation === 'Na⁺' ? 'Na⁺ likely' : targetCation === 'Ba²⁺' ? 'Ba²⁺ likely' : 'Proceed to wet tests');
        wireHasSalt = false;
        ctx.onStepComplete('flame-dry');
      }
    },
    onDrop: () => { wireMesh.position.copy(POS_WIRE_REST); },
  });

  const reagents: Array<{ id: string; label: string; color: number; x: number; side: 'an' | 'cat' }> = [
    { id: 'r-h2so4', label: 'H₂SO₄', color: 0xfde68a, x: -1.1, side: 'an' },
    { id: 'r-agno3', label: 'AgNO₃', color: 0xe2e8f0, x: -0.35, side: 'an' },
    { id: 'r-bacl2', label: 'BaCl₂', color: 0xbae6fd, x: 0.4, side: 'an' },
    { id: 'r-feso4', label: 'Brown Ring', color: 0x86efac, x: 1.15, side: 'an' },
    { id: 'r-nessler', label: "Nessler's", color: 0xf59e0b, x: 1.9, side: 'cat' },
    { id: 'r-k2cro4', label: 'K₂CrO₄', color: 0xfacc15, x: 2.65, side: 'cat' },
    { id: 'r-nh4oh', label: 'NH₄OH', color: 0x60a5fa, x: 3.4, side: 'cat' },
    { id: 'r-ferro', label: 'K₄[Fe(CN)₆]', color: 0x3b82f6, x: 4.15, side: 'cat' },
  ];

  reagents.forEach((rg) => {
    const rest = new THREE.Vector3(rg.x, 0.28, 1.18);
    const bg = new THREE.Group();
    bg.position.copy(rest);
    bg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.52, 14), new THREE.MeshStandardMaterial({ color: rg.color, roughness: 0.35 })));
    const lbl = createLabelSprite(rg.label, 'rgba(15,23,42,0.9)');
    lbl.scale.set(0.84, 0.22, 1);
    lbl.position.set(0, 0.5, 0);
    bg.add(lbl);
    lab.scene.add(bg);

    let fired = false;
    lab.registerDraggable(bg, {
      id: rg.id,
      label: `Drag ${rg.label} → ${rg.side === 'an' ? 'Anion' : 'Cation'} Tube`,
      carryY: 1.0,
      onDragMove: (_pos, z) => {
        const hit = (rg.side === 'an' && z?.id === zAn.id) || (rg.side === 'cat' && z?.id === zCat.id);
        if (!hit || fired) return;
        fired = true;
        if (rg.side === 'an') {
          ctx.onStepComplete('test-anion');
          if (rg.id === 'r-h2so4') {
            if (targetAnion === 'CO₃²⁻') { anTube.liqMat.color.setHex(0xffffff); logTest('dil. H₂SO₄', 'Brisk effervescence (CO₂)', 'CO₃²⁻ present'); }
            else if (targetAnion === 'CH₃COO⁻') { anTube.liqMat.color.setHex(0xfef3c7); logTest('dil. H₂SO₄', 'Vinegar smell on warming', 'CH₃COO⁻ present'); }
            else if (targetAnion === 'NO₃⁻') { anTube.liqMat.color.setHex(0xb45309); logTest('conc. H₂SO₄', 'Brown NO₂ fumes evolved', 'NO₃⁻ likely'); }
            else if (targetAnion === 'Cl⁻') { anTube.liqMat.color.setHex(0xf8fafc); logTest('conc. H₂SO₄', 'Pungent HCl gas', 'Cl⁻ likely'); }
            else logTest('H₂SO₄', 'No effervescence or gas', 'Check independent SO₄²⁻ test');
          } else if (rg.id === 'r-agno3') {
            if (targetAnion === 'Cl⁻') { anTube.liqMat.color.setHex(0xffffff); anTube.liqMat.opacity = 0.96; logTest('AgNO₃', 'Curdy white AgCl ppt!', 'Cl⁻ confirmed'); }
            else logTest('AgNO₃', 'No curdy white ppt', 'Cl⁻ absent');
          } else if (rg.id === 'r-bacl2') {
            if (targetAnion === 'SO₄²⁻') { anTube.liqMat.color.setHex(0xffffff); anTube.liqMat.opacity = 0.96; logTest('BaCl₂', 'White insoluble BaSO₄ ppt!', 'SO₄²⁻ confirmed'); }
            else logTest('BaCl₂', 'No insoluble white ppt', 'SO₄²⁻ absent');
          } else if (rg.id === 'r-feso4') {
            if (targetAnion === 'NO₃⁻') { anTube.liqMat.color.setHex(0x78350f); anTube.liqMat.opacity = 0.92; logTest('Brown Ring', 'Dark brown ring at junction!', 'NO₃⁻ confirmed'); }
            else logTest('Brown Ring', 'No brown ring formed', 'NO₃⁻ absent');
          }
        } else {
          ctx.onStepComplete('test-cation');
          if (rg.id === 'r-nessler') {
            if (targetCation === 'NH₄⁺') { catTube.liqMat.color.setHex(0x9a3412); catTube.liqMat.opacity = 0.95; logTest("Nessler's", 'Reddish-brown ppt!', 'NH₄⁺ confirmed'); }
            else logTest("Nessler's", 'No brown ppt', 'NH₄⁺ absent');
          } else if (rg.id === 'r-k2cro4') {
            if (targetCation === 'Pb²⁺' || targetCation === 'Ba²⁺') { catTube.liqMat.color.setHex(0xfacc15); catTube.liqMat.opacity = 0.95; logTest('K₂CrO₄', 'Bright yellow chromate ppt!', `${targetCation} confirmed`); }
            else logTest('K₂CrO₄', 'No yellow ppt', 'Pb²⁺/Ba²⁺ absent');
          } else if (rg.id === 'r-nh4oh') {
            if (targetCation === 'Cu²⁺') { catTube.liqMat.color.setHex(0x1d4ed8); catTube.liqMat.opacity = 0.95; logTest('NH₄OH', 'Deep azure blue solution!', 'Cu²⁺ confirmed'); }
            else logTest('NH₄OH', 'No deep blue colour', 'Cu²⁺ absent');
          } else if (rg.id === 'r-ferro') {
            if (targetCation === 'Fe³⁺') { catTube.liqMat.color.setHex(0x1e3a8a); catTube.liqMat.opacity = 0.96; logTest('K₄[Fe(CN)₆]', 'Prussian blue ppt!', 'Fe³⁺ confirmed'); }
            else if (targetCation === 'Zn²⁺') { catTube.liqMat.color.setHex(0xbfdbfe); catTube.liqMat.opacity = 0.95; logTest('K₄[Fe(CN)₆]', 'Bluish-white ppt!', 'Zn²⁺ confirmed'); }
            else logTest('K₄[Fe(CN)₆]', 'No blue/bluish-white ppt', 'Fe³⁺/Zn²⁺ absent');
          }
        }
      },
      onDrop: () => { fired = false; bg.position.copy(rest); },
    });
  });

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((_dt, elapsed) => {
    flameRig.update(lampLit ? 'blue' : 'off', elapsed);
    flameTintMat.color.setHex(flameTint);
    flameAura.visible = lampLit;
    guide.updateQuest({
      stepNumber: 1,
      totalSteps: 2,
      title: `Identify Unknown Salt (${logRows.length} tests)`,
      action: 'Drag Flame Wire (Salt -> Flame) and drag Reagents onto Anion/Cation tubes, then click Verify Salt!',
      progressPct: Math.min(95, logRows.length * 18),
    });
  });

  root.querySelector('[data-act="check"]')?.addEventListener('click', () => {
    const pickedCat = catSel.value as CationId;
    const pickedAn = anSel.value as AnionId;
    if (pickedCat === targetCation && pickedAn === targetAnion) {
      ctx.onStepComplete('identify-salt');
      guide.showToast(`Correct! Unknown salt is ${targetCation} + ${targetAnion}!`, 'success');
      logTest('Final Check', `Confirmed ${targetCation} & ${targetAnion}`, 'CORRECT');
    } else {
      ctx.onFaultTrigger('wrong-identification', `Guessed ${pickedCat} + ${pickedAn}, but tests indicate a different ion pair!`);
      guide.showToast(`Not quite (${pickedCat} + ${pickedAn}). Check confirmatory tests carefully!`, 'danger');
    }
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
      targetCation = CATIONS[Math.floor(rng() * CATIONS.length)]!;
      targetAnion = ANIONS[Math.floor(rng() * ANIONS.length)]!;
      flameTint = 0x38bdf8; wireHasSalt = false; logRows = [];
      anTube.liqMat.color.setHex(0xe2e8f0); anTube.liqMat.opacity = 0.48;
      catTube.liqMat.color.setHex(0xe2e8f0); catTube.liqMat.opacity = 0.48;
      rCnt.textContent = '0'; rObs.textContent = 'New unknown salt loaded!';
      ctx.onClearFault();
      guide.showToast('New randomized unknown salt ready!', 'info');
    },
  };
}
