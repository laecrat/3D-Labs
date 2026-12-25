import * as THREE from 'three';
import type { BiologyPractical } from '../../types/practical';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { clamp, createSeededRng } from '../../core/math';
import { formatFixed } from '../../core/validation';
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

type MitoticPhase = 'interphase' | 'prophase' | 'metaphase' | 'anaphase' | 'telophase';

interface CellData {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  phase: MitoticPhase;
  rot: number;
  seedOffset: number;
  classified?: MitoticPhase;
}

const PHASE_LIST: Array<{ id: MitoticPhase; label: string; short: string }> = [
  { id: 'interphase', label: 'Interphase', short: 'I' },
  { id: 'prophase', label: 'Prophase', short: 'P' },
  { id: 'metaphase', label: 'Metaphase', short: 'M' },
  { id: 'anaphase', label: 'Anaphase', short: 'A' },
  { id: 'telophase', label: 'Telophase', short: 'T' },
];

const PHASE_CLUES: Record<MitoticPhase, string> = {
  interphase: 'Intact nuclear membrane, diffuse chromatin, and 1–2 dark nucleoli.',
  prophase: 'Thickening coiled thread-like chromosomes with fading nuclear envelope.',
  metaphase: 'Thick X-shaped chromosomes aligned along the central equatorial plate.',
  anaphase: 'Sister chromatids migrating toward opposite poles (V/J/L shapes).',
  telophase: 'Two daughter nuclei reforming with a forming cell plate across the middle.',
};

const POS_ONION = new THREE.Vector3(-3.65, 0, 0.15);
const POS_FORCEPS_REST = new THREE.Vector3(-3.2, 0.1, 1.3);
const POS_LAMP = new THREE.Vector3(-2.3, 0, 0.05);
const POS_MATCH_REST = new THREE.Vector3(-2.55, 0.08, 1.15);
const POS_TUBE_REST = new THREE.Vector3(-1.55, 0.48, -0.75);
const POS_WATER_BEAKER = new THREE.Vector3(-1.25, 0, 0.35);
const POS_SLIDE_PREP = new THREE.Vector3(-0.05, 0.06, 0.35);
const POS_STAIN_BOTTLE = new THREE.Vector3(-0.45, 0.04, -0.75);
const POS_COVERSLIP_REST = new THREE.Vector3(0.55, 0.06, 1.1);
const POS_BLOT_REST = new THREE.Vector3(-0.45, 0.06, 1.15);
const POS_SCOPE = new THREE.Vector3(2.25, 0, 0.08);

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.8, 8.6], target: [-0.2, 1.0, 0.0] };
const CAM_PREP: CameraPreset = { pos: [-1.5, 2.6, 5.1], target: [-1.5, 0.55, 0.1] };
const CAM_SCOPE: CameraPreset = { pos: [2.75, 2.4, 4.4], target: [2.2, 1.15, 0.1] };

export function mount(ctx: SimulationMountContext): SimulationHandle {
  const practical = ctx.practical as BiologyPractical;

  if (!isWebGLAvailable()) {
    const fallback = document.createElement('div');
    fallback.className = 'callout callout-danger';
    fallback.style.margin = '16px';
    fallback.innerHTML = '<strong>WebGL is required for the 3D Biology lab.</strong> Please enable hardware acceleration or use a modern browser.';
    ctx.container.append(fallback);
    return { dispose: () => fallback.remove(), reset: () => {} };
  }

  let currentSeed = ctx.seed;
  let rng = createSeededRng(currentSeed);

  // Physical prep state
  let forcepsHasTip = false;
  let tipInTube = false;
  let wrongZoneCut = false;
  let lampLit = false;
  let tubeOverFlame = false;
  let hydrolysisProgress = 0; // 0..1
  let rinsed = false;
  let tipOnSlide = false;
  let stainDrops = 0;
  let dropCooldown = 0;
  let coverslipAngleDeg = 45;
  let coverslipPlaced = false;
  let squashPressure = 0;
  let blottingOnSlide = false;
  let slideMounted = false;

  // Microscope state
  let magnification: 10 | 45 | 100 = 10;
  let displayScale = 0.56;
  let coarseFocus = 34;
  let fineFocus = 68;
  let iris = 0.92;
  let panX = 0;
  let panY = 0;
  let selectedCellId: number | null = null;
  let quizBlindMode = false;
  let tally: Record<MitoticPhase, number> = { interphase: 0, prophase: 0, metaphase: 0, anaphase: 0, telophase: 0 };
  let eyepieceOpen = false;

  let cells: CellData[] = [];
  let bubbles: Array<{ x: number; y: number; r: number }> = [];

  const generateCells = () => {
    cells = [];
    const cols = 8;
    const rows = 7;
    const cellW = 92;
    const cellH = 66;
    let id = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const roll = rng();
        let phase: MitoticPhase = 'interphase';
        if (wrongZoneCut) {
          phase = roll < 0.95 ? 'interphase' : 'prophase';
        } else {
          if (roll < 0.74) phase = 'interphase';
          else if (roll < 0.86) phase = 'prophase';
          else if (roll < 0.915) phase = 'metaphase';
          else if (roll < 0.958) phase = 'anaphase';
          else phase = 'telophase';
        }
        cells.push({
          id: id++,
          x: (c - cols / 2 + 0.5) * (cellW + 4) + (rng() - 0.5) * 6,
          y: (r - rows / 2 + 0.5) * (cellH + 4) + (rng() - 0.5) * 5,
          w: wrongZoneCut ? cellW + 18 : cellW - rng() * 6,
          h: cellH - rng() * 5,
          phase,
          rot: (rng() - 0.5) * 0.08,
          seedOffset: Math.floor(rng() * 10000),
        });
      }
    }
    if (!wrongZoneCut) {
      const ensure = (p: MitoticPhase, i: number) => {
        if (!cells.some((cl) => cl.phase === p) && cells[i]) cells[i]!.phase = p;
      };
      ensure('prophase', 18);
      ensure('metaphase', 27);
      ensure('anaphase', 29);
      ensure('telophase', 35);
    }
    bubbles = [
      { x: -115, y: -55, r: 28 },
      { x: 138, y: 74, r: 22 },
      { x: 40, y: -108, r: 16 },
    ];
  };
  generateCells();

  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn" data-cam="bench">Bench</button>
        <button type="button" class="lab3d-cam-btn" data-cam="prep">Prep</button>
        <button type="button" class="lab3d-cam-btn" data-cam="scope">Scope</button>
        <button type="button" class="lab3d-cam-btn" data-act="toggle-eye" style="background:rgba(21,128,61,0.88);">Eyepiece</button>
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">⛶ Full Screen</button>
      </div>

      <div data-role="eye-overlay" style="display:none;position:absolute;inset:0;z-index:10;background:rgba(2,6,23,0.9);backdrop-filter:blur(6px);flex-direction:column;align-items:center;justify-content:center;padding:10px;gap:8px;">
        <div style="display:flex;width:100%;max-width:640px;justify-content:space-between;align-items:center;color:#f8fafc;font-size:0.82rem;">
          <span class="mono" data-r="eye-hud">10× · Drag to pan · Click cell to classify</span>
          <button type="button" class="lab3d-cam-btn" data-act="close-eye">← Back to 3D Bench</button>
        </div>
        <canvas data-role="eye-canvas" width="460" height="340" style="width:min(460px, 100%);height:auto;border-radius:12px;border:2px solid #334155;cursor:crosshair;touch-action:none;"></canvas>
        <div class="sim-classify-bar" data-role="classify-bar" style="display:none;border-radius:8px;max-width:640px;width:100%;justify-content:center;">
          <strong style="margin-right:4px;">Phase?</strong>
          ${PHASE_LIST.map((p) => `<button type="button" class="btn btn-sm" data-pick="${p.id}">${p.label}</button>`).join('')}
          <button type="button" class="btn btn-sm btn-ghost" data-act="cancel-pick">×</button>
        </div>
      </div>
    </div>

    <div class="sim-controls">
      <div class="sim-readout-strip">
        <span class="sim-pill">Lamp: <strong data-r="lamp">OFF</strong></span>
        <span class="sim-pill">HCl: <strong data-r="hcl">0%</strong></span>
        <span class="sim-pill">Stain: <strong data-r="stain">0</strong> drops</span>
        <span class="sim-pill">Squash: <strong data-r="sq">0%</strong></span>
        <span class="sim-pill">Obj: <strong data-r="mag">10×</strong></span>
        <span class="sim-pill">Tallied: <strong data-r="tot">0</strong></span>
        <span class="sim-pill">MI: <strong data-r="mi">—</strong></span>
      </div>

      <div class="sim-focus-bar">
        <div class="sim-step-group" data-step="cut">
          <span class="sim-focus-label">✋ Drag <strong>Forceps</strong> over Onion Roots (snip tip) → drop into <strong>1 M HCl Tube</strong>!</span>
        </div>

        <div class="sim-step-group" data-step="lamp">
          <span class="sim-focus-label">🔥 Drag <strong>Match/Lighter</strong> onto Spirit Lamp wick to light it!</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="light-lamp">Strike Match</button>
        </div>

        <div class="sim-step-group" data-step="hcl">
          <span class="sim-focus-label">✋ Pick up &amp; hold <strong>1 M HCl Tube</strong> above the lit Spirit Lamp flame (<strong data-r="hcl2">0%</strong>)</span>
        </div>

        <div class="sim-step-group" data-step="rinse">
          <span class="sim-focus-label">✋ Drag <strong>HCl Tube</strong> → <strong>Water Beaker</strong> (rinse) → <strong>Glass Slide</strong>!</span>
        </div>

        <div class="sim-step-group" data-step="stain">
          <span class="sim-focus-label">✋ Drag <strong>Acetocarmine Bottle</strong> above Glass Slide to drip 2–3 drops</span>
        </div>

        <div class="sim-step-group" data-step="slip">
          <label class="sim-focus-slider" style="max-width:190px;">
            <span>Angle (<strong data-r="ang">45°</strong>)</span>
            <input type="range" min="0" max="45" step="5" value="45" data-ctrl="angle" />
          </label>
          <span class="sim-focus-label">✋ Drag <strong>Blue Coverslip</strong> onto the Glass Slide!</span>
        </div>

        <div class="sim-step-group" data-step="squash">
          <span class="sim-focus-label">✋ Drag <strong>Blotting Paper</strong> onto Slide &amp; press gently (<strong data-r="sq2">0%</strong>)</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="hold-squash">Hold: Press Paper</button>
        </div>

        <div class="sim-step-group" data-step="mount">
          <span class="sim-focus-label">✋ Pick up prepared <strong>Glass Slide</strong> &amp; place it on the <strong>Microscope Stage</strong>!</span>
        </div>

        <div class="sim-step-group" data-step="scope">
          <select class="filter-select" style="padding:4px 8px;font-size:0.8rem;" data-ctrl="mag">
            <option value="10" selected>10× Scan</option>
            <option value="45">45× Tally</option>
            <option value="100">100× Oil</option>
          </select>
          <label class="sim-focus-slider" style="max-width:145px;">
            <span>Coarse (<strong data-r="coarse">34</strong>)</span>
            <input type="range" min="0" max="100" value="34" data-ctrl="coarse" />
          </label>
          <label class="sim-focus-slider" style="max-width:135px;">
            <span>Fine (<strong data-r="fine">68</strong>)</span>
            <input type="range" min="0" max="100" value="68" data-ctrl="fine" />
          </label>
          <button type="button" class="btn btn-sm" data-act="open-eye-bar">Open Eyepiece</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="log-tally">Save Tally</button>
        </div>
      </div>

      <details class="sim-more-drawer">
        <summary>⚙ Extra Tools &amp; Lab Mistakes</summary>
        <div class="sim-actions-row" style="margin-top:6px;">
          <label class="sim-focus-slider" style="max-width:220px;">
            <span>Iris Light (<strong data-r="iris">92%</strong>)</span>
            <input type="range" min="35" max="115" value="92" data-ctrl="iris" />
          </label>
          <label class="sim-toggle"><input type="checkbox" data-ctrl="blind" /> Quiz mode (hide check)</label>
          <label class="sim-toggle"><input type="checkbox" data-fault="wrong-zone" /> Cut 1 cm above tip (wrong zone)</label>
          <button type="button" class="btn btn-sm btn-ghost" data-act="extinguish-lamp">Extinguish Lamp</button>
        </div>
      </details>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const eyeOverlay = root.querySelector<HTMLElement>('[data-role="eye-overlay"]')!;
  const eyeCanvas = root.querySelector<HTMLCanvasElement>('[data-role="eye-canvas"]')!;
  const eyeCtx = eyeCanvas.getContext('2d')!;
  const eyeHud = root.querySelector<HTMLElement>('[data-r="eye-hud"]')!;
  const classifyBar = root.querySelector<HTMLElement>('[data-role="classify-bar"]')!;

  const magSelect = root.querySelector<HTMLSelectElement>('[data-ctrl="mag"]')!;
  const coarseInput = root.querySelector<HTMLInputElement>('[data-ctrl="coarse"]')!;
  const fineInput = root.querySelector<HTMLInputElement>('[data-ctrl="fine"]')!;
  const irisInput = root.querySelector<HTMLInputElement>('[data-ctrl="iris"]')!;
  const angleInput = root.querySelector<HTMLInputElement>('[data-ctrl="angle"]')!;
  const blindChk = root.querySelector<HTMLInputElement>('[data-ctrl="blind"]')!;
  const wrongZoneChk = root.querySelector<HTMLInputElement>('[data-fault="wrong-zone"]')!;
  const fsBtn = root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!;
  const disposeFs = attachFullscreenToggle(root, fsBtn);
  const stepGroups = root.querySelectorAll<HTMLElement>('[data-step]');
  const setActiveStep = (key: string) => {
    stepGroups.forEach((g) => g.classList.toggle('active', g.dataset['step'] === key));
  };
  setActiveStep('cut');

  const rLamp = root.querySelector<HTMLElement>('[data-r="lamp"]')!;
  const rHcl = root.querySelector<HTMLElement>('[data-r="hcl"]')!;
  const rHcl2 = root.querySelector<HTMLElement>('[data-r="hcl2"]')!;
  const rStain = root.querySelector<HTMLElement>('[data-r="stain"]')!;
  const rSq = root.querySelector<HTMLElement>('[data-r="sq"]')!;
  const rSq2 = root.querySelector<HTMLElement>('[data-r="sq2"]')!;
  const rMag = root.querySelector<HTMLElement>('[data-r="mag"]')!;
  const rTot = root.querySelector<HTMLElement>('[data-r="tot"]')!;
  const rMi = root.querySelector<HTMLElement>('[data-r="mi"]')!;
  const rAng = root.querySelector<HTMLElement>('[data-r="ang"]')!;
  const rCoarse = root.querySelector<HTMLElement>('[data-r="coarse"]')!;
  const rFine = root.querySelector<HTMLElement>('[data-r="fine"]')!;
  const rIris = root.querySelector<HTMLElement>('[data-r="iris"]')!;

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Onion Root Tip Mitosis — Hands-On 3D Lab',
    subtitle: 'Cut the tip, light the spirit lamp, warm HCl tube in the flame, stain, lower coverslip, squash & place your slide onto the microscope!',
    bullets: [
      '<strong>1. Harvest &amp; Soften:</strong> Drag <em>Forceps</em> over the onion roots to cut a tip → drop into the <em>1 M HCl Tube</em> → light the <em>Spirit Lamp</em> → hold the tube over the flame!',
      '<strong>2. Rinse &amp; Stain:</strong> Carry the tube over the <em>Water Beaker</em> to rinse, then over the <em>Glass Slide</em>. Hold the <em>Acetocarmine Bottle</em> above the slide to drip stain!',
      '<strong>3. Mount Yourself:</strong> Drag the <em>Coverslip</em> (keep 45° angle to avoid bubbles!), place <em>Blotting Paper</em> to squash, then carry the prepared <em>Glass Slide</em> onto the Microscope Stage!',
      '<strong>4. Focus &amp; Tally:</strong> Rotate nosepiece to 45×, dial Coarse/Fine focus, open Eyepiece &amp; classify dividing cells.',
    ],
  });

  // ===== Fixed & Draggable 3D Wet-Lab Apparatus =====

  // 1. Onion Petri Dish
  const onionGroup = new THREE.Group();
  onionGroup.position.copy(POS_ONION);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.14, 24), createGlassMaterial(0xe2e8f0, 0.36));
  dish.position.y = 0.07;
  onionGroup.add(dish);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), new THREE.MeshStandardMaterial({ color: 0x9d174d, roughness: 0.65 }));
  bulb.position.y = 0.42;
  bulb.castShadow = true;
  onionGroup.add(bulb);
  for (let i = 0; i < 6; i++) {
    const rt = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.008, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.5 }));
    rt.position.set(Math.cos(i) * 0.16, 0.15, Math.sin(i) * 0.16);
    rt.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.22;
    onionGroup.add(rt);
  }
  const onionLbl = createLabelSprite('Onion Roots');
  onionLbl.position.set(0, 1.0, 0);
  onionGroup.add(onionLbl);
  lab.scene.add(onionGroup);

  // 2. Draggable Forceps
  const forcepsGroup = new THREE.Group();
  forcepsGroup.position.copy(POS_FORCEPS_REST);
  const fArm1 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.02, 0.03), new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.2 }));
  fArm1.position.z = 0.025;
  const fArm2 = fArm1.clone();
  fArm2.position.z = -0.025;
  forcepsGroup.add(fArm1, fArm2);
  const heldTipMesh = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.5 }));
  heldTipMesh.position.set(0.38, 0, 0);
  heldTipMesh.visible = false;
  forcepsGroup.add(heldTipMesh);
  lab.scene.add(forcepsGroup);

  // 3. Spirit Lamp (starts OFF!)
  const lampGroup = new THREE.Group();
  lampGroup.position.copy(POS_LAMP);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.26, 20), createGlassMaterial(0xf1f5f9, 0.5));
  lampBase.position.y = 0.13;
  lampGroup.add(lampBase);
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 }));
  wick.position.y = 0.3;
  lampGroup.add(wick);
  const flameRig = createFlameRig();
  flameRig.group.position.y = 0.36;
  lampGroup.add(flameRig.group);
  const lampLbl = createLabelSprite('Spirit Lamp', 'rgba(180, 83, 9, 0.9)');
  lampLbl.position.set(0, 0.95, 0);
  lampGroup.add(lampLbl);
  lab.scene.add(lampGroup);

  // Draggable Match / Lighter
  const matchGroup = new THREE.Group();
  matchGroup.position.copy(POS_MATCH_REST);
  const mStick = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.04), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 }));
  const mHead = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 10), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 }));
  mHead.position.x = 0.22;
  matchGroup.add(mStick, mHead);
  lab.scene.add(matchGroup);

  // 4. Draggable 1 M HCl Boiling Tube
  const hclTubeGroup = new THREE.Group();
  hclTubeGroup.position.copy(POS_TUBE_REST);
  const hclGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.88, 20), createGlassMaterial(0xfef3c7, 0.38));
  hclTubeGroup.add(hclGlass);
  const hclLiq = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.38, 16), new THREE.MeshPhysicalMaterial({ color: 0xfde68a, transparent: true, opacity: 0.52 }));
  hclLiq.position.y = -0.22;
  hclTubeGroup.add(hclLiq);
  const tubeTipMesh = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfef9c3 }));
  tubeTipMesh.position.y = -0.36;
  tubeTipMesh.visible = false;
  hclTubeGroup.add(tubeTipMesh);
  const hclLbl = createLabelSprite('1 M HCl Tube', 'rgba(180, 83, 9, 0.9)');
  hclLbl.position.set(0, 0.65, 0);
  hclTubeGroup.add(hclLbl);
  lab.scene.add(hclTubeGroup);

  // 5. Distilled Water Rinse Beaker
  const waterBeaker = new THREE.Group();
  waterBeaker.position.copy(POS_WATER_BEAKER);
  const wbGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.46, 20), createGlassMaterial(0xe0f2fe, 0.36));
  wbGlass.position.y = 0.23;
  waterBeaker.add(wbGlass);
  const wbLiq = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.3, 18), new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 }));
  wbLiq.position.y = 0.17;
  waterBeaker.add(wbLiq);
  const wbLbl = createLabelSprite('Water (Rinse)', 'rgba(2, 132, 199, 0.9)');
  wbLbl.position.set(0, 0.72, 0);
  waterBeaker.add(wbLbl);
  lab.scene.add(waterBeaker);

  // 6. Slide Prep Mat
  const matPad = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.04, 1.05), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 }));
  matPad.position.set(POS_SLIDE_PREP.x, 0.02, POS_SLIDE_PREP.z);
  lab.scene.add(matPad);

  // Draggable Glass Slide (moves from Prep Mat → Microscope Stage!)
  const glassSlide = new THREE.Group();
  glassSlide.position.copy(POS_SLIDE_PREP);
  const slideBase = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.026, 0.32), createGlassMaterial(0xe0f2fe, 0.56));
  glassSlide.add(slideBase);
  const slideTipMesh = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfef9c3 }));
  slideTipMesh.position.y = 0.024;
  slideTipMesh.visible = false;
  glassSlide.add(slideTipMesh);
  const stainPoolMat = new THREE.MeshBasicMaterial({ color: 0xbe123c, transparent: true, opacity: 0 });
  const stainPool = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.015, 18), stainPoolMat);
  stainPool.position.y = 0.02;
  glassSlide.add(stainPool);
  lab.scene.add(glassSlide);

  // Draggable Coverslip
  const coverSlipMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.014, 0.26), createGlassMaterial(0x7dd3fc, 0.65));
  coverSlipMesh.position.copy(POS_COVERSLIP_REST);
  lab.scene.add(coverSlipMesh);

  // Draggable Blotting Paper
  const blotPaper = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.02, 0.34), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.95 }));
  blotPaper.position.copy(POS_BLOT_REST);
  lab.scene.add(blotPaper);

  // Draggable Acetocarmine Dropper Bottle
  const stainBottle = new THREE.Group();
  stainBottle.position.copy(POS_STAIN_BOTTLE);
  const sbBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.42, 18), new THREE.MeshStandardMaterial({ color: 0x881337, roughness: 0.3 }));
  sbBody.position.y = 0.21;
  stainBottle.add(sbBody);
  const sbDropper = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.22, 14), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 }));
  sbDropper.position.y = 0.52;
  stainBottle.add(sbDropper);
  const sbLbl = createLabelSprite('Acetocarmine', 'rgba(136, 19, 55, 0.9)');
  sbLbl.position.set(0, 0.88, 0);
  stainBottle.add(sbLbl);
  lab.scene.add(stainBottle);

  // 7. Compound Microscope
  const scopeGroup = new THREE.Group();
  scopeGroup.position.copy(POS_SCOPE);
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.55 });
  const metalSilver = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.22, metalness: 0.85 });

  const sBase = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.18, 1.55), metalDark);
  sBase.position.y = 0.09;
  sBase.castShadow = true;
  scopeGroup.add(sBase);

  const lampGlow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.06, 20),
    new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfde047, emissiveIntensity: 0.85 })
  );
  lampGlow.position.set(0, 0.2, 0.15);
  scopeGroup.add(lampGlow);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.95, 0.26), metalDark);
  arm.position.set(0, 1.05, -0.52);
  arm.rotation.x = 0.16;
  arm.castShadow = true;
  scopeGroup.add(arm);

  const stageMesh = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 0.92), metalDark);
  stageMesh.position.set(0, 0.82, 0.06);
  stageMesh.castShadow = true;
  scopeGroup.add(stageMesh);

  const turret = new THREE.Group();
  turret.position.set(0, 1.58, 0.14);
  turret.add(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.12, 24), metalSilver));
  const lensColors = [0xeab308, 0x2563eb, 0xf8fafc];
  const lensLengths = [0.28, 0.42, 0.52];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, lensLengths[i]!, 16), new THREE.MeshStandardMaterial({ color: lensColors[i]!, metalness: 0.5, roughness: 0.3 }));
    barrel.position.set(Math.sin(a) * 0.14, -lensLengths[i]! / 2 - 0.04, Math.cos(a) * 0.14);
    turret.add(barrel);
  }
  scopeGroup.add(turret);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.92), metalDark);
  head.position.set(0, 1.88, -0.1);
  scopeGroup.add(head);

  const eyepiece = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.65, 20), metalSilver);
  eyepiece.position.set(0, 2.26, 0.18);
  eyepiece.rotation.x = 0.48;
  scopeGroup.add(eyepiece);

  const coarseKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.62, 18), metalSilver);
  coarseKnob.rotation.z = Math.PI / 2;
  coarseKnob.position.set(0, 0.92, -0.5);
  scopeGroup.add(coarseKnob);
  const fineKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.72, 18), new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.35 }));
  fineKnob.rotation.z = Math.PI / 2;
  fineKnob.position.set(0, 0.92, -0.5);
  scopeGroup.add(fineKnob);

  const scopeLbl = createLabelSprite('Compound Microscope', 'rgba(21, 128, 61, 0.9)');
  scopeLbl.position.set(0, 2.75, 0);
  scopeGroup.add(scopeLbl);
  lab.scene.add(scopeGroup);

  lab.registerInteractive(eyepiece, 'eyepiece', 'Click: Look through Eyepiece');
  lab.registerInteractive(turret, 'turret', 'Click: Rotate Objective (10×/45×/100×)');
  lab.registerInteractive(stageMesh, 'scope-stage', 'Click: Look through Eyepiece');

  // Falling crimson stain drops
  const drops: Array<{ mesh: THREE.Mesh; vy: number }> = [];
  const dropGeo = new THREE.SphereGeometry(0.03, 8, 8);
  const dropMat = new THREE.MeshBasicMaterial({ color: 0xbe123c });

  // ===== Glowing Snap Zones =====
  const zoneOnion = lab.addSnapZone({ id: 'onion-roots', pos: new THREE.Vector3(POS_ONION.x, 0.52, POS_ONION.z), radius: 0.72, accepts: ['forceps'], color: 0x38bdf8, label: 'Snip 1–2 mm Root Tip' });
  const zoneTubeMouth = lab.addSnapZone({ id: 'tube-mouth', pos: new THREE.Vector3(POS_TUBE_REST.x, 0.92, POS_TUBE_REST.z), radius: 0.7, accepts: ['forceps'], color: 0xf59e0b, label: 'Drop Tip into 1 M HCl Tube' });
  const zoneLamp = lab.addSnapZone({ id: 'lamp-wick', pos: new THREE.Vector3(POS_LAMP.x, 0.44, POS_LAMP.z), radius: 0.65, accepts: ['match', 'hcl-tube'], color: 0xf97316, label: 'Spirit Lamp Flame' });
  const zoneWater = lab.addSnapZone({ id: 'water-beaker', pos: new THREE.Vector3(POS_WATER_BEAKER.x, 0.48, POS_WATER_BEAKER.z), radius: 0.72, accepts: ['hcl-tube'], color: 0x38bdf8, label: 'Rinse in Distilled Water' });
  const zoneSlide = lab.addSnapZone({ id: 'slide-pad', pos: new THREE.Vector3(POS_SLIDE_PREP.x, 0.14, POS_SLIDE_PREP.z), radius: 0.75, accepts: ['hcl-tube', 'stain-bottle', 'coverslip', 'blot'], color: 0xe11d48, label: 'Glass Slide' });
  const zoneScopeStage = lab.addSnapZone({ id: 'scope-stage-zone', pos: new THREE.Vector3(POS_SCOPE.x, 0.88, POS_SCOPE.z + 0.08), radius: 0.88, accepts: ['glass-slide'], color: 0x22c55e, label: 'Place Slide on Microscope Stage' });

  // ===== Draggables =====
  lab.registerDraggable(forcepsGroup, {
    id: 'forceps',
    label: 'Drag Forceps: Onion Roots → 1 M HCl Tube',
    carryY: 0.92,
    onDragMove: (_pos, zone) => {
      if (zone?.id === zoneOnion.id && !forcepsHasTip && !tipInTube) {
        forcepsHasTip = true;
        guide.showToast('Snipped terminal 1–2 mm apical root tip!', 'success');
      }
      if (zone?.id === zoneTubeMouth.id && forcepsHasTip) {
        forcepsHasTip = false;
        tipInTube = true;
        guide.showToast('Root tip dropped into 1 M HCl tube! Now light the Spirit Lamp.', 'success');
      }
    },
    onDrop: () => {
      forcepsGroup.position.copy(POS_FORCEPS_REST);
    },
  });

  lab.registerDraggable(matchGroup, {
    id: 'match',
    label: 'Drag Match to Spirit Lamp wick to ignite!',
    carryY: 0.56,
    onDragMove: (_pos, zone) => {
      if (zone?.id === zoneLamp.id && !lampLit) {
        lampLit = true;
        guide.showToast('Spirit lamp lit! Now hold the 1 M HCl tube above the flame.', 'success');
      }
    },
    onDrop: () => {
      matchGroup.position.copy(POS_MATCH_REST);
    },
  });

  let stainHeld = false;
  let pouringStain = false;
  let squashHold = false;

  lab.registerDraggable(hclTubeGroup, {
    id: 'hcl-tube',
    label: 'Drag HCl Tube: Over Flame → Water Beaker → Slide',
    carryY: 1.0,
    onDragMove: (_pos, zone) => {
      tubeOverFlame = zone?.id === zoneLamp.id;
      if (zone?.id === zoneWater.id && tipInTube && !rinsed) {
        if (hydrolysisProgress < 0.8) {
          ctx.onFaultTrigger('skipped-hydrolysis', 'HCl hydrolysis incomplete! Cells will clump together.');
          guide.showToast('Hydrolysis was short — cells may overlap!', 'warning');
        }
        rinsed = true;
        guide.showToast('Rinsed root tip gently in water! Now drag over Glass Slide.', 'success');
      }
      if (zone?.id === zoneSlide.id && rinsed && !tipOnSlide) {
        tipOnSlide = true;
        tipInTube = false;
        hclTubeGroup.rotation.z = -1.0;
        guide.showToast('Root tip placed on glass slide! Now stain with Acetocarmine.', 'success');
      } else {
        hclTubeGroup.rotation.z = tubeOverFlame ? 0.32 : 0;
      }
    },
    onDrop: () => {
      tubeOverFlame = false;
      hclTubeGroup.rotation.z = 0;
      hclTubeGroup.position.copy(POS_TUBE_REST);
    },
  });

  lab.registerDraggable(stainBottle, {
    id: 'stain-bottle',
    label: 'Drag Acetocarmine Bottle above Slide to drip stain',
    carryY: 1.05,
    onDragStart: () => { stainHeld = true; },
    onDragMove: (_pos, zone) => {
      const over = zone?.id === zoneSlide.id;
      pouringStain = over && tipOnSlide && stainDrops < 3;
      stainBottle.rotation.z = over ? 2.5 : 0;
    },
    onDrop: () => {
      stainHeld = false;
      pouringStain = false;
      stainBottle.rotation.z = 0;
      stainBottle.position.copy(POS_STAIN_BOTTLE);
    },
  });

  lab.registerDraggable(coverSlipMesh, {
    id: 'coverslip',
    label: 'Drag Coverslip onto Glass Slide (45° = zero bubbles!)',
    carryY: 0.42,
    canDrag: () => tipOnSlide && !coverslipPlaced,
    onDrop: (_pos, zone) => {
      if (zone?.id === zoneSlide.id) {
        coverslipPlaced = true;
        coverSlipMesh.position.set(POS_SLIDE_PREP.x, 0.1, POS_SLIDE_PREP.z);
        if (coverslipAngleDeg < 25) {
          ctx.onFaultTrigger('trapped-air-bubble', 'Coverslip dropped too flat! Circular air bubbles trapped.');
          guide.showToast('⚠ Flat angle trapped air bubbles!', 'danger');
        } else {
          ctx.onClearFault();
          guide.showToast('Lowered coverslip cleanly at 45°! Now drag Blotting Paper to squash.', 'success');
        }
      } else {
        coverSlipMesh.position.copy(POS_COVERSLIP_REST);
      }
    },
  });

  lab.registerDraggable(blotPaper, {
    id: 'blot',
    label: 'Drag Blotting Paper onto Slide to squash cells',
    carryY: 0.25,
    onDrop: (_pos, zone) => {
      if (zone?.id === zoneSlide.id && coverslipPlaced) {
        blottingOnSlide = true;
        blotPaper.position.set(POS_SLIDE_PREP.x, 0.125, POS_SLIDE_PREP.z);
        guide.showToast('Blotting paper placed! Hold "Press Paper" gently to 60–80%.', 'info');
      } else {
        blottingOnSlide = false;
        blotPaper.position.copy(POS_BLOT_REST);
      }
    },
  });

  lab.registerDraggable(glassSlide, {
    id: 'glass-slide',
    label: 'Drag Prepared Slide onto Microscope Stage',
    carryY: 1.05,
    canDrag: () => coverslipPlaced && squashPressure >= 40,
    onDrop: (_pos, zone) => {
      if (zone?.id === zoneScopeStage.id) {
        slideMounted = true;
        blottingOnSlide = false;
        blotPaper.visible = false;
        coverSlipMesh.position.set(POS_SCOPE.x, 0.89, POS_SCOPE.z + 0.08);
        glassSlide.position.set(POS_SCOPE.x, 0.875, POS_SCOPE.z + 0.08);
        if (stainDrops < 2) ctx.onFaultTrigger('under-stained', 'Under-stained slide! Chromosomes look faint.');
        ctx.onStepComplete('prep-slide');
        lab.focusCamera(CAM_SCOPE);
        guide.showToast('Slide mounted under clips! Switch to 45×, focus & open Eyepiece.', 'success');
      } else {
        glassSlide.position.copy(POS_SLIDE_PREP);
      }
    },
  });

  // ===== Optical Eyepiece 2D =====
  const getBlurPx = () => clamp(Math.abs(coarseFocus - 50) * 0.14 + Math.abs(fineFocus - 52) * 0.06, 0, 7);
  const getTargetScale = () => (magnification === 10 ? 0.56 : magnification === 45 ? 1.05 : 1.65);
  const getTallySummary = () => {
    const dividing = tally.prophase + tally.metaphase + tally.anaphase + tally.telophase;
    const total = tally.interphase + dividing;
    return { total, dividing, mi: total > 0 ? (dividing / total) * 100 : NaN };
  };

  const drawChromosomes = (c: CanvasRenderingContext2D, cell: CellData, stainAlpha: number, elapsed: number) => {
    const crng = createSeededRng(cell.seedOffset);
    const chrom = `rgba(136, 19, 55, ${stainAlpha.toFixed(2)})`;
    const nuc = `rgba(190, 24, 93, ${(stainAlpha * 0.24).toFixed(2)})`;
    const memb = `rgba(159, 18, 57, ${(stainAlpha * 0.55).toFixed(2)})`;
    const sp = `rgba(136, 19, 55, ${(stainAlpha * 0.22).toFixed(2)})`;
    if (cell.phase === 'interphase') {
      c.fillStyle = nuc; c.strokeStyle = memb; c.lineWidth = 1.4;
      c.beginPath(); c.arc(0, 0, 17, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = chrom;
      for (let i = 0; i < 12; i++) {
        const a = crng() * Math.PI * 2; const rad = crng() * 13;
        c.beginPath(); c.arc(Math.cos(a) * rad, Math.sin(a) * rad, 1.3, 0, Math.PI * 2); c.fill();
      }
      c.beginPath(); c.arc(-4 + crng() * 3, -2 + crng() * 3, 3.6, 0, Math.PI * 2); c.fill();
    } else if (cell.phase === 'prophase') {
      c.strokeStyle = memb; c.setLineDash([3, 3]); c.lineWidth = 1.1;
      c.beginPath(); c.arc(0, 0, 18, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      c.strokeStyle = chrom; c.lineWidth = 2.1; c.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const ax = (crng() - 0.5) * 20; const ay = (crng() - 0.5) * 20;
        c.beginPath(); c.moveTo(ax, ay);
        c.quadraticCurveTo(ax + (crng() - 0.5) * 14, ay + (crng() - 0.5) * 14, ax + (crng() - 0.5) * 18, ay + (crng() - 0.5) * 16);
        c.stroke();
      }
    } else if (cell.phase === 'metaphase') {
      const sh = Math.sin(elapsed * 2.5 + cell.id) * 0.4;
      c.strokeStyle = sp; c.lineWidth = 1;
      for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(-28, 0); c.quadraticCurveTo(0, i * 6, 28, 0); c.stroke(); }
      c.strokeStyle = chrom; c.lineWidth = 2.8; c.lineCap = 'round';
      for (let i = -2; i <= 2; i++) {
        const cy = i * 7.5 + sh;
        c.beginPath(); c.moveTo(-6, cy - 3); c.lineTo(6, cy + 3); c.moveTo(-6, cy + 3); c.lineTo(6, cy - 3); c.stroke();
      }
    } else if (cell.phase === 'anaphase') {
      const pull = Math.sin(elapsed * 2 + cell.id) * 0.6;
      c.strokeStyle = chrom; c.lineWidth = 2.6; c.lineCap = 'round';
      for (let i = -2; i <= 2; i++) {
        const cy = i * 7;
        c.beginPath(); c.moveTo(-12 - pull, cy - 3); c.lineTo(-21 - pull, cy); c.lineTo(-12 - pull, cy + 3); c.stroke();
        c.beginPath(); c.moveTo(12 + pull, cy - 3); c.lineTo(21 + pull, cy); c.lineTo(12 + pull, cy + 3); c.stroke();
      }
    } else {
      c.fillStyle = nuc; c.strokeStyle = memb; c.lineWidth = 1.3;
      c.beginPath(); c.arc(-20, 0, 12, 0, Math.PI * 2); c.fill(); c.stroke();
      c.beginPath(); c.arc(20, 0, 12, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = chrom;
      for (const cx of [-20, 20]) {
        for (let i = 0; i < 6; i++) {
          c.beginPath(); c.arc(cx + (crng() - 0.5) * 14, (crng() - 0.5) * 14, 1.8, 0, Math.PI * 2); c.fill();
        }
      }
      c.strokeStyle = `rgba(120, 53, 15, ${(stainAlpha * 0.65).toFixed(2)})`;
      c.setLineDash([4, 3]); c.lineWidth = 1.8;
      c.beginPath(); c.moveTo(0, -cell.h * 0.42); c.lineTo(0, cell.h * 0.42); c.stroke(); c.setLineDash([]);
    }
  };

  const drawEyepiece = (elapsed: number) => {
    const w = eyeCanvas.width;
    const h = eyeCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const rad = Math.min(w, h) * 0.46;
    const blur = getBlurPx();
    const stainAlpha = stainDrops >= 2 ? 0.92 : stainDrops === 1 ? 0.48 : 0.2;
    const clumped = hydrolysisProgress < 0.8 || squashPressure < 40;
    const hasBubbles = coverslipPlaced && coverslipAngleDeg < 25;

    eyeCtx.fillStyle = '#020617';
    eyeCtx.fillRect(0, 0, w, h);
    eyeCtx.save();
    eyeCtx.beginPath(); eyeCtx.arc(cx, cy, rad, 0, Math.PI * 2); eyeCtx.clip();

    const lum = Math.round(clamp(160 + iris * 85, 115, 252));
    eyeCtx.fillStyle = `rgb(${lum}, ${Math.round(lum * 0.93)}, ${Math.round(lum * 0.94)})`;
    eyeCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

    eyeCtx.filter = blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : 'none';
    eyeCtx.translate(cx + panX * displayScale, cy + panY * displayScale);
    eyeCtx.scale(displayScale, displayScale);

    const nextHint = magnification >= 45 && blur < 1.2
      ? cells.find((cl) => !cl.classified && cl.phase !== 'interphase') ?? cells.find((cl) => !cl.classified)
      : undefined;

    for (const cell of cells) {
      eyeCtx.save();
      const shift = clumped ? (cell.id % 3 - 1) * 16 : 0;
      eyeCtx.translate(cell.x + shift, cell.y - shift * 0.6);
      eyeCtx.rotate(cell.rot);
      eyeCtx.fillStyle = stainDrops >= 1 ? 'rgba(253, 242, 248, 0.72)' : 'rgba(241, 245, 249, 0.55)';
      eyeCtx.strokeStyle = clumped ? 'rgba(136, 19, 55, 0.68)' : 'rgba(159, 18, 57, 0.36)';
      eyeCtx.lineWidth = clumped ? 2.8 : 1.6;
      eyeCtx.beginPath(); eyeCtx.roundRect(-cell.w / 2, -cell.h / 2, cell.w, cell.h, 8);
      eyeCtx.fill(); eyeCtx.stroke();

      if (selectedCellId === cell.id) { eyeCtx.strokeStyle = '#0d9488'; eyeCtx.lineWidth = 3.2; eyeCtx.stroke(); }
      else if (cell.classified) { eyeCtx.strokeStyle = '#15803d'; eyeCtx.lineWidth = 2.2; eyeCtx.stroke(); }
      else if (nextHint?.id === cell.id) {
        eyeCtx.strokeStyle = `rgba(21,128,61,${(0.4 + 0.5 * Math.sin(elapsed * 5)).toFixed(2)})`;
        eyeCtx.setLineDash([5, 3]); eyeCtx.lineWidth = 2.5; eyeCtx.stroke(); eyeCtx.setLineDash([]);
      }

      drawChromosomes(eyeCtx, cell, stainAlpha, elapsed);
      if (cell.classified && !quizBlindMode) {
        const b = PHASE_LIST.find((p) => p.id === cell.classified)?.short ?? '';
        eyeCtx.fillStyle = '#0d9488';
        eyeCtx.beginPath(); eyeCtx.arc(cell.w / 2 - 11, -cell.h / 2 + 11, 8.5, 0, Math.PI * 2); eyeCtx.fill();
        eyeCtx.fillStyle = '#fff'; eyeCtx.font = '700 9px ui-monospace, monospace'; eyeCtx.textAlign = 'center';
        eyeCtx.fillText(b, cell.w / 2 - 11, -cell.h / 2 + 14);
      }
      eyeCtx.restore();
    }

    if (hasBubbles) {
      for (const b of bubbles) {
        eyeCtx.strokeStyle = 'rgba(15,23,42,0.88)'; eyeCtx.lineWidth = 5;
        eyeCtx.fillStyle = 'rgba(255,255,255,0.5)';
        eyeCtx.beginPath(); eyeCtx.arc(b.x, b.y, b.r, 0, Math.PI * 2); eyeCtx.fill(); eyeCtx.stroke();
      }
    }
    eyeCtx.restore();
    eyeCtx.strokeStyle = '#334155'; eyeCtx.lineWidth = 5;
    eyeCtx.beginPath(); eyeCtx.arc(cx, cy, rad, 0, Math.PI * 2); eyeCtx.stroke();
    eyeHud.textContent = `${magnification}× · ${blur < 0.8 ? 'Sharp Focus' : `Soft (${blur.toFixed(1)}px)`} · I:${tally.interphase} P:${tally.prophase} M:${tally.metaphase} A:${tally.anaphase} T:${tally.telophase}`;
  };

  const updateQuest = () => {
    if (!tipInTube && !tipOnSlide && !slideMounted) {
      setActiveStep('cut');
      lab.setBeaconTarget(forcepsHasTip ? hclTubeGroup : forcepsGroup, 0x38bdf8);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 7,
        title: forcepsHasTip ? 'Drop Tip in 1 M HCl' : 'Cut Root Tip with Forceps',
        action: forcepsHasTip
          ? 'Carry the Forceps over the 1 M HCl Tube to drop the root tip in.'
          : 'Drag the silver Forceps over the Onion Roots to snip a 1–2 mm tip.',
        progressPct: forcepsHasTip ? 10 : 4,
      });
      return;
    }
    if (!lampLit && hydrolysisProgress < 0.95) {
      setActiveStep('lamp');
      lab.setBeaconTarget(matchGroup, 0xf97316);
      guide.updateQuest({ stepNumber: 2, totalSteps: 7, title: 'Light the Spirit Lamp', action: 'Drag the Match to the Spirit Lamp wick (or click "Strike Match")!', tone: 'warning', progressPct: 16 });
      return;
    }
    if (hydrolysisProgress < 0.95) {
      setActiveStep('hcl');
      lab.setBeaconTarget(hclTubeGroup, 0xf97316);
      guide.updateQuest({ stepNumber: 2, totalSteps: 7, title: `Warm HCl Tube (${Math.round(hydrolysisProgress * 100)}%)`, action: 'Pick up the 1 M HCl Tube and HOLD it above the lit Spirit Lamp flame!', tone: 'warning', progressPct: 20 + hydrolysisProgress * 16 });
      return;
    }
    if (!rinsed || !tipOnSlide) {
      setActiveStep('rinse');
      lab.setBeaconTarget(hclTubeGroup, 0x38bdf8);
      guide.updateQuest({
        stepNumber: 3,
        totalSteps: 7,
        title: rinsed ? 'Place Tip on Glass Slide' : 'Rinse in Water Beaker',
        action: rinsed
          ? 'Now carry the HCl Tube over the Glass Slide to place the softened tip.'
          : 'Carry the HCl Tube over the blue Water Beaker to wash off excess HCl.',
        progressPct: rinsed ? 42 : 36,
      });
      return;
    }
    if (stainDrops < 2) {
      setActiveStep('stain');
      lab.setBeaconTarget(stainBottle, 0xe11d48);
      guide.updateQuest({ stepNumber: 4, totalSteps: 7, title: `Stain Slide (${stainDrops}/2 drops)`, action: 'Drag the crimson Acetocarmine Bottle above the Glass Slide to drip stain.', progressPct: 46 + stainDrops * 6 });
      return;
    }
    if (!coverslipPlaced) {
      setActiveStep('slip');
      lab.setBeaconTarget(coverSlipMesh, 0x38bdf8);
      guide.updateQuest({ stepNumber: 5, totalSteps: 7, title: 'Lower Coverslip at 45°', action: 'Keep angle near 45°, then drag the blue Coverslip onto the Glass Slide!', progressPct: 60 });
      return;
    }
    if (squashPressure < 55) {
      setActiveStep('squash');
      lab.setBeaconTarget(blottingOnSlide ? blotPaper : blotPaper, 0x22c55e);
      guide.updateQuest({
        stepNumber: 5,
        totalSteps: 7,
        title: 'Squash with Blotting Paper',
        action: blottingOnSlide
          ? `Hold "Press Paper" gently until 60–80% (${Math.round(squashPressure)}%).`
          : 'Drag the white Blotting Paper over the Coverslip!',
        progressPct: 64 + squashPressure * 0.1,
      });
      return;
    }
    if (!slideMounted) {
      setActiveStep('mount');
      lab.setBeaconTarget(glassSlide, 0x22c55e);
      guide.updateQuest({ stepNumber: 6, totalSteps: 7, title: 'Place Slide on Microscope', action: 'Pick up the prepared Glass Slide and drop it onto the Microscope Stage!', tone: 'success', progressPct: 74 });
      return;
    }
    setActiveStep('scope');
    if (magnification === 10) {
      lab.setBeaconTarget(turret, 0xf59e0b);
      guide.updateQuest({ stepNumber: 6, totalSteps: 7, title: 'Switch to 45× Objective', action: 'Click the Objective Nosepiece turret (or select 45×) and open Eyepiece!', tone: 'warning', progressPct: 80 });
      return;
    }
    if (getBlurPx() >= 1.0) {
      lab.setBeaconTarget(eyepiece, 0xf59e0b);
      guide.updateQuest({ stepNumber: 6, totalSteps: 7, title: 'Focus Slide Manually', action: 'Tune Coarse (~50) & Fine (~52) sliders until chromosomes snap sharp!', tone: 'warning', progressPct: 84 });
      return;
    }
    const { total, mi } = getTallySummary();
    if (total < 6) {
      lab.setBeaconTarget(eyepiece, 0x14b8a6);
      guide.updateQuest({ stepNumber: 7, totalSteps: 7, title: `Classify Cells (${total}/6)`, action: 'Click "Open Eyepiece" and tap cells to label I / P / M / A / T phases.', progressPct: 86 + (total / 6) * 12 });
      return;
    }
    lab.setBeaconTarget(null);
    guide.updateQuest({ stepNumber: 7, totalSteps: 7, title: 'Mitosis Tally Ready!', action: `${total} cells tallied · MI = ${formatFixed(mi, 1)}%. Click "Save Tally"!`, tone: 'success', progressPct: 100 });
  };

  // ===== Animation Tick =====
  lab.onTick((dt, elapsed) => {
    heldTipMesh.visible = forcepsHasTip;
    tubeTipMesh.visible = tipInTube;
    slideTipMesh.visible = tipOnSlide;

    flameRig.update(lampLit ? (tubeOverFlame ? 'blue' : 'yellow') : 'off', elapsed);

    if (tubeOverFlame && lampLit && tipInTube) {
      hydrolysisProgress = clamp(hydrolysisProgress + dt * 0.42, 0, 1);
    }

    if (pouringStain && stainHeld) {
      dropCooldown -= dt;
      if (dropCooldown <= 0 && stainDrops < 3) {
        dropCooldown = 0.55;
        stainDrops += 1;
        const dm = new THREE.Mesh(dropGeo, dropMat);
        dm.position.copy(stainBottle.position).add(new THREE.Vector3(0, -0.1, 0));
        lab.scene.add(dm);
        drops.push({ mesh: dm, vy: -0.6 });
        guide.showToast(`Dripped acetocarmine stain (${stainDrops}/2+ drops)!`, 'success');
      }
    }

    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i]!;
      d.vy -= 8.5 * dt;
      d.mesh.position.y += d.vy * dt;
      if (d.mesh.position.y <= 0.08) {
        lab.scene.remove(d.mesh);
        drops.splice(i, 1);
      }
    }

    if (squashHold && blottingOnSlide) {
      squashPressure = clamp(squashPressure + dt * 38, 0, 100);
      blotPaper.position.y = 0.105;
      if (squashPressure > 92) {
        squashHold = false;
        guide.showToast('⚠ Pressed too hard! Keep around 60–80%.', 'danger');
      }
    } else if (blottingOnSlide) {
      blotPaper.position.y = 0.125;
    }

    stainPoolMat.opacity = clamp(stainDrops * 0.34, 0, 0.85);

    const targetRot = magnification === 10 ? 0 : magnification === 45 ? -(Math.PI * 2) / 3 : -(Math.PI * 4) / 3;
    turret.rotation.y = THREE.MathUtils.lerp(turret.rotation.y, targetRot, dt * 8);
    coarseKnob.rotation.x = (coarseFocus / 100) * Math.PI * 3;
    fineKnob.rotation.x = (fineFocus / 100) * Math.PI * 6;
    stageMesh.position.y = 0.82 + (coarseFocus - 50) * 0.002;
    if (slideMounted) {
      glassSlide.position.y = stageMesh.position.y + 0.055;
      coverSlipMesh.position.y = stageMesh.position.y + 0.072;
    }
    (lampGlow.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.25 + iris * 0.85;

    displayScale += (getTargetScale() - displayScale) * clamp(dt * 8, 0, 1);
    if (eyepieceOpen) drawEyepiece(elapsed);

    updateQuest();
    const { total, mi } = getTallySummary();
    rLamp.textContent = lampLit ? 'LIT 🔥' : 'OFF';
    rHcl.textContent = `${Math.round(hydrolysisProgress * 100)}%`;
    rHcl2.textContent = `${Math.round(hydrolysisProgress * 100)}%`;
    rStain.textContent = String(stainDrops);
    rSq.textContent = `${Math.round(squashPressure)}%`;
    rSq2.textContent = `${Math.round(squashPressure)}%`;
    rMag.textContent = `${magnification}×`;
    rTot.textContent = String(total);
    rMi.textContent = Number.isFinite(mi) ? `${formatFixed(mi, 1)}%` : '—';
    rAng.textContent = `${coverslipAngleDeg}°`;
    rCoarse.textContent = String(coarseFocus);
    rFine.textContent = String(fineFocus);
    rIris.textContent = `${Math.round(iris * 100)}%`;
  });

  // Eyepiece pan/click classification
  let dragging = false;
  let moved = false;
  let lastX = 0;
  let lastY = 0;
  eyeCanvas.addEventListener('pointerdown', (ev) => {
    dragging = true; moved = false; lastX = ev.clientX; lastY = ev.clientY;
    eyeCanvas.setPointerCapture(ev.pointerId);
  });
  eyeCanvas.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    lastX = ev.clientX; lastY = ev.clientY;
    panX = clamp(panX + dx / displayScale, -260, 260);
    panY = clamp(panY + dy / displayScale, -200, 200);
  });
  eyeCanvas.addEventListener('pointerup', (ev) => {
    if (!dragging) return;
    dragging = false;
    if (moved) return;
    const rect = eyeCanvas.getBoundingClientRect();
    const clickX = ((ev.clientX - rect.left) / rect.width) * eyeCanvas.width;
    const clickY = ((ev.clientY - rect.top) / rect.height) * eyeCanvas.height;
    const wx = (clickX - eyeCanvas.width / 2) / displayScale - panX;
    const wy = (clickY - eyeCanvas.height / 2) / displayScale - panY;
    const hit = cells.find((c) => Math.abs(wx - c.x) <= c.w / 2 && Math.abs(wy - c.y) <= c.h / 2);
    if (!hit) { selectedCellId = null; classifyBar.style.display = 'none'; return; }
    if (magnification === 10) {
      ctx.onFaultTrigger('low-mag-only', 'Switch to 45× objective before classifying mitotic phases!');
      guide.showToast('Switch from 10× to 45× to classify chromosomes!', 'warning');
      return;
    }
    selectedCellId = hit.id;
    classifyBar.style.display = 'flex';
  });

  root.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosen = btn.dataset['pick'] as MitoticPhase;
      const cell = cells.find((c) => c.id === selectedCellId);
      if (!cell) return;
      if (quizBlindMode || chosen === cell.phase) {
        if (cell.classified) tally[cell.classified] -= 1;
        cell.classified = chosen;
        tally[chosen] += 1;
        guide.showToast(quizBlindMode ? `Recorded as ${chosen}` : `Correct! ${chosen} — ${PHASE_CLUES[chosen]}`, 'success');
      } else {
        guide.showToast(`Not ${chosen}. Hint: ${PHASE_CLUES[cell.phase]}`, 'warning');
        return;
      }
      if (getTallySummary().total >= 5) ctx.onStepComplete('tally-stages');
      selectedCellId = null;
      classifyBar.style.display = 'none';
    });
  });

  root.querySelector('[data-act="cancel-pick"]')?.addEventListener('click', () => {
    selectedCellId = null; classifyBar.style.display = 'none';
  });

  const openEyepiece = () => {
    if (!slideMounted) {
      guide.showToast('Finish slide prep and place the Glass Slide onto the Microscope Stage first!', 'warning');
      return;
    }
    eyepieceOpen = true;
    eyeOverlay.style.display = 'flex';
  };
  const closeEyepiece = () => {
    eyepieceOpen = false;
    eyeOverlay.style.display = 'none';
    classifyBar.style.display = 'none';
  };

  lab.onHover((_id, label) => guide.setHoverLabel(label));
  lab.onInteract((id) => {
    if (id === 'match') {
      lampLit = true;
      guide.showToast('Spirit lamp lit!', 'success');
    } else if (id === 'turret') {
      magnification = magnification === 10 ? 45 : magnification === 45 ? 100 : 10;
      magSelect.value = String(magnification);
      if (magnification >= 45 && getBlurPx() < 1) ctx.onStepComplete('focus-45x');
      guide.showToast(`Objective turret rotated to ${magnification}×.`, 'info');
    } else if (id === 'eyepiece' || id === 'scope-stage') {
      openEyepiece();
    }
  });

  root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset['cam'];
      if (k === 'bench') lab.focusCamera(CAM_BENCH);
      else if (k === 'prep') lab.focusCamera(CAM_PREP);
      else if (k === 'scope') lab.focusCamera(CAM_SCOPE);
    });
  });
  root.querySelector('[data-act="toggle-eye"]')?.addEventListener('click', openEyepiece);
  root.querySelector('[data-act="open-eye-bar"]')?.addEventListener('click', openEyepiece);
  root.querySelector('[data-act="close-eye"]')?.addEventListener('click', closeEyepiece);

  root.querySelector('[data-act="light-lamp"]')?.addEventListener('click', () => {
    lampLit = true;
    guide.showToast('Spirit lamp lit! Now hold the HCl Tube above the flame.', 'success');
  });
  root.querySelector('[data-act="extinguish-lamp"]')?.addEventListener('click', () => {
    lampLit = false;
    guide.showToast('Spirit lamp extinguished.', 'info');
  });

  const sqBtn = root.querySelector<HTMLButtonElement>('[data-act="hold-squash"]')!;
  sqBtn.addEventListener('pointerdown', () => {
    if (!blottingOnSlide) guide.showToast('Drag the white Blotting Paper onto the slide first!', 'warning');
    else squashHold = true;
  });
  const endSq = () => { squashHold = false; };
  sqBtn.addEventListener('pointerup', endSq);
  sqBtn.addEventListener('pointerleave', endSq);
  sqBtn.addEventListener('pointercancel', endSq);

  angleInput.addEventListener('input', () => { coverslipAngleDeg = Number(angleInput.value); });
  magSelect.addEventListener('change', () => {
    const v = Number(magSelect.value);
    magnification = v === 10 ? 10 : v === 100 ? 100 : 45;
    if (magnification >= 45 && getBlurPx() < 1) ctx.onStepComplete('focus-45x');
  });
  coarseInput.addEventListener('input', () => {
    coarseFocus = Number(coarseInput.value);
    if (magnification >= 45 && getBlurPx() < 1) ctx.onStepComplete('focus-45x');
  });
  fineInput.addEventListener('input', () => {
    fineFocus = Number(fineInput.value);
    if (magnification >= 45 && getBlurPx() < 1) ctx.onStepComplete('focus-45x');
  });
  irisInput.addEventListener('input', () => { iris = Number(irisInput.value) / 100; });
  blindChk.addEventListener('change', () => { quizBlindMode = blindChk.checked; });

  wrongZoneChk.addEventListener('change', () => {
    wrongZoneCut = wrongZoneChk.checked;
    generateCells();
    tally = { interphase: 0, prophase: 0, metaphase: 0, anaphase: 0, telophase: 0 };
    guide.showToast(
      wrongZoneCut ? 'Wrong zone cut — elongated non-dividing cells!' : 'Switched back to active 1–2 mm meristematic tip.',
      wrongZoneCut ? 'warning' : 'success'
    );
  });

  root.querySelector('[data-act="log-tally"]')?.addEventListener('click', () => {
    const { total, mi } = getTallySummary();
    if (total === 0) {
      guide.showToast('Open Eyepiece and classify cells before saving!', 'warning');
      return;
    }
    const rows = PHASE_LIST.map((p) => ({
      stage: p.label,
      count: tally[p.id],
      percent: Number(formatFixed((tally[p.id] / total) * 100, 1)),
    }));
    ctx.onReplaceRows('stage-tally', rows);
    ctx.onStepComplete('tally-stages');
    ctx.onStepComplete('compute-mi');
    guide.showToast(`Saved ${total} ${practical.biologyExtension.specimen.commonName} cells (MI = ${formatFixed(mi, 1)}%) to Tab 4!`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') {
        currentSeed = newSeed;
        rng = createSeededRng(currentSeed);
      }
      forcepsHasTip = false;
      tipInTube = false;
      lampLit = false;
      tubeOverFlame = false;
      hydrolysisProgress = 0;
      rinsed = false;
      tipOnSlide = false;
      stainDrops = 0;
      coverslipAngleDeg = 45;
      coverslipPlaced = false;
      squashPressure = 0;
      blottingOnSlide = false;
      slideMounted = false;
      blotPaper.visible = true;
      forcepsGroup.position.copy(POS_FORCEPS_REST);
      matchGroup.position.copy(POS_MATCH_REST);
      hclTubeGroup.position.copy(POS_TUBE_REST);
      stainBottle.position.copy(POS_STAIN_BOTTLE);
      glassSlide.position.copy(POS_SLIDE_PREP);
      coverSlipMesh.position.copy(POS_COVERSLIP_REST);
      blotPaper.position.copy(POS_BLOT_REST);
      magnification = 10;
      displayScale = 0.56;
      coarseFocus = 34;
      fineFocus = 68;
      iris = 0.92;
      panX = 0;
      panY = 0;
      selectedCellId = null;
      tally = { interphase: 0, prophase: 0, metaphase: 0, anaphase: 0, telophase: 0 };
      wrongZoneChk.checked = false;
      wrongZoneCut = false;
      angleInput.value = '45';
      magSelect.value = '10';
      coarseInput.value = '34';
      fineInput.value = '68';
      irisInput.value = '92';
      closeEyepiece();
      generateCells();
      ctx.onClearFault();
      lab.focusCamera(CAM_BENCH);
      guide.showToast('New randomized onion root tip sample ready!', 'info');
    },
  };
}
