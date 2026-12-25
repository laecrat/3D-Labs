import * as THREE from 'three';
import type { ChemistryPractical } from '../../types/practical';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { clamp, createSeededRng, randomGaussian } from '../../core/math';
import { formatFixed, snapToLeastCount } from '../../core/validation';
import {
  createFlameRig,
  createGlassMaterial,
  createLabScene3D,
  createLabelSprite,
  createPourStream,
  isWebGLAvailable,
  type CameraPreset,
  type GroundCameraPreset,
  createRadialBar,
} from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

interface TrialRecord {
  label: string;
  initialMl: number;
  finalMl: number;
  volMl: number;
  quality: 'rough' | 'endpoint' | 'overshoot' | 'fault';
}

interface Particle3D {
  mesh: THREE.Mesh;
  vy: number;
  vx: number;
  vz: number;
  kind: 'drop' | 'crystal' | 'steam';
}

type FlaskPlace = 'bench' | 'tripod' | 'tile' | 'held';

const OXALIC_MOLAR_MASS = 126.07;
const KMNO4_MOLAR_MASS = 158.04;
const PIPETTE_VOL_ML = 20.0;
const TARGET_MASS_G = 0.788; // 250 mL of M/40 (0.025 M) hydrated oxalic acid

const POS_WATCH_GLASS = new THREE.Vector3(-3.05, 0.54, 0.08);
const POS_SPATULA_REST = new THREE.Vector3(-3.95, 0.14, 1.05);
const POS_JAR = new THREE.Vector3(-4.15, 0, -0.65);
const POS_VOL_FLASK = new THREE.Vector3(-1.55, 0, 0.05);
const POS_WASH_BOTTLE = new THREE.Vector3(-2.35, 0, 1.25);
const POS_PIPETTE_REST = new THREE.Vector3(-0.65, 0.14, 1.25);
const POS_BURNER = new THREE.Vector3(0.45, 0, -0.2);
const POS_TRIPOD_TOP = new THREE.Vector3(0.45, 0.94, -0.2);
const POS_STRIKER_REST = new THREE.Vector3(-0.15, 0.08, 0.65);
const POS_FLASK_BENCH = new THREE.Vector3(1.15, 0.0, 1.35);
const POS_TILE = new THREE.Vector3(2.2, 0.12, 0.05);
const POS_ACID_BOTTLE = new THREE.Vector3(3.65, 0, 0.15);

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.9, 8.8], target: [-0.2, 1.15, 0.1] };
const CAM_PREP: CameraPreset = { pos: [-2.6, 2.5, 4.9], target: [-2.5, 0.75, 0.1] };
const CAM_BURNER: CameraPreset = { pos: [0.45, 2.1, 4.3], target: [0.45, 0.85, -0.1] };
const CAM_TITRATE: CameraPreset = { pos: [2.4, 2.4, 4.9], target: [2.1, 1.35, 0.1] };

// Ground camera presets (eye-level, bench-focused) - ready for use in UI mode toggle
export const CAM_GROUND_START: GroundCameraPreset = { benchPos: [0, 0, 0], eyeHeight: 1.65, fieldOfView: 52 };
export const CAM_GROUND_TITRATE: GroundCameraPreset = { benchPos: [2.0, 0, 0.8], eyeHeight: 1.65, fieldOfView: 52 };

export function mount(ctx: SimulationMountContext): SimulationHandle {
  const practical = ctx.practical as ChemistryPractical;
  const lc = practical.chemistryExtension.titrationConfig?.buretteLeastCountMl ?? 0.1;
  const targetTemp = practical.chemistryExtension.titrationConfig?.targetTempC ?? [60, 70];

  if (!isWebGLAvailable()) {
    const fallback = document.createElement('div');
    fallback.className = 'callout callout-danger';
    fallback.style.margin = '16px';
    fallback.innerHTML = '<strong>WebGL is required for the 3D Chemistry lab.</strong> Please enable hardware acceleration or use a modern browser.';
    ctx.container.append(fallback);
    return { dispose: () => fallback.remove(), reset: () => {} };
  }

  let currentSeed = ctx.seed;
  let rng = createSeededRng(currentSeed);
  let trueKmno4M = Number((0.010 + rng() * 0.005).toFixed(4)); // M/40 oxalic (0.025 M, 20 mL) -> ~13-20 mL KMnO4 titre

  // ===== Experiment State =====
  // Stage 1: Weighing & Standard Solution
  let spatulaHasCrystals = false;
  let spatulaModeFine = false; // false = 0.25g scoop, true = 0.02g pinch
  let spatulaPourTimer = 0;
  let isGroundView = false;

  let massG = 0;
  let watchGlassHeld = false;
  let transferredMassG = 0;

  let washHeld = false;
  let pouringWater = false;
  let volFillMl = 0;
  let dissolvedRatio = 0;
  let prepSwirlEnergy = 0;
  let volFlaskHeld = false;
  let lastVolDragX = POS_VOL_FLASK.x;
  let stdPrepared = false;

  // Stage 2: Pipetting, Acidifying, Bunsen Burner & Heating
  let pipetteHeld = false;
  let pipetteFillMl = 0;
  let drainingPipette = false;

  let acidHeld = false;
  let pouringAcid = false;
  let acidInFlaskMl = 0;

  let oxalicInFlaskMl = 0;
  let flaskPlace: FlaskPlace = 'bench';
  let flaskHeld = false;
  let lastFlaskDragX = POS_FLASK_BENCH.x;

  // Real Bunsen burner state
  let gasOpen = false;
  let airHoleOpen = false; // false = yellow luminous, true = blue/roaring
  let burnerLit = false;
  let gasLeakWarnSec = 0;
  let sparkFlash = 0;

  let tempC = 26;
  let boilFaultFired = false;

  // Stage 3: Titration
  let initialMl = 0;
  let targetBuretteMl = 0;
  let displayBuretteMl = 0;
  let stopcockThrottle = 0;
  let parallaxOffsetMl = 0;
  let hasAirBubble = false;
  let bubbleEscaped = false;
  let pinkIntensity = 0;
  let mn2Catalyst = 0;
  let mnO2Turbidity = 0;
  let endpointPersistSec = 0;
  let swirlEnergy = 0;
  let swirlPhase = 0;
  let trials: TrialRecord[] = [];
  let acidFaultFired = false;
  let coldFaultFired = false;
  let overshootFaultFired = false;
  let dropCooldown = 0;
  let steamCooldown = 0;
  let crystalDropCooldown = 0;
  let lastLoggedStepSet = new Set<string>();

  // ===== DOM Layout =====
  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn" data-cam="bench">Bench</button>
        <button type="button" class="lab3d-cam-btn" data-cam="prep">Balance</button>
        <button type="button" class="lab3d-cam-btn" data-cam="burner">Burner</button>
        <button type="button" class="lab3d-cam-btn" data-cam="titrate">Burette</button>
        <button type="button" class="lab3d-cam-btn" data-mode="ground">Ground View</button>
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">⛶ Full Screen</button>
      </div>
      <div class="lab3d-loupe-card">
        <div class="lab3d-loupe-title" data-loupe="title">Burette Upper Meniscus</div>
        <canvas data-loupe="canvas" width="160" height="112"></canvas>
        <div style="font-family:var(--font-mono);font-size:0.74rem;text-align:center;margin-top:4px;" data-loupe="read">0.0 mL</div>
      </div>
    </div>

    <div class="sim-controls">
      <div class="sim-readout-strip">
        <span class="sim-pill">Mass: <strong data-r="mass">0.000</strong> g</span>
        <span class="sim-pill">Vol. Flask: <strong data-r="vol">0</strong> mL</span>
        <span class="sim-pill">Oxalic: <strong data-r="ox">0</strong> mL</span>
        <span class="sim-pill">H₂SO₄: <strong data-r="acid">0</strong> mL</span>
        <span class="sim-pill">Burner: <strong data-r="burner">OFF</strong></span>
        <span class="sim-pill">T: <strong data-r="temp">26</strong> °C</span>
        <span class="sim-pill">Burette: <strong data-r="bur">0.0</strong> mL</span>
      </div>

      <div class="sim-focus-bar">
        <div class="sim-step-group" data-step="weigh">
          <span class="sim-focus-label">✋ Drag <strong>Spatula</strong> from Jar → Balance pan</span>
          <button type="button" class="btn btn-sm" data-act="toggle-scoop" data-r="scoop-mode">Mode: Scoop (0.25 g)</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="scoop-back">− Remove 0.02 g</button>
        </div>

        <div class="sim-step-group" data-step="transfer">
          <span class="sim-focus-label">✋ Drag <strong>Watch Glass</strong> off balance → hold over Volumetric Flask mouth</span>
        </div>

        <div class="sim-step-group" data-step="water">
          <span class="sim-focus-label">✋ Drag <strong>Wash Bottle</strong> → hold above Volumetric Flask to pour to 250 mL mark</span>
        </div>

        <div class="sim-step-group" data-step="dissolve">
          <span class="sim-focus-label">✋ Shake/drag <strong>Volumetric Flask</strong> left-right to dissolve crystals (<span data-r="diss">0%</span>)</span>
        </div>

        <div class="sim-step-group" data-step="pipette">
          <span class="sim-focus-label">✋ Drag <strong>Pipette</strong> → Volumetric Flask (fill 20 mL) → Conical Flask (drain)</span>
        </div>

        <div class="sim-step-group" data-step="acid">
          <span class="sim-focus-label">✋ Drag <strong>dil. H₂SO₄ Bottle</strong> → hold over Conical Flask to pour 20 mL</span>
        </div>

        <div class="sim-step-group" data-step="burner">
          <span class="sim-focus-label">🔥 Heat yourself:</span>
          <button type="button" class="btn btn-sm" data-act="gas-valve">Gas: OFF</button>
          <button type="button" class="btn btn-sm" data-act="air-collar">Air: Closed (Yellow)</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="strike">Strike Lighter</button>
          <span style="font-size:0.78rem;color:var(--text-muted);">Then drag <strong>Conical Flask → Tripod</strong>!</span>
        </div>

        <div class="sim-step-group" data-step="heating">
          <span class="sim-focus-label">🌡 Heating on tripod (<strong data-r="temp2">26</strong> °C) — target 60–70 °C, then drag <strong>Conical Flask → White Tile</strong>!</span>
          <button type="button" class="btn btn-sm" data-act="gas-valve-2">Turn Gas OFF</button>
        </div>

        <div class="sim-step-group" data-step="bubble">
          <span class="sim-focus-label">Air Bubble in Burette Tip!</span>
          <button type="button" class="btn btn-sm btn-danger" data-act="flush-tip">Flush Burette Tip</button>
        </div>

        <div class="sim-step-group" data-step="titrate">
          <label class="sim-focus-slider" style="max-width:190px;">
            <span>Stopcock (<strong data-r="flow">0%</strong>)</span>
            <input type="range" min="0" max="100" step="2" value="0" data-ctrl="stopcock" />
          </label>
          <button type="button" class="btn btn-sm btn-primary" data-act="drop">+0.1 mL Drop</button>
          <button type="button" class="btn btn-sm" data-act="gas-valve-3">Gas OFF</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="record">Record Reading</button>
          <button type="button" class="btn btn-sm" data-act="fresh-flask">Fresh Flask</button>
        </div>
      </div>

      <details class="sim-more-drawer">
        <summary>⚙ Extra Tools &amp; Lab Mistakes (<span data-r="trial-strip">Trials: 0</span>)</summary>
        <div class="sim-actions-row" style="margin-top:6px;">
          <label class="sim-focus-slider" style="max-width:220px;">
            <span>Parallax (<span data-r="px">0.0</span> mL)</span>
            <input type="range" min="-0.2" max="0.2" step="0.1" value="0" data-ctrl="parallax" />
          </label>
          <label class="sim-toggle"><input type="checkbox" data-fault="bubble" /> Trap air bubble</label>
          <button type="button" class="btn btn-sm" data-act="flush-tip-extra">Flush Tip</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="refill">Refill Burette (0.0 mL)</button>
        </div>
      </details>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const loupeCanvas = root.querySelector<HTMLCanvasElement>('[data-loupe="canvas"]')!;
  const loupeCtx = loupeCanvas.getContext('2d')!;
  const loupeTitle = root.querySelector<HTMLElement>('[data-loupe="title"]')!;
  const loupeRead = root.querySelector<HTMLElement>('[data-loupe="read"]')!;

  const rMass = root.querySelector<HTMLElement>('[data-r="mass"]')!;
  const rVol = root.querySelector<HTMLElement>('[data-r="vol"]')!;
  const rOx = root.querySelector<HTMLElement>('[data-r="ox"]')!;
  const rAcid = root.querySelector<HTMLElement>('[data-r="acid"]')!;
  const rBurner = root.querySelector<HTMLElement>('[data-r="burner"]')!;
  const rTemp = root.querySelector<HTMLElement>('[data-r="temp"]')!;
  const rTemp2 = root.querySelector<HTMLElement>('[data-r="temp2"]')!;
  const rDiss = root.querySelector<HTMLElement>('[data-r="diss"]')!;
  const rBur = root.querySelector<HTMLElement>('[data-r="bur"]')!;
  const rFlow = root.querySelector<HTMLElement>('[data-r="flow"]')!;
  const rPx = root.querySelector<HTMLElement>('[data-r="px"]')!;
  const rTrials = root.querySelector<HTMLElement>('[data-r="trial-strip"]')!;
  const scoopModeBtn = root.querySelector<HTMLButtonElement>('[data-act="toggle-scoop"]')!;
  const gasBtn = root.querySelector<HTMLButtonElement>('[data-act="gas-valve"]')!;
  const airBtn = root.querySelector<HTMLButtonElement>('[data-act="air-collar"]')!;
  const stopcockInput = root.querySelector<HTMLInputElement>('[data-ctrl="stopcock"]')!;
  const pxInput = root.querySelector<HTMLInputElement>('[data-ctrl="parallax"]')!;
  const bubbleChk = root.querySelector<HTMLInputElement>('[data-fault="bubble"]')!;
  const fsBtn = root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!;
  const disposeFs = attachFullscreenToggle(root, fsBtn);
  const stepGroups = root.querySelectorAll<HTMLElement>('[data-step]');
  const setActiveStep = (key: string) => {
    stepGroups.forEach((g) => g.classList.toggle('active', g.dataset['step'] === key));
  };
  setActiveStep('weigh');

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'KMnO₄ Titration — True Hands-On 3D Lab',
    subtitle: 'Nothing is predone! Pick up, carry, tilt, pour, light the Bunsen burner, and place flasks yourself.',
    bullets: [
      '<strong>Weigh &amp; Make M/40 Solution:</strong> Drag the <em>Spatula</em> from the oxalic jar to the balance pan (~0.788 g), drag the <em>Watch Glass</em> over the volumetric flask to pour, then hold the <em>Wash Bottle</em> above it to fill to 250 mL &amp; shake to dissolve.',
      '<strong>Pipette &amp; Acidify:</strong> Drag the <em>Pipette</em> into the volumetric flask, then over the conical flask to drain 20 mL. Drag the <em>dil. H₂SO₄ bottle</em> over the conical flask to pour 20 mL!',
      '<strong>Light Burner &amp; Heat:</strong> Open the <em>Gas Valve</em>, open the <em>Air Collar</em> for a blue flame, spark the <em>Lighter</em>, then pick up the <em>Conical Flask</em> and place it onto the <em>Tripod</em> until 60–70 °C!',
      '<strong>Titrate:</strong> Move the hot flask onto the <em>White Tile</em> under the burette, open the stopcock, drag the flask sideways to swirl, confirm 30 s pale pink &amp; record!',
    ],
  });

  // ===== Procedural 3D Apparatus (all draggables are direct children of lab.scene) =====

  // 1. Oxalic Acid Reagent Jar
  const jarGroup = new THREE.Group();
  jarGroup.position.copy(POS_JAR);
  const jarBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.72, 22),
    createGlassMaterial(0xf8fafc, 0.45)
  );
  jarBody.position.y = 0.36;
  jarGroup.add(jarBody);
  const jarPowder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.42, 20),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 })
  );
  jarPowder.position.y = 0.22;
  jarGroup.add(jarPowder);
  const jarLid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.12, 18),
    new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.4 })
  );
  jarLid.position.set(0.42, 0.06, 0.32);
  jarGroup.add(jarLid);
  const jarLbl = createLabelSprite('Oxalic Acid');
  jarLbl.position.set(0, 1.0, 0);
  jarGroup.add(jarLbl);
  lab.scene.add(jarGroup);

  // 2. Digital Balance (base)
  const balanceGroup = new THREE.Group();
  balanceGroup.position.set(-3.05, 0, 0.14);
  const balBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.42, 0.46, 1.24),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.15 })
  );
  balBody.position.y = 0.23;
  balBody.castShadow = true;
  balBody.receiveShadow = true;
  balanceGroup.add(balBody);

  const lcdCanvas = document.createElement('canvas');
  lcdCanvas.width = 256;
  lcdCanvas.height = 80;
  const lcdCtx = lcdCanvas.getContext('2d')!;
  const lcdTex = new THREE.CanvasTexture(lcdCanvas);
  lcdTex.colorSpace = THREE.SRGBColorSpace;
  const lcdScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.28), new THREE.MeshBasicMaterial({ map: lcdTex }));
  lcdScreen.position.set(0, 0.26, 0.63);
  balanceGroup.add(lcdScreen);

  const balPan = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.44, 0.05, 32),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.78, roughness: 0.22 })
  );
  balPan.position.set(0, 0.49, -0.06);
  balanceGroup.add(balPan);
  const balLbl = createLabelSprite('Balance (0.001 g)');
  balLbl.position.set(0, 1.02, -0.1);
  balanceGroup.add(balLbl);
  lab.scene.add(balanceGroup);

  // 3. Draggable Watch Glass (world space)
  const watchGlass = new THREE.Group();
  watchGlass.position.copy(POS_WATCH_GLASS);
  const wgMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 26, 12, 0, Math.PI * 2, Math.PI * 0.78, Math.PI * 0.22),
    createGlassMaterial(0xe0f2fe, 0.48)
  );
  wgMesh.rotation.x = Math.PI;
  wgMesh.position.y = 0.34;
  watchGlass.add(wgMesh);
  const crystalMound = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.2, 16),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 })
  );
  crystalMound.position.y = 0.04;
  crystalMound.visible = false;
  watchGlass.add(crystalMound);
  lab.scene.add(watchGlass);

  // 4. Draggable Steel Spatula
  const spatulaGroup = new THREE.Group();
  spatulaGroup.position.copy(POS_SPATULA_REST);
  const spatHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.86, 12),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 })
  );
  spatHandle.rotation.z = Math.PI / 2;
  spatulaGroup.add(spatHandle);
  const spatSpoon = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.025, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.18 })
  );
  spatSpoon.position.set(0.46, 0.01, 0);
  spatulaGroup.add(spatSpoon);
  const spatPowder = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 })
  );
  spatPowder.scale.set(1.2, 0.55, 0.9);
  spatPowder.position.set(0.46, 0.045, 0);
  spatPowder.visible = false;
  spatulaGroup.add(spatPowder);
  lab.scene.add(spatulaGroup);

  // 5. Draggable 250 mL Volumetric Flask (drag side-to-side to swirl & dissolve!)
  const volFlaskGroup = new THREE.Group();
  volFlaskGroup.position.copy(POS_VOL_FLASK);
  const vfBody = new THREE.Mesh(
    new THREE.SphereGeometry(0.52, 30, 22),
    createGlassMaterial(0xf0f9ff, 0.3)
  );
  vfBody.scale.set(1, 0.88, 1);
  vfBody.position.y = 0.44;
  vfBody.castShadow = true;
  volFlaskGroup.add(vfBody);
  const vfNeck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.13, 1.05, 22, 1, true),
    createGlassMaterial(0xf0f9ff, 0.34)
  );
  vfNeck.position.y = 1.32;
  volFlaskGroup.add(vfNeck);
  const calRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.12, 0.012, 10, 28),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  calRing.rotation.x = Math.PI / 2;
  calRing.position.y = 1.5;
  volFlaskGroup.add(calRing);

  const funnelMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.3, 18, 1, true),
    createGlassMaterial(0xe0f2fe, 0.38)
  );
  funnelMesh.rotation.x = Math.PI;
  funnelMesh.position.y = 1.98;
  volFlaskGroup.add(funnelMesh);

  const vfLiquidMat = new THREE.MeshPhysicalMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.44, roughness: 0.15 });
  const vfLiquidBulb = new THREE.Mesh(new THREE.SphereGeometry(0.47, 26, 18), vfLiquidMat);
  vfLiquidBulb.position.y = 0.05;
  volFlaskGroup.add(vfLiquidBulb);
  const vfLiquidNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 1.0, 18), vfLiquidMat);
  vfLiquidNeck.position.y = 1.0;
  vfLiquidNeck.visible = false;
  volFlaskGroup.add(vfLiquidNeck);

  const vfCrystals = new THREE.Group();
  for (let i = 0; i < 10; i++) {
    const cg = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.032),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 })
    );
    cg.position.set(Math.cos(i * 1.1) * 0.2, 0.14 + (i % 3) * 0.04, Math.sin(i * 1.1) * 0.2);
    vfCrystals.add(cg);
  }
  vfCrystals.visible = false;
  volFlaskGroup.add(vfCrystals);

  const vfLbl = createLabelSprite('250 mL Vol. Flask');
  vfLbl.position.set(0, 2.35, 0);
  volFlaskGroup.add(vfLbl);
  lab.scene.add(volFlaskGroup);

  // 6. Draggable Wash Bottle (Distilled Water)
  const washBottle = new THREE.Group();
  washBottle.position.copy(POS_WASH_BOTTLE);
  const wbBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.66, 18),
    new THREE.MeshPhysicalMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.72, roughness: 0.25 })
  );
  wbBody.position.y = 0.33;
  wbBody.castShadow = true;
  washBottle.add(wbBody);
  const wbCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.12, 0.14, 16),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 })
  );
  wbCap.position.y = 0.72;
  washBottle.add(wbCap);
  const wbNozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.022, 0.36, 10),
    new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.3 })
  );
  wbNozzle.position.set(0.14, 0.86, 0);
  wbNozzle.rotation.z = -0.68;
  washBottle.add(wbNozzle);
  const wbLbl = createLabelSprite('Wash Bottle (H₂O)', 'rgba(2, 132, 199, 0.9)');
  wbLbl.position.set(0, 1.15, 0);
  washBottle.add(wbLbl);
  lab.scene.add(washBottle);

  // 7. Draggable 20 mL Bulb Pipette
  const pipetteGroup = new THREE.Group();
  pipetteGroup.position.copy(POS_PIPETTE_REST);
  const pipStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 1.15, 14),
    createGlassMaterial(0xf8fafc, 0.42)
  );
  pipStem.rotation.z = Math.PI / 2;
  pipetteGroup.add(pipStem);
  const pipBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.095, 16, 14),
    createGlassMaterial(0xe0f2fe, 0.45)
  );
  pipBulb.scale.set(1.9, 0.92, 0.92);
  pipetteGroup.add(pipBulb);
  const pipLiquid = new THREE.Mesh(
    new THREE.SphereGeometry(0.078, 14, 12),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
  );
  pipLiquid.scale.set(1.8, 0.82, 0.82);
  pipLiquid.visible = false;
  pipetteGroup.add(pipLiquid);
  lab.scene.add(pipetteGroup);

  // 8. REAL 3D Bunsen Burner + Tripod Stand + Wire Gauze
  const burnerRig = new THREE.Group();
  burnerRig.position.copy(POS_BURNER);

  const bBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.34, 0.1, 22),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 })
  );
  bBase.position.y = 0.05;
  burnerRig.add(bBase);

  // Gas valve knob
  const gasKnob = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.09, 0.09),
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35 })
  );
  gasKnob.position.set(0.32, 0.1, 0);
  burnerRig.add(gasKnob);

  // Burner barrel + air collar
  const bTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.076, 0.54, 18),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 })
  );
  bTube.position.y = 0.35;
  burnerRig.add(bTube);
  const airCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.14, 18),
    new THREE.MeshStandardMaterial({ color: 0x0d9488, metalness: 0.6, roughness: 0.3 })
  );
  airCollar.position.y = 0.2;
  burnerRig.add(airCollar);

  // Flame rig
  const flameRig = createFlameRig();
  flameRig.group.position.set(0, 0.62, 0);
  burnerRig.add(flameRig.group);

  // Tripod stand with 3 legs & wire gauze
  const tripodTopRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.45, 0.032, 10, 28),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.4 })
  );
  tripodTopRing.rotation.x = Math.PI / 2;
  tripodTopRing.position.y = 0.91;
  burnerRig.add(tripodTopRing);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.96, 10),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.4 })
    );
    leg.position.set(Math.cos(a) * 0.44, 0.46, Math.sin(a) * 0.44);
    leg.rotation.z = -Math.cos(a) * 0.1;
    leg.rotation.x = Math.sin(a) * 0.1;
    burnerRig.add(leg);
  }
  const wireGauze = new THREE.Mesh(
    new THREE.BoxGeometry(0.86, 0.025, 0.86),
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.7 })
  );
  wireGauze.position.y = 0.93;
  wireGauze.receiveShadow = true;
  burnerRig.add(wireGauze);
  const ceramicCenter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.03, 22),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 })
  );
  ceramicCenter.position.y = 0.935;
  burnerRig.add(ceramicCenter);

  const burnerLbl = createLabelSprite('Bunsen Burner + Tripod', 'rgba(194, 65, 12, 0.9)');
  burnerLbl.position.set(0, 1.38, 0);
  burnerRig.add(burnerLbl);
  lab.scene.add(burnerRig);

  // Temperature indicator near the burner tripod
  const tempIndicator = createRadialBar(
    burnerRig.position.clone().add(new THREE.Vector3(0.5, 0.5, 0)),
    0.25,
    (temp) => temp < 55 ? 0x22c56e : temp < 70 ? 0xf59e0b : 0xef4444
  );
  lab.scene.add(tempIndicator.group);

  // Draggable Flint Striker / Lighter
  const strikerGroup = new THREE.Group();
  strikerGroup.position.copy(POS_STRIKER_REST);
  const stBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.08, 0.46),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3 })
  );
  const stTip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.24, 12),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 })
  );
  stTip.rotation.x = Math.PI / 2;
  stTip.position.z = -0.32;
  strikerGroup.add(stBody, stTip);
  const sparkBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 })
  );
  sparkBall.position.z = -0.45;
  sparkBall.visible = false;
  strikerGroup.add(sparkBall);
  lab.scene.add(strikerGroup);

  // 9. Retort Stand & 50 mL Burette + White Porcelain Tile
  const standGroup = new THREE.Group();
  standGroup.position.set(POS_TILE.x, 0, POS_TILE.z);

  const standBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 0.08, 1.2),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.4 })
  );
  standBase.position.set(-0.28, 0.04, 0);
  standBase.receiveShadow = true;
  standGroup.add(standBase);

  const tileMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.04, 0.85),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 })
  );
  tileMesh.position.set(0, 0.1, 0);
  tileMesh.receiveShadow = true;
  standGroup.add(tileMesh);

  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 3.6, 16),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 })
  );
  rod.position.set(-0.76, 1.84, -0.18);
  rod.castShadow = true;
  standGroup.add(rod);

  const clampArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.82, 0.06, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.3 })
  );
  clampArm.position.set(-0.38, 2.55, -0.09);
  standGroup.add(clampArm);

  const buretteH = 1.95;
  const buretteTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, buretteH, 24, 1, true),
    createGlassMaterial(0xe0e7ff, 0.34)
  );
  buretteTube.position.set(0, 2.42, 0);
  standGroup.add(buretteTube);

  const burLiquid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.078, 0.078, 1, 20),
    new THREE.MeshPhysicalMaterial({ color: 0x6b21a8, emissive: 0x3b0764, emissiveIntensity: 0.25, roughness: 0.12 })
  );
  burLiquid.position.set(0, 2.42, 0);
  standGroup.add(burLiquid);

  const nozzle = new THREE.Mesh(
    new THREE.ConeGeometry(0.085, 0.34, 16, 1, true),
    createGlassMaterial(0xe0e7ff, 0.36)
  );
  nozzle.rotation.x = Math.PI;
  nozzle.position.set(0, 1.28, 0);
  standGroup.add(nozzle);

  const stopcock = new THREE.Group();
  stopcock.position.set(0, 1.4, 0);
  stopcock.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.3 })));
  standGroup.add(stopcock);

  const airBubbleMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xef4444, emissiveIntensity: 0.4 })
  );
  airBubbleMesh.position.set(0, 1.24, 0);
  airBubbleMesh.visible = false;
  standGroup.add(airBubbleMesh);

  const burLbl = createLabelSprite('Burette (KMnO₄)', 'rgba(107, 33, 168, 0.9)');
  burLbl.position.set(0, 3.65, 0);
  standGroup.add(burLbl);
  lab.scene.add(standGroup);

  // 10. Draggable Conical Flask (moves between Bench Pad ↔ Tripod ↔ White Tile!)
  const conicalGroup = new THREE.Group();
  conicalGroup.position.copy(POS_FLASK_BENCH);
  const cfBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.42, 0.68, 28, 1, true),
    createGlassMaterial(0xf8fafc, 0.3)
  );
  cfBody.position.y = 0.34;
  cfBody.castShadow = true;
  conicalGroup.add(cfBody);
  const cfNeck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.28, 22, 1, true),
    createGlassMaterial(0xf8fafc, 0.32)
  );
  cfNeck.position.y = 0.82;
  conicalGroup.add(cfNeck);
  const cfLiquidMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.54, roughness: 0.1 });
  const cfLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.39, 0.3, 24), cfLiquidMat);
  cfLiquid.position.y = 0.16;
  cfLiquid.visible = false;
  conicalGroup.add(cfLiquid);

  // Embedded thermometer inside conical flask when heating
  const thermGroup = new THREE.Group();
  thermGroup.position.set(0.06, 0.72, 0.03);
  thermGroup.rotation.z = -0.18;
  thermGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.88, 10), createGlassMaterial(0xffffff, 0.48)));
  const mercuryMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.4 });
  const mercuryCol = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), mercuryMat);
  mercuryCol.position.y = -0.35;
  thermGroup.add(mercuryCol);
  thermGroup.visible = false;
  conicalGroup.add(thermGroup);
  lab.scene.add(conicalGroup);

  // 11. Draggable dil. H2SO4 Reagent Bottle
  const acidBottle = new THREE.Group();
  acidBottle.position.copy(POS_ACID_BOTTLE);
  const abBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.82, 22),
    new THREE.MeshPhysicalMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.7, roughness: 0.15 })
  );
  abBody.position.y = 0.41;
  abBody.castShadow = true;
  acidBottle.add(abBody);
  const abCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.18, 18),
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4 })
  );
  abCap.position.y = 0.88;
  acidBottle.add(abCap);
  const abLbl = createLabelSprite('dil. H₂SO₄', 'rgba(180, 83, 9, 0.9)');
  abLbl.position.set(0, 1.25, 0);
  acidBottle.add(abLbl);
  lab.scene.add(acidBottle);

  // Dynamic 3D Pour Streams
  const waterStream = createPourStream(0x38bdf8, 0.028);
  const acidStream = createPourStream(0xfde68a, 0.028);
  const pipStream = createPourStream(0x7dd3fc, 0.022);
  lab.scene.add(waterStream.group, acidStream.group, pipStream.group);

  // Particle Pool (KMnO4 drops, white crystals, rising steam)
  const particles: Particle3D[] = [];
  const dropGeo = new THREE.SphereGeometry(0.032, 8, 8);
  const crystalGeo = new THREE.OctahedronGeometry(0.024);
  const steamGeo = new THREE.SphereGeometry(0.065, 8, 8);
  const kmno4DropMat = new THREE.MeshBasicMaterial({ color: 0x7e22ce });
  const crystalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });

  // ===== Glowing Drop Snap Zones =====
  const zoneBalance = lab.addSnapZone({ id: 'balance-pan', pos: new THREE.Vector3(-3.05, 0.54, 0.08), radius: 0.72, accepts: ['spatula', 'watch-glass'], color: 0x38bdf8, label: 'Balance Pan' });
  const zoneJar = lab.addSnapZone({ id: 'oxalic-jar', pos: new THREE.Vector3(POS_JAR.x, 0.74, POS_JAR.z), radius: 0.72, accepts: ['spatula'], color: 0xf8fafc, label: 'Oxalic Acid Jar (scoop!)' });
  const zoneVolFlask = lab.addSnapZone({ id: 'vol-mouth', pos: new THREE.Vector3(POS_VOL_FLASK.x, 1.72, POS_VOL_FLASK.z), radius: 0.85, accepts: ['watch-glass', 'wash-bottle', 'pipette'], color: 0x38bdf8, label: 'Volumetric Flask' });
  const zoneTripod = lab.addSnapZone({ id: 'tripod-gauze', pos: POS_TRIPOD_TOP.clone(), radius: 0.85, accepts: ['conical-flask'], color: 0xf97316, label: 'Tripod above Burner (Heat)' });
  const zoneTile = lab.addSnapZone({ id: 'white-tile', pos: POS_TILE.clone(), radius: 0.85, accepts: ['conical-flask'], color: 0x22c55e, label: 'White Tile under Burette' });
  const zoneFlaskBench = lab.addSnapZone({ id: 'flask-bench', pos: POS_FLASK_BENCH.clone(), radius: 0.8, accepts: ['conical-flask'], color: 0x94a3b8, label: 'Prep Mat' });
  const zoneFlaskMouth = lab.addSnapZone({ id: 'conical-mouth', pos: new THREE.Vector3(POS_FLASK_BENCH.x, 0.9, POS_FLASK_BENCH.z), radius: 0.95, accepts: ['pipette', 'acid-bottle'], color: 0xf59e0b, label: 'Conical Flask Mouth' });
  const zoneBurner = lab.addSnapZone({ id: 'burner-spark', pos: new THREE.Vector3(POS_BURNER.x, 0.68, POS_BURNER.z), radius: 0.7, accepts: ['striker'], color: 0xf97316, label: 'Burner Top (Ignite!)' });

  const syncFlaskMouthZone = () => {
    zoneFlaskMouth.setPosition(new THREE.Vector3(conicalGroup.position.x, conicalGroup.position.y + 0.92, conicalGroup.position.z));
  };

  // ===== Register Interactive Clickables =====
  lab.registerInteractive(gasKnob, 'gas-valve', 'Click: Toggle Bunsen Gas Valve');
  lab.registerInteractive(airCollar, 'air-collar', 'Click: Rotate Air Collar (Yellow ↔ Blue flame)');
  lab.registerInteractive(stopcock, 'stopcock', 'Click: Drop +0.1 mL KMnO₄');

  // ===== Register True 3D Draggables =====
  lab.registerDraggable(spatulaGroup, {
    id: 'spatula',
    label: 'Drag Spatula: Jar → Balance Pan',
    carryY: 1.05,
    onDragMove: (_pos, zone) => {
      if (zone?.id === zoneJar.id && !spatulaHasCrystals) {
        spatulaHasCrystals = true;
        guide.showToast(spatulaModeFine ? 'Pinched ~0.02 g oxalic acid!' : 'Scooped ~0.25 g oxalic acid!', 'info');
      }
      if (zone?.id === zoneBalance.id && spatulaHasCrystals) {
        spatulaGroup.rotation.x = 0.85;
        spatulaPourTimer = 0.35;
        const delta = spatulaModeFine ? 0.02 + randomGaussian(rng, 0, 0.002) : 0.25 + randomGaussian(rng, 0, 0.006);
        massG = clamp(massG + delta, 0, 2.5);
        spatulaHasCrystals = false;
        guide.showToast(`Dropped crystals on balance (${formatFixed(massG, 3)} g)!`, 'success');
      } else {
        spatulaGroup.rotation.x = 0;
      }
    },
    onDrop: () => {
      spatulaGroup.rotation.x = 0;
      spatulaGroup.position.copy(POS_SPATULA_REST);
    },
  });

  lab.registerDraggable(watchGlass, {
    id: 'watch-glass',
    label: 'Drag Watch Glass → Volumetric Flask funnel',
    carryY: 2.15,
    canDrag: () => massG >= 0.4,
    onDragStart: () => { watchGlassHeld = true; },
    onDragMove: (_pos, zone) => {
      const over = zone?.id === zoneVolFlask.id;
      watchGlass.rotation.z = over ? -0.95 : 0;
      if (over && massG > 0.2 && transferredMassG < massG) {
        transferredMassG = massG;
        crystalDropCooldown = 0;
        guide.showToast('Poured oxalic acid crystals into Volumetric Flask!', 'success');
      }
    },
    onDrop: (_pos, zone) => {
      watchGlassHeld = false;
      watchGlass.rotation.z = 0;
      if (zone?.id === zoneVolFlask.id && massG > 0.2) {
        transferredMassG = massG;
      }
      watchGlass.position.copy(POS_WATCH_GLASS);
    },
  });

  lab.registerDraggable(washBottle, {
    id: 'wash-bottle',
    label: 'Drag Wash Bottle above Volumetric Flask to pour H₂O',
    carryY: 1.95,
    onDragStart: () => { washHeld = true; },
    onDragMove: (_pos, zone) => {
      const over = zone?.id === zoneVolFlask.id;
      pouringWater = over && transferredMassG >= 0.5 && volFillMl < 265;
      washBottle.rotation.z = over ? -0.9 : 0;
    },
    onDrop: () => {
      washHeld = false;
      pouringWater = false;
      washBottle.rotation.z = 0;
      washBottle.position.copy(POS_WASH_BOTTLE);
    },
  });

  lab.registerDraggable(volFlaskGroup, {
    id: 'vol-flask',
    label: 'Drag Volumetric Flask left-right to swirl & dissolve',
    carryY: 0.14,
    onDragStart: (p) => { volFlaskHeld = true; lastVolDragX = p.x; },
    onDragMove: (pos) => {
      const speed = Math.abs(pos.x - lastVolDragX);
      lastVolDragX = pos.x;
      if (speed > 0.01) prepSwirlEnergy = clamp(prepSwirlEnergy + speed * 4.5, 0, 1.2);
      pos.x = clamp(pos.x, POS_VOL_FLASK.x - 0.55, POS_VOL_FLASK.x + 0.55);
      pos.z = clamp(pos.z, POS_VOL_FLASK.z - 0.45, POS_VOL_FLASK.z + 0.45);
      pos.y = 0.06;
    },
    onDrop: () => {
      volFlaskHeld = false;
      volFlaskGroup.position.copy(POS_VOL_FLASK);
    },
  });

  lab.registerDraggable(pipetteGroup, {
    id: 'pipette',
    label: 'Drag Pipette: Vol. Flask (fill) → Conical Flask (drain)',
    carryY: 1.65,
    onDragStart: () => { pipetteHeld = true; },
    onDragMove: (_pos, zone) => {
      drainingPipette = false;
      if (zone?.id === zoneVolFlask.id && stdPrepared && pipetteFillMl < 19.5) {
        pipetteFillMl = 20.0;
        guide.showToast('Drew 20.0 mL standard oxalic acid!', 'success');
      } else if (zone?.id === zoneFlaskMouth.id && pipetteFillMl >= 19.5) {
        drainingPipette = true;
        pipetteGroup.rotation.z = -1.2;
      } else {
        pipetteGroup.rotation.z = 0;
      }
    },
    onDrop: () => {
      pipetteHeld = false;
      drainingPipette = false;
      pipetteGroup.rotation.z = 0;
      pipetteGroup.position.copy(POS_PIPETTE_REST);
    },
  });

  lab.registerDraggable(acidBottle, {
    id: 'acid-bottle',
    label: 'Drag dil. H₂SO₄ Bottle above Conical Flask to pour',
    carryY: 1.65,
    onDragStart: () => { acidHeld = true; },
    onDragMove: (_pos, zone) => {
      const over = zone?.id === zoneFlaskMouth.id;
      pouringAcid = over && oxalicInFlaskMl >= 10 && acidInFlaskMl < 20;
      acidBottle.rotation.z = over ? 0.92 : 0;
      if (over && oxalicInFlaskMl < 10) {
        guide.showToast('Pipette 20 mL oxalic acid into the conical flask first!', 'warning');
      }
    },
    onDrop: () => {
      acidHeld = false;
      pouringAcid = false;
      acidBottle.rotation.z = 0;
      acidBottle.position.copy(POS_ACID_BOTTLE);
    },
  });

  lab.registerDraggable(strikerGroup, {
    id: 'striker',
    label: 'Drag Lighter to Bunsen Burner top to spark & ignite!',
    carryY: 0.78,
    onDragMove: (_pos, zone) => {
      if (zone?.id === zoneBurner.id && !burnerLit) {
        strikeIgnite();
      }
    },
    onDrop: () => {
      strikerGroup.position.copy(POS_STRIKER_REST);
    },
  });

  lab.registerDraggable(conicalGroup, {
    id: 'conical-flask',
    label: 'Drag Conical Flask → Tripod (heat) or White Tile (titrate & swirl)',
    carryY: 1.15,
    onDragStart: (p) => {
      flaskHeld = true;
      flaskPlace = 'held';
      lastFlaskDragX = p.x;
    },
    onDragMove: (pos, zone) => {
      const dx = Math.abs(pos.x - lastFlaskDragX);
      lastFlaskDragX = pos.x;
      if (dx > 0.01) swirlEnergy = clamp(swirlEnergy + dx * 3.8, 0, 1.3);
      if (zone?.id === zoneTripod.id) {
        pos.y = 1.12;
      }
    },
    onDrop: (_pos, zone) => {
      flaskHeld = false;
      if (zone?.id === zoneTripod.id) {
        flaskPlace = 'tripod';
        conicalGroup.position.copy(POS_TRIPOD_TOP);
        if (!burnerLit) guide.showToast('Flask placed on tripod! Now light the Bunsen burner below.', 'warning');
        else guide.showToast('Heating flask over Bunsen flame — watch thermometer!', 'info');
      } else if (zone?.id === zoneTile.id) {
        flaskPlace = 'tile';
        conicalGroup.position.copy(POS_TILE);
        guide.showToast(
          tempC >= targetTemp[0] - 2
            ? 'Hot flask ready on white tile under burette!'
            : 'Flask placed under burette (remember to heat to 60–70 °C first!).',
          tempC >= targetTemp[0] - 2 ? 'success' : 'warning'
        );
      } else if (zone?.id === zoneFlaskBench.id) {
        flaskPlace = 'bench';
        conicalGroup.position.copy(POS_FLASK_BENCH);
      } else {
        // Return cleanly to previous resting bench spot
        flaskPlace = oxalicInFlaskMl > 0 && tempC >= 55 ? 'tile' : 'bench';
        conicalGroup.position.copy(flaskPlace === 'tile' ? POS_TILE : POS_FLASK_BENCH);
      }
      syncFlaskMouthZone();
    },
  });

  // ===== Burner Controls =====
  const strikeIgnite = () => {
    sparkFlash = 0.25;
    if (!gasOpen) {
      guide.showToast('Open the Gas Valve first before striking!', 'warning');
      return;
    }
    burnerLit = true;
    gasLeakWarnSec = 0;
    guide.showToast(
      airHoleOpen ? '🔥 Whoosh! Roaring blue Bunsen flame lit!' : 'Flame lit (yellow). Click Air Collar for hot blue flame!',
      'success'
    );
  };

  const toggleGasValve = () => {
    gasOpen = !gasOpen;
    if (!gasOpen) {
      burnerLit = false;
      gasLeakWarnSec = 0;
      guide.showToast('Bunsen burner gas valve closed (flame off).', 'info');
    } else {
      guide.showToast('Gas ON! Now strike the lighter to ignite the burner.', 'warning');
    }
    gasBtn.textContent = gasOpen ? 'Gas: OPEN' : 'Gas: OFF';
    gasBtn.classList.toggle('btn-danger', gasOpen && !burnerLit);
  };

  const toggleAirCollar = () => {
    airHoleOpen = !airHoleOpen;
    airBtn.textContent = airHoleOpen ? 'Air: Open (Blue)' : 'Air: Closed (Yellow)';
    guide.showToast(
      airHoleOpen ? 'Air collar open — hot non-luminous blue flame!' : 'Air collar closed — luminous yellow flame.',
      'info'
    );
  };

  // ===== Stoichiometry & Kinetics =====
  const getStdMolarity = () => {
    const m = stdPrepared ? transferredMassG : Math.max(0.1, massG);
    const volL = Math.max(0.1, volFillMl / 1000);
    return m / (OXALIC_MOLAR_MASS * volL);
  };
  const getEquivalenceMl = () => {
    const m2 = stdPrepared ? getStdMolarity() : 0.025;
    const v2 = oxalicInFlaskMl > 0 ? oxalicInFlaskMl : PIPETTE_VOL_ML;
    return (2 * m2 * v2) / (5 * trueKmno4M);
  };
  const getDeliveredMl = () => Math.max(0, targetBuretteMl - initialMl - (bubbleEscaped ? 0.6 : 0));
  const getObservedMl = () => clamp(snapToLeastCount(displayBuretteMl + parallaxOffsetMl, lc), 0, 50);

  const spawnParticle = (pos: THREE.Vector3, kind: Particle3D['kind']) => {
    const geo = kind === 'crystal' ? crystalGeo : kind === 'steam' ? steamGeo : dropGeo;
    const mat = kind === 'crystal'
      ? crystalMat
      : kind === 'steam'
        ? new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.34 })
        : kmno4DropMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    lab.scene.add(mesh);
    particles.push({
      mesh,
      vx: kind === 'crystal' ? (rng() - 0.5) * 0.18 : 0,
      vy: kind === 'steam' ? 0.58 : kind === 'crystal' ? -0.4 : -0.9,
      vz: kind === 'crystal' ? (rng() - 0.5) * 0.18 : 0,
      kind,
    });
  };

  const addKmno4 = (deltaMl: number) => {
    if (flaskPlace !== 'tile') {
      guide.showToast('Pick up the Conical Flask and place it on the White Tile under the burette first!', 'warning');
      stopcockThrottle = 0;
      stopcockInput.value = '0';
      return;
    }
    if (oxalicInFlaskMl < 10) {
      guide.showToast('Pipette 20 mL oxalic acid into the conical flask first!', 'warning');
      stopcockThrottle = 0;
      stopcockInput.value = '0';
      return;
    }
    if (targetBuretteMl + deltaMl > 50) {
      guide.showToast('Burette empty! Click Refill Burette in Extra Tools.', 'warning');
      stopcockThrottle = 0;
      stopcockInput.value = '0';
      return;
    }
    targetBuretteMl = clamp(targetBuretteMl + deltaMl, 0, 50);
    spawnParticle(new THREE.Vector3(POS_TILE.x, 1.08, POS_TILE.z), 'drop');

    if (hasAirBubble && !bubbleEscaped && getDeliveredMl() >= 2.2) {
      bubbleEscaped = true;
      targetBuretteMl = clamp(targetBuretteMl + 0.6, 0, 50);
      airBubbleMesh.visible = false;
      ctx.onFaultTrigger('burette-air-bubble', 'Air bubble escaped! Reading jumped +0.6 mL.');
      guide.showToast('⚠ Air bubble popped out (+0.6 mL error)!', 'danger');
    }

    const vDeliv = getDeliveredMl();
    const vEq = getEquivalenceMl();
    mn2Catalyst = clamp(vDeliv / Math.max(2, vEq * 0.18), 0, 1);

    if (acidInFlaskMl < 10) {
      mnO2Turbidity = clamp(mnO2Turbidity + 0.25, 0, 1);
      if (!acidFaultFired) {
        acidFaultFired = true;
        ctx.onFaultTrigger('missing-h2so4', 'No dil. H₂SO₄! Brown MnO₂ precipitate formed.');
        guide.showToast('Brown MnO₂ ppt! Pour dil. H₂SO₄ into flask first.', 'danger');
      }
    } else {
      pinkIntensity = clamp(pinkIntensity + 0.42, 0, 1);
      if (tempC < 55 && vDeliv >= 0.3 && vDeliv < vEq && !coldFaultFired) {
        coldFaultFired = true;
        ctx.onFaultTrigger('cold-titration', 'Titrating cold (< 55 °C)! Heat flask on burner to 60–70 °C.');
        guide.showToast('Too cold — place flask on tripod over lit burner!', 'warning');
      }
      if (vDeliv > vEq + 0.22 && !overshootFaultFired) {
        overshootFaultFired = true;
        ctx.onFaultTrigger('overshoot-endpoint', 'Overshot endpoint into deep magenta!');
        guide.showToast('Overshot endpoint! Deep purple.', 'danger');
      }
    }
    swirlEnergy = clamp(swirlEnergy + 0.14, 0, 0.7);
  };

  const updateLcd = () => {
    lcdCtx.fillStyle = '#020617';
    lcdCtx.fillRect(0, 0, 256, 80);
    const ok = Math.abs(massG - TARGET_MASS_G) <= 0.03;
    lcdCtx.fillStyle = ok ? '#4ade80' : '#38bdf8';
    lcdCtx.font = '700 38px ui-monospace, monospace';
    lcdCtx.textAlign = 'right';
    lcdCtx.fillText(`${formatFixed(massG, 3)} g`, 240, 52);
    lcdTex.needsUpdate = true;
  };

  const drawLoupe = () => {
    const w = loupeCanvas.width;
    const h = loupeCanvas.height;
    loupeCtx.fillStyle = '#ffffff';
    loupeCtx.fillRect(0, 0, w, h);

    if (!stdPrepared && volFillMl > 0) {
      loupeTitle.textContent = '250 mL Calibration Mark';
      const cy = h / 2;
      const pxPerMl = 5.5;
      const waterY = cy + (250 - volFillMl) * pxPerMl;
      loupeCtx.fillStyle = 'rgba(56, 189, 248, 0.45)';
      loupeCtx.fillRect(36, waterY, w - 72, h - waterY + 40);
      loupeCtx.strokeStyle = '#ef4444';
      loupeCtx.lineWidth = 2.5;
      loupeCtx.beginPath();
      loupeCtx.moveTo(22, cy);
      loupeCtx.lineTo(w - 22, cy);
      loupeCtx.stroke();
      loupeCtx.fillStyle = '#ef4444';
      loupeCtx.font = '700 11px ui-monospace, monospace';
      loupeCtx.fillText('250 mL', 4, cy - 5);
      loupeRead.textContent = `${Math.round(volFillMl)} / 250 mL`;
      return;
    }

    loupeTitle.textContent = 'Burette Upper Meniscus';
    const cy = h / 2;
    const pxPerMl = 54;
    loupeCtx.fillStyle = 'rgba(107, 33, 168, 0.88)';
    loupeCtx.fillRect(52, cy, w - 76, h - cy + 40);
    loupeCtx.strokeStyle = '#581c87';
    loupeCtx.lineWidth = 2;
    loupeCtx.beginPath();
    loupeCtx.moveTo(52, cy);
    loupeCtx.quadraticCurveTo(52 + (w - 76) / 2, cy + 7, w - 24, cy);
    loupeCtx.stroke();

    loupeCtx.strokeStyle = '#0f172a';
    loupeCtx.fillStyle = '#0f172a';
    loupeCtx.font = '600 10px ui-monospace, monospace';
    loupeCtx.textAlign = 'right';
    const baseMl = Math.round(displayBuretteMl * 10) / 10;
    for (let d = -6; d <= 6; d++) {
      const m = baseMl + d * 0.1;
      if (m < 0 || m > 50) continue;
      const y = cy + (m - displayBuretteMl) * pxPerMl;
      const whole = Math.abs(m - Math.round(m)) < 0.01;
      loupeCtx.lineWidth = whole ? 2 : 1;
      loupeCtx.beginPath();
      loupeCtx.moveTo(52, y);
      loupeCtx.lineTo(52 + (whole ? 20 : 10), y);
      loupeCtx.stroke();
      if (whole || Math.abs(m * 2 - Math.round(m * 2)) < 0.01) {
        loupeCtx.fillText(formatFixed(m, 1), 46, y + 3);
      }
    }
    const eyeY = cy + parallaxOffsetMl * pxPerMl;
    loupeCtx.strokeStyle = Math.abs(parallaxOffsetMl) > 0.01 ? '#dc2626' : '#0d9488';
    loupeCtx.setLineDash([4, 3]);
    loupeCtx.lineWidth = 1.8;
    loupeCtx.beginPath();
    loupeCtx.moveTo(0, eyeY);
    loupeCtx.lineTo(w, eyeY);
    loupeCtx.stroke();
    loupeCtx.setLineDash([]);
    loupeRead.textContent = `Read: ${formatFixed(getObservedMl(), 1)} mL`;
  };

  const updateQuest = () => {
    if (!stdPrepared) {
      if (transferredMassG < 0.5) {
        if (Math.abs(massG - TARGET_MASS_G) > 0.03) {
          setActiveStep('weigh');
          lab.setBeaconTarget(spatulaHasCrystals ? watchGlass : spatulaGroup, 0x38bdf8);
          guide.updateQuest({
            stepNumber: 1,
            totalSteps: 7,
            title: 'Weigh ~0.788 g Oxalic Acid (M/40)',
            action: spatulaHasCrystals
              ? 'Carry the filled Spatula over the Balance Pan!'
              : `Drag the Spatula to the Oxalic Jar, then over the Balance (${formatFixed(massG, 3)} g).`,
            hint: 'Switch Mode to "Pinch (0.02 g)" as you approach 0.788 g!',
            progressPct: clamp((massG / TARGET_MASS_G) * 14, 4, 14),
          });
          return;
        }
        setActiveStep('transfer');
        lab.setBeaconTarget(watchGlass, 0x22c55e);
        guide.updateQuest({
          stepNumber: 2,
          totalSteps: 7,
          title: 'Pour Crystals into Flask',
          action: 'Pick up the Watch Glass and carry it over the 250 mL Volumetric Flask funnel!',
          tone: 'success',
          progressPct: 18,
        });
        return;
      }
      if (volFillMl < 247 || volFillMl > 253) {
        setActiveStep('water');
        lab.setBeaconTarget(washBottle, 0x38bdf8);
        guide.updateQuest({
          stepNumber: 2,
          totalSteps: 7,
          title: 'Pour Distilled Water (250 mL)',
          action: `Drag the blue Wash Bottle and hold it above the Volumetric Flask mouth (${Math.round(volFillMl)}/250 mL).`,
          tone: volFillMl > 253 ? 'warning' : 'info',
          progressPct: clamp(18 + (volFillMl / 250) * 16, 18, 34),
        });
        return;
      }
      if (dissolvedRatio < 0.9) {
        setActiveStep('dissolve');
        lab.setBeaconTarget(volFlaskGroup, 0x22c55e);
        guide.updateQuest({
          stepNumber: 3,
          totalSteps: 7,
          title: 'Swirl to Dissolve Crystals',
          action: `Drag the Volumetric Flask left and right repeatedly to dissolve (${Math.round(dissolvedRatio * 100)}%).`,
          progressPct: 34 + dissolvedRatio * 10,
        });
        return;
      }
      stdPrepared = true;
      const actualM = transferredMassG / (OXALIC_MOLAR_MASS * (volFillMl / 1000));
      if (practical.id === 'chem-vol-prep-oxalic-m40') {
        ctx.onReplaceRows('m40-prep-table', [
          {
            massG: Number(formatFixed(transferredMassG, 3)),
            volumeMl: Number(formatFixed(volFillMl, 1)),
            molarityM: Number(formatFixed(actualM, 4)),
          },
        ]);
        ctx.onStepComplete('weigh-m40');
        ctx.onStepComplete('transfer-m40');
        ctx.onStepComplete('make-up-m40');
        ctx.onStepComplete('dissolve-m40');
      } else {
        ctx.onStepComplete('prep-std');
      }
      lab.focusCamera(CAM_BENCH);
      guide.showToast(`Standard ${formatFixed(actualM, 4)} M (~M/40) Oxalic Acid ready!`, 'success');
    }

    if (oxalicInFlaskMl < 19.5) {
      setActiveStep('pipette');
      lab.setBeaconTarget(pipetteFillMl >= 19.5 ? conicalGroup : pipetteGroup, 0x38bdf8);
      guide.updateQuest({
        stepNumber: 4,
        totalSteps: 7,
        title: 'Pipette 20 mL Oxalic Acid',
        action: pipetteFillMl >= 19.5
          ? 'Now carry the filled Pipette above the Conical Flask mouth to drain!'
          : 'Pick up the glass Pipette, dip over the Volumetric Flask, then carry to the Conical Flask!',
        progressPct: 46,
      });
      return;
    }

    if (acidInFlaskMl < 15) {
      setActiveStep('acid');
      lab.setBeaconTarget(acidBottle, 0xf59e0b);
      guide.updateQuest({
        stepNumber: 5,
        totalSteps: 7,
        title: 'Pour ~20 mL dil. H₂SO₄',
        action: `Drag the amber dil. H₂SO₄ bottle above the Conical Flask (${Math.round(acidInFlaskMl)}/20 mL).`,
        hint: 'Tilts automatically and pours acid stream!',
        tone: 'warning',
        progressPct: 54,
      });
      return;
    }

    if (tempC < targetTemp[0] - 2 && flaskPlace !== 'tile') {
      if (!burnerLit) {
        setActiveStep('burner');
        lab.setBeaconTarget(!gasOpen ? gasKnob : strikerGroup, 0xf97316);
        guide.updateQuest({
          stepNumber: 6,
          totalSteps: 7,
          title: !gasOpen ? 'Open Bunsen Gas Valve' : 'Light the Bunsen Burner!',
          action: !gasOpen
            ? 'Click the brass Gas Valve knob (or button below) to turn on gas.'
            : 'Drag the yellow Lighter onto the burner top (or click "Strike Lighter")!',
          tone: 'warning',
          progressPct: 60,
        });
        return;
      }
      if (flaskPlace !== 'tripod') {
        setActiveStep('heating');
        lab.setBeaconTarget(conicalGroup, 0xf97316);
        guide.updateQuest({
          stepNumber: 6,
          totalSteps: 7,
          title: 'Place Flask on Tripod',
          action: 'Pick up the Conical Flask and drop it onto the wire gauze above the lit Bunsen flame!',
          tone: 'warning',
          progressPct: 64,
        });
        return;
      }
      setActiveStep('heating');
      lab.setBeaconTarget(null);
      guide.updateQuest({
        stepNumber: 6,
        totalSteps: 7,
        title: `Heating Flask (${Math.round(tempC)} °C)`,
        action: airHoleOpen
          ? 'Roaring blue flame is heating fast! Watch thermometer for 60–70 °C.'
          : 'Tip: Open the Air Collar for a hotter blue flame!',
        tone: 'warning',
        progressPct: 66 + clamp((tempC - 26) / 36, 0, 1) * 6,
      });
      return;
    }

    if (flaskPlace !== 'tile') {
      setActiveStep('heating');
      lab.setBeaconTarget(conicalGroup, 0x22c55e);
      guide.updateQuest({
        stepNumber: 6,
        totalSteps: 7,
        title: 'Move Hot Flask to White Tile',
        action: `Flask is ${Math.round(tempC)} °C! Pick it up and place it on the White Tile under the burette.`,
        tone: 'success',
        progressPct: 74,
      });
      return;
    }

    if (hasAirBubble && !bubbleEscaped && getDeliveredMl() < 0.2) {
      setActiveStep('bubble');
      lab.setBeaconTarget(airBubbleMesh, 0xef4444);
      guide.updateQuest({
        stepNumber: 7,
        totalSteps: 7,
        title: 'Air Bubble in Tip!',
        action: 'Click "Flush Burette Tip" before titrating.',
        tone: 'danger',
        progressPct: 76,
      });
      return;
    }

    setActiveStep('titrate');
    const vEq = getEquivalenceMl();
    const vDeliv = getDeliveredMl();
    const rem = vEq - vDeliv;
    if (mnO2Turbidity > 0.2) {
      lab.setBeaconTarget(conicalGroup, 0xef4444);
      guide.updateQuest({ stepNumber: 7, totalSteps: 7, title: 'Brown MnO₂ Precipitate!', action: 'Click "Fresh Flask", add dil. H₂SO₄ first, then re-titrate.', tone: 'danger', progressPct: 78 });
      return;
    }
    if (rem < -0.22) {
      lab.setBeaconTarget(conicalGroup, 0xef4444);
      guide.updateQuest({ stepNumber: 7, totalSteps: 7, title: 'Overshot Endpoint!', action: 'Deep purple! Record as Rough or click "Fresh Flask" for concordant trial.', tone: 'danger', progressPct: 84 });
      return;
    }
    if (rem <= 0.05 && rem >= -0.22) {
      lab.setBeaconTarget(conicalGroup, 0x22c55e);
      guide.updateQuest({
        stepNumber: 7,
        totalSteps: 7,
        title: endpointPersistSec >= 30 ? 'Endpoint Confirmed!' : 'Swirl & Hold Pink (30 s)',
        action: endpointPersistSec >= 30
          ? 'Check the Meniscus Loupe and click "Record Reading"!'
          : `Pale pink persisting (${Math.round(endpointPersistSec)}/30 s) — drag flask slightly to swirl!`,
        tone: 'success',
        progressPct: 92 + (endpointPersistSec / 30) * 8,
      });
      return;
    }
    lab.setBeaconTarget(stopcock, rem < 1.2 ? 0xf59e0b : 0x14b8a6);
    guide.updateQuest({
      stepNumber: 7,
      totalSteps: 7,
      title: rem < 1.2 ? 'Near Endpoint — Dropwise!' : `Titrate (${trials.length} logged)`,
      action: rem < 1.2
        ? 'Close flow & tap "+0.1 mL Drop" while swirling the flask!'
        : 'Open stopcock slider gently & drag the flask on the tile to swirl!',
      tone: rem < 1.2 ? 'warning' : 'info',
      progressPct: clamp(76 + (vDeliv / Math.max(1, vEq)) * 16, 76, 92),
    });
  };

  // ===== Main Tick Loop =====
  lab.onTick((dt, elapsed) => {
    // 1. Spatula & watch glass crystals
    spatPowder.visible = spatulaHasCrystals;
    crystalMound.visible = massG > 0.03 && transferredMassG < massG;
    const cmScale = clamp(massG / 1.8, 0.28, 1.12);
    crystalMound.scale.set(cmScale, cmScale, cmScale);
    if (spatulaPourTimer > 0) spatulaPourTimer -= dt;

    if (watchGlassHeld && transferredMassG > 0 && Math.abs(watchGlass.rotation.z) > 0.4) {
      crystalDropCooldown -= dt;
      if (crystalDropCooldown <= 0) {
        crystalDropCooldown = 0.09;
        spawnParticle(watchGlass.position.clone().add(new THREE.Vector3(0, -0.1, 0)), 'crystal');
      }
    }

    // 2. Wash bottle continuous water pour stream!
    if (pouringWater && washHeld) {
      volFillMl = clamp(volFillMl + dt * 42, 0, 265);
    }
    waterStream.update(
      washBottle.position.clone().add(new THREE.Vector3(0.28, 0.52, 0)),
      new THREE.Vector3(POS_VOL_FLASK.x, 1.75, POS_VOL_FLASK.z),
      pouringWater && washHeld,
      elapsed
    );

    // 3. Volumetric flask fill & dissolving
    const bulbFrac = clamp(volFillMl / 215, 0.01, 1);
    vfLiquidBulb.visible = volFillMl > 2;
    vfLiquidBulb.scale.set(1, bulbFrac * 0.88, 1);
    vfLiquidBulb.position.y = 0.05 + bulbFrac * 0.39;
    if (volFillMl > 215) {
      vfLiquidNeck.visible = true;
      const neckFrac = clamp((volFillMl - 215) / 50, 0.02, 1);
      vfLiquidNeck.scale.y = neckFrac * 0.82;
      vfLiquidNeck.position.y = 0.92 + neckFrac * 0.38;
    } else {
      vfLiquidNeck.visible = false;
    }
    funnelMesh.visible = !stdPrepared && transferredMassG < 1.8 && volFillMl < 200;
    vfCrystals.visible = transferredMassG > 0.5 && dissolvedRatio < 0.95;
    if (vfCrystals.visible) {
      const s = 1 - dissolvedRatio * 0.82;
      vfCrystals.scale.set(s, s, s);
      vfCrystals.rotation.y += dt * (0.4 + prepSwirlEnergy * 6);
    }
    if (prepSwirlEnergy > 0.01) {
      prepSwirlEnergy = Math.max(0, prepSwirlEnergy - dt * 0.72);
      volFlaskGroup.rotation.z = Math.sin(elapsed * 14) * prepSwirlEnergy * 0.14;
      if (volFillMl >= 180 && transferredMassG >= 0.5) {
        dissolvedRatio = clamp(dissolvedRatio + dt * 0.58 * (0.4 + prepSwirlEnergy), 0, 1);
      }
    } else if (!volFlaskHeld) {
      volFlaskGroup.rotation.z = 0;
    }

    // 4. Pipette drain into conical flask
    pipLiquid.visible = pipetteFillMl > 1;
    if (drainingPipette && pipetteHeld) {
      pipetteFillMl = Math.max(0, pipetteFillMl - dt * 28);
      oxalicInFlaskMl = clamp(oxalicInFlaskMl + dt * 28, 0, 20);
      if (oxalicInFlaskMl >= 19.8) {
        drainingPipette = false;
        guide.showToast('20.0 mL oxalic acid drained into Conical Flask!', 'success');
      }
    }
    pipStream.update(
      pipetteGroup.position.clone().add(new THREE.Vector3(-0.22, -0.35, 0)),
      new THREE.Vector3(conicalGroup.position.x, conicalGroup.position.y + 0.78, conicalGroup.position.z),
      drainingPipette && pipetteHeld && pipetteFillMl > 0.5,
      elapsed
    );

    // 5. Acid bottle pour stream
    if (pouringAcid && acidHeld) {
      acidInFlaskMl = clamp(acidInFlaskMl + dt * 18, 0, 20);
      if (acidInFlaskMl >= 19.8) {
        pouringAcid = false;
        mnO2Turbidity = 0;
        acidFaultFired = false;
        ctx.onClearFault();
        guide.showToast('Added 20 mL dil. H₂SO₄! Now light the Bunsen burner.', 'success');
      }
    }
    acidStream.update(
      acidBottle.position.clone().add(new THREE.Vector3(-0.34, 0.52, 0)),
      new THREE.Vector3(conicalGroup.position.x, conicalGroup.position.y + 0.85, conicalGroup.position.z),
      pouringAcid && acidHeld && acidInFlaskMl < 20,
      elapsed
    );

    // 6. Bunsen burner flame, gas leak warning, spark flash & flask heating physics!
    const flameState = !burnerLit ? 'off' : airHoleOpen ? 'roaring' : 'yellow';
    flameRig.update(flameState, elapsed);
    gasKnob.rotation.y = gasOpen ? Math.PI / 2 : 0;
    airCollar.rotation.y = airHoleOpen ? Math.PI / 2 : 0;

    if (sparkFlash > 0) {
      sparkFlash -= dt;
      sparkBall.visible = true;
    } else {
      sparkBall.visible = false;
    }

    if (gasOpen && !burnerLit) {
      gasLeakWarnSec += dt;
      if (gasLeakWarnSec > 6) {
        gasLeakWarnSec = 0;
        guide.showToast('⚠ Gas valve open without flame! Strike lighter or close gas.', 'danger');
      }
    }

    // Real thermal physics: heats ONLY when placed on tripod above a LIT burner!
    thermGroup.visible = flaskPlace === 'tripod' || tempC > 38;
    if (flaskPlace === 'tripod' && burnerLit && oxalicInFlaskMl > 0) {
      const heatRate = airHoleOpen ? 6.8 : 2.9; // blue flame heats much faster!
      tempC = clamp(tempC + heatRate * dt, 26, 98);
      if (tempC >= targetTemp[0] && tempC <= targetTemp[1]) {
        ctx.onStepComplete('acidify-heat');
      }
      if (tempC > 84 && !boilFaultFired) {
        boilFaultFired = true;
        guide.showToast('⚠ Boiling (> 84 °C)! Move flask off tripod to White Tile!', 'danger');
      }
    } else {
      // Gentle ambient cooling toward 26 °C
      tempC = Math.max(26, tempC - 0.55 * dt);
    }
    tempIndicator.update(tempC, 80);
    const tFrac = clamp((tempC - 20) / 80, 0.08, 1);
    mercuryCol.scale.y = tFrac * 6.8;
    mercuryCol.position.y = -0.35 + tFrac * 0.34;
    mercuryMat.color.setHex(tempC < 58 ? 0x38bdf8 : tempC <= 75 ? 0x22c55e : 0xef4444);

    // 7. Burette flow & meniscus
    if (stopcockThrottle > 0.02) {
      dropCooldown -= dt;
      const rate = 0.3 + stopcockThrottle * 3.1;
      if (dropCooldown <= 0) {
        addKmno4(Math.max(0.06, rate * 0.12));
        dropCooldown = 0.12;
      }
    }
    stopcock.rotation.z = THREE.MathUtils.lerp(stopcock.rotation.z, stopcockThrottle * (Math.PI / 2), dt * 10);
    displayBuretteMl += (targetBuretteMl - displayBuretteMl) * clamp(dt * 8, 0, 1);
    const fillFrac = clamp((50 - displayBuretteMl) / 50, 0.02, 1);
    burLiquid.scale.y = buretteH * fillFrac;
    burLiquid.position.y = 1.44 + (buretteH * fillFrac) / 2;
    airBubbleMesh.visible = hasAirBubble && !bubbleEscaped;

    // 8. Conical flask liquid colour & autocatalytic redox kinetics
    const totalLiq = oxalicInFlaskMl + acidInFlaskMl + getDeliveredMl();
    cfLiquid.visible = totalLiq > 0.2;
    if (cfLiquid.visible) {
      const fScale = clamp(totalLiq / 62, 0.35, 1.32);
      cfLiquid.scale.set(1, fScale, 1);
      cfLiquid.position.y = 0.15 * fScale;

      const vDeliv = getDeliveredMl();
      const vEq = getEquivalenceMl();
      const rem = vEq - vDeliv;
      const swirlBoost = 1 + swirlEnergy * 2.5;

      if (acidInFlaskMl >= 10 && oxalicInFlaskMl > 0) {
        const tempFactor = tempC < 45 ? 0.14 : tempC < 55 ? 0.35 : tempC <= 75 ? 1.0 : 1.15;
        const catFactor = 0.28 + 0.72 * mn2Catalyst;
        const nearEndSlow = rem < 1.2 && rem > 0 ? clamp(rem / 1.2, 0.2, 1) : 1.0;

        if (rem > 0.05) {
          pinkIntensity = Math.max(0, pinkIntensity - 0.9 * tempFactor * catFactor * nearEndSlow * swirlBoost * dt);
          endpointPersistSec = Math.max(0, endpointPersistSec - dt * 5);
        } else if (rem >= -0.22) {
          pinkIntensity += (0.42 - pinkIntensity) * clamp(dt * 2.5, 0, 1);
          endpointPersistSec = clamp(endpointPersistSec + dt * (5.5 + swirlEnergy * 4), 0, 30);
        } else {
          pinkIntensity += (0.88 - pinkIntensity) * clamp(dt * 3, 0, 1);
          endpointPersistSec = 30;
        }
      }

      if (mnO2Turbidity > 0.15) {
        cfLiquidMat.color.setHex(0x78350f);
        cfLiquidMat.opacity = 0.86;
      } else if (pinkIntensity > 0.55) {
        cfLiquidMat.color.setHex(0x9333ea);
        cfLiquidMat.opacity = 0.82;
      } else if (pinkIntensity > 0.06) {
        cfLiquidMat.color.setRGB(1, 0.55 + (1 - pinkIntensity) * 0.4, 0.78 + (1 - pinkIntensity) * 0.2);
        cfLiquidMat.opacity = 0.55 + pinkIntensity * 0.25;
      } else {
        cfLiquidMat.color.setHex(0xe2e8f0);
        cfLiquidMat.opacity = 0.46;
      }
    }

    if (swirlEnergy > 0.01 && !flaskHeld) {
      swirlPhase += dt * 13;
      swirlEnergy = Math.max(0, swirlEnergy - dt * 0.55);
      conicalGroup.rotation.z = Math.sin(swirlPhase) * swirlEnergy * 0.1;
    } else if (!flaskHeld) {
      conicalGroup.rotation.z = 0;
    }

    // Steam wisps when warm
    if (oxalicInFlaskMl > 0 && tempC >= 52 && !flaskHeld) {
      steamCooldown -= dt;
      if (steamCooldown <= 0) {
        steamCooldown = 0.24;
        spawnParticle(conicalGroup.position.clone().add(new THREE.Vector3((rng() - 0.5) * 0.14, 1.0, 0)), 'steam');
      }
    }

    // Particles tick
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]!;
      if (p.kind === 'steam') {
        p.mesh.position.y += p.vy * dt;
        p.mesh.scale.addScalar(dt * 1.4);
        const m = p.mesh.material as THREE.MeshBasicMaterial;
        m.opacity = Math.max(0, m.opacity - dt * 0.35);
        if (m.opacity <= 0.01) {
          lab.scene.remove(p.mesh);
          m.dispose();
          particles.splice(i, 1);
        }
      } else {
        p.vy -= 9.2 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        if (p.mesh.position.y <= 0.35) {
          lab.scene.remove(p.mesh);
          particles.splice(i, 1);
        }
      }
    }

    // HUD updates
    updateLcd();
    drawLoupe();
    updateQuest();
    rMass.textContent = formatFixed(massG, 3);
    rVol.textContent = String(Math.round(volFillMl));
    rOx.textContent = String(Math.round(oxalicInFlaskMl));
    rAcid.textContent = String(Math.round(acidInFlaskMl));
    rBurner.textContent = burnerLit ? (airHoleOpen ? 'BLUE 🔥' : 'YELLOW') : gasOpen ? 'GAS OPEN!' : 'OFF';
    rTemp.textContent = String(Math.round(tempC));
    rTemp2.textContent = String(Math.round(tempC));
    rDiss.textContent = `${Math.round(dissolvedRatio * 100)}%`;
    rBur.textContent = formatFixed(getObservedMl(), 1);
    rFlow.textContent = `${Math.round(stopcockThrottle * 100)}%`;
    rPx.textContent = `${parallaxOffsetMl > 0 ? '+' : ''}${formatFixed(parallaxOffsetMl, 1)}`;
  });

  // ===== Click Handlers =====
  lab.onHover((_id, label) => guide.setHoverLabel(label));
  lab.onInteract((id) => {
    if (id === 'gas-valve') toggleGasValve();
    else if (id === 'air-collar') toggleAirCollar();
    else if (id === 'striker') strikeIgnite();
    else if (id === 'stopcock') addKmno4(0.1);
    else if (id === 'conical-flask') swirlEnergy = 1.0;
    else if (id === 'vol-flask') prepSwirlEnergy = 1.0;
  });

  // Camera buttons
  root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset['cam'];
      if (k === 'bench') lab.focusCamera(CAM_BENCH);
      else if (k === 'prep') lab.focusCamera(CAM_PREP);
      else if (k === 'burner') lab.focusCamera(CAM_BURNER);
      else if (k === 'titrate') lab.focusCamera(CAM_TITRATE);
    });
  });

  // Ground View toggle
  const groundBtn = root.querySelector<HTMLButtonElement>('[data-mode="ground"]');
  if (groundBtn) {
    groundBtn.addEventListener('click', () => {
      if (isGroundView) {
        isGroundView = false;
        groundBtn.textContent = 'Ground View';
        lab.focusCamera(CAM_BENCH);
      } else {
        isGroundView = true;
        groundBtn.textContent = 'Free Orbit';
        lab.setGroundCamera(CAM_GROUND_START);
      }
    });
  }

  // Minimal UI Controls
  scoopModeBtn.addEventListener('click', () => {
    spatulaModeFine = !spatulaModeFine;
    scoopModeBtn.textContent = spatulaModeFine ? 'Mode: Pinch (0.02 g)' : 'Mode: Scoop (0.25 g)';
  });
  root.querySelector('[data-act="scoop-back"]')?.addEventListener('click', () => {
    massG = clamp(massG - 0.02, 0, 2.5);
  });

  gasBtn.addEventListener('click', toggleGasValve);
  root.querySelector('[data-act="gas-valve-2"]')?.addEventListener('click', toggleGasValve);
  root.querySelector('[data-act="gas-valve-3"]')?.addEventListener('click', () => { if (gasOpen) toggleGasValve(); });
  airBtn.addEventListener('click', toggleAirCollar);
  root.querySelector('[data-act="strike"]')?.addEventListener('click', strikeIgnite);

  stopcockInput.addEventListener('input', () => { stopcockThrottle = Number(stopcockInput.value) / 100; });
  pxInput.addEventListener('input', () => { parallaxOffsetMl = Number(pxInput.value); });
  root.querySelector('[data-act="drop"]')?.addEventListener('click', () => addKmno4(0.1));

  bubbleChk.addEventListener('change', () => {
    hasAirBubble = bubbleChk.checked;
    bubbleEscaped = false;
    if (hasAirBubble) guide.showToast('Air bubble trapped in burette nozzle!', 'warning');
  });

  const flushTip = () => {
    if (!hasAirBubble) { guide.showToast('No air bubble in tip.', 'info'); return; }
    hasAirBubble = false;
    bubbleEscaped = false;
    bubbleChk.checked = false;
    targetBuretteMl = clamp(targetBuretteMl + 0.4, 0, 50);
    initialMl = targetBuretteMl;
    ctx.onClearFault();
    guide.showToast(`Flushed nozzle! Initial now ${formatFixed(initialMl, 1)} mL.`, 'success');
  };
  root.querySelector('[data-act="flush-tip"]')?.addEventListener('click', flushTip);
  root.querySelector('[data-act="flush-tip-extra"]')?.addEventListener('click', flushTip);

  root.querySelector('[data-act="fresh-flask"]')?.addEventListener('click', () => {
    initialMl = snapToLeastCount(targetBuretteMl, lc);
    oxalicInFlaskMl = 0;
    acidInFlaskMl = 0;
    tempC = 26;
    pinkIntensity = 0;
    mn2Catalyst = 0;
    mnO2Turbidity = 0;
    endpointPersistSec = 0;
    acidFaultFired = false;
    coldFaultFired = false;
    overshootFaultFired = false;
    boilFaultFired = false;
    stopcockThrottle = 0;
    stopcockInput.value = '0';
    flaskPlace = 'bench';
    conicalGroup.position.copy(POS_FLASK_BENCH);
    syncFlaskMouthZone();
    ctx.onClearFault();
    guide.showToast(`Fresh flask on prep mat. Initial burette: ${formatFixed(initialMl, 1)} mL.`, 'info');
  });

  root.querySelector('[data-act="refill"]')?.addEventListener('click', () => {
    targetBuretteMl = 0;
    displayBuretteMl = 0;
    initialMl = 0;
    bubbleEscaped = false;
    stopcockThrottle = 0;
    stopcockInput.value = '0';
    guide.showToast('Burette refilled to 0.0 mL.', 'info');
  });

  root.querySelector('[data-act="record"]')?.addEventListener('click', () => {
    const ini = snapToLeastCount(initialMl + parallaxOffsetMl, lc);
    const fin = snapToLeastCount(targetBuretteMl + parallaxOffsetMl, lc);
    const vol = snapToLeastCount(Math.max(0, fin - ini + randomGaussian(rng, 0, 0.015)), lc);
    if (vol < 0.2) { guide.showToast('Titrate before recording a reading!', 'warning'); return; }
    const vEq = getEquivalenceMl();
    const dVol = getDeliveredMl();
    const quality: TrialRecord['quality'] =
      mnO2Turbidity > 0.2 ? 'fault' : dVol > vEq + 0.22 ? 'overshoot' : trials.length === 0 ? 'rough' : 'endpoint';
    const label = trials.length === 0 ? 'Rough' : `T${trials.length}`;
    trials.push({ label, initialMl: ini, finalMl: fin, volMl: vol, quality });

    ctx.onLogRow('burette-readings', {
      initialMl: Number(formatFixed(ini, 1)),
      finalMl: Number(formatFixed(fin, 1)),
      volumeMl: Number(formatFixed(vol, 1)),
    });
    const m1 = (2 * getStdMolarity() * PIPETTE_VOL_ML) / (5 * vol);
    const strength = m1 * KMNO4_MOLAR_MASS;
    if (trials.length >= 3 && !lastLoggedStepSet.has('done')) {
      lastLoggedStepSet.add('done');
      ctx.onStepComplete('titrate-concordant');
      ctx.onStepComplete('calculate-strength');
    }
    rTrials.textContent = `Trials: ${trials.map((t) => `${t.label} ${formatFixed(t.volMl, 1)}mL`).join(' · ')}`;
    guide.showToast(`${label} saved: ${formatFixed(vol, 1)} mL (M₁≈${formatFixed(m1, 4)} M, Strength≈${formatFixed(strength, 2)} g/L)`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      waterStream.dispose();
      acidStream.dispose();
      pipStream.dispose();
      tempIndicator.dispose();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') {
        currentSeed = newSeed;
        rng = createSeededRng(currentSeed);
      }
      trueKmno4M = Number((0.010 + rng() * 0.005).toFixed(4));
      spatulaHasCrystals = false;
      spatulaModeFine = false;
      scoopModeBtn.textContent = 'Mode: Scoop (0.25 g)';
      massG = 0;
      transferredMassG = 0;
      volFillMl = 0;
      dissolvedRatio = 0;
      prepSwirlEnergy = 0;
      stdPrepared = false;
      pipetteFillMl = 0;
      oxalicInFlaskMl = 0;
      acidInFlaskMl = 0;
      flaskPlace = 'bench';
      conicalGroup.position.copy(POS_FLASK_BENCH);
      syncFlaskMouthZone();
      watchGlass.position.copy(POS_WATCH_GLASS);
      spatulaGroup.position.copy(POS_SPATULA_REST);
      washBottle.position.copy(POS_WASH_BOTTLE);
      volFlaskGroup.position.copy(POS_VOL_FLASK);
      pipetteGroup.position.copy(POS_PIPETTE_REST);
      acidBottle.position.copy(POS_ACID_BOTTLE);
      strikerGroup.position.copy(POS_STRIKER_REST);
      gasOpen = false;
      airHoleOpen = false;
      burnerLit = false;
      gasBtn.textContent = 'Gas: OFF';
      gasBtn.classList.remove('btn-danger');
      airBtn.textContent = 'Air: Closed (Yellow)';
      tempC = 26;
      initialMl = 0;
      targetBuretteMl = 0;
      displayBuretteMl = 0;
      stopcockThrottle = 0;
      parallaxOffsetMl = 0;
      hasAirBubble = false;
      bubbleEscaped = false;
      pinkIntensity = 0;
      mn2Catalyst = 0;
      mnO2Turbidity = 0;
      endpointPersistSec = 0;
      trials = [];
      acidFaultFired = false;
      coldFaultFired = false;
      overshootFaultFired = false;
      boilFaultFired = false;
      lastLoggedStepSet.clear();
      stopcockInput.value = '0';
      pxInput.value = '0';
      bubbleChk.checked = false;
      rTrials.textContent = 'Trials: 0';
      ctx.onClearFault();
      if (isGroundView) {
        isGroundView = false;
        const groundBtn = root.querySelector('[data-mode="ground"]');
        if (groundBtn) groundBtn.textContent = 'Ground View';
      }
      lab.focusCamera(CAM_BENCH);
      guide.showToast('New randomized unknown KMnO₄ solution ready!', 'info');
    },
  };
}
