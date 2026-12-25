import * as THREE from 'three';
import type { PhysicsMaterial, PhysicsPractical } from '../../types/practical';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { clamp, createSeededRng, linearRegression, randomGaussian } from '../../core/math';
import { formatFixed, snapToLeastCount } from '../../core/validation';
import {
  createLabScene3D,
  createLabelSprite,
  isWebGLAvailable,
  type CameraPreset,
} from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

type TerminalId = 'B+' | 'B-' | 'A+' | 'A-' | 'W1' | 'W2' | 'V+' | 'V-' | 'R1' | 'R2' | 'K1' | 'K2';

interface WireConn {
  a: TerminalId;
  b: TerminalId;
  mesh: THREE.Mesh;
}

const DEFAULT_MATERIALS: PhysicsMaterial[] = [
  { name: 'Nichrome', resistivityOhmM: 1.0e-6, tempCoeffPerK: 0.0004, typicalDiameterMm: 0.28, lengthRangeM: [0.4, 1.0] },
  { name: 'Constantan (Eureka)', resistivityOhmM: 4.9e-7, tempCoeffPerK: 0.00001, typicalDiameterMm: 0.24, lengthRangeM: [0.5, 1.0] },
  { name: 'Manganin', resistivityOhmM: 4.4e-7, tempCoeffPerK: 0.00001, typicalDiameterMm: 0.24, lengthRangeM: [0.5, 1.0] },
];

const REQUIRED_EDGES: Array<[TerminalId, TerminalId, string]> = [
  ['B+', 'A+', 'Battery (+) → Ammeter (+)'],
  ['A-', 'W1', 'Ammeter (−) → Wire Left (W1)'],
  ['W2', 'R1', 'Wire Right (W2) → Rheostat (R1)'],
  ['R2', 'K1', 'Rheostat (R2) → Plug Key (K1)'],
  ['K2', 'B-', 'Plug Key (K2) → Battery (−)'],
  ['V+', 'W1', 'Voltmeter (+) → Wire Left (W1) [Parallel]'],
  ['V-', 'W2', 'Voltmeter (−) → Wire Right (W2) [Parallel]'],
];

const CAM_BENCH: CameraPreset = { pos: [0.2, 4.1, 7.6], target: [0.0, 0.4, 0.0] };
const CAM_METERS: CameraPreset = { pos: [-0.4, 2.5, 4.1], target: [-0.3, 0.85, -0.8] };
const CAM_KEY: CameraPreset = { pos: [-0.8, 2.2, 3.6], target: [-0.6, 0.25, 1.1] };
const CAM_WIRE: CameraPreset = { pos: [1.9, 2.1, 3.2], target: [1.9, 0.3, -0.5] };

function edgeKey(a: TerminalId, b: TerminalId): string {
  return [a, b].sort().join('::');
}

export function mount(ctx: SimulationMountContext): SimulationHandle {
  const practical = ctx.practical as PhysicsPractical;
  const materials = practical.physicsExtension.materials?.length
    ? practical.physicsExtension.materials
    : DEFAULT_MATERIALS;

  const ammeterInst = practical.physicsExtension.instruments.find((i) => i.name.toLowerCase().includes('ammeter'));
  const voltmeterInst = practical.physicsExtension.instruments.find((i) => i.name.toLowerCase().includes('voltmeter'));
  const screwInst = practical.physicsExtension.instruments.find((i) => i.name.toLowerCase().includes('screw'));

  const ammeterMax = ammeterInst?.range[1] ?? 0.5;
  const ammeterLC = ammeterInst?.leastCount ?? 0.01;
  const voltmeterMax = voltmeterInst?.range[1] ?? 3.0;
  const voltmeterLC = voltmeterInst?.leastCount ?? 0.05;
  const screwLC = screwInst?.leastCount ?? 0.01;

  if (!isWebGLAvailable()) {
    const fallback = document.createElement('div');
    fallback.className = 'callout callout-danger';
    fallback.style.margin = '16px';
    fallback.innerHTML = '<strong>WebGL is required for the 3D Physics lab.</strong> Please enable hardware acceleration or use a modern browser.';
    ctx.container.append(fallback);
    return { dispose: () => fallback.remove(), reset: () => {} };
  }

  let currentSeed = ctx.seed;
  let rng = createSeededRng(currentSeed);

  let materialIdx = 0;
  let lengthCm = 55;
  let trueDiameterMm = 0.28;
  let screwZeroErrorMm = 0.02;
  let axisOffsetsMm: [number, number] = [0, 0];
  let measureAxis: 0 | 1 = 0;
  let screwJawMm = 1.6;
  let screwOnWire = false;
  let ignoreZeroError = false;
  let dimsRecorded = false;

  let supplyV: 3 | 6 = 3;
  let rheostatPos = 0.25;
  let keyClosed = false;
  let keyClosedSec = 0;
  let wireTempDeltaC = 0;
  let reversedPolarity = false;
  let voltmeterInSeries = false;
  let displayI = 0;
  let displayV = 0;
  let selectedTerm: TerminalId | null = null;
  let wires: WireConn[] = [];
  let loggedPoints: Array<{ i: number; v: number; rhPos: number }> = [];
  let faultKeyWarned = false;
  let loupeMode: 'screw' | 'scale' = 'screw';

  const randomizeWire = (idx: number) => {
    const mat = materials[idx] ?? materials[0]!;
    const [minL, maxL] = mat.lengthRangeM;
    lengthCm = Math.round(snapToLeastCount(minL + (maxL - minL) * (0.15 + rng() * 0.75), 0.01) * 100);
    trueDiameterMm = clamp(snapToLeastCount(mat.typicalDiameterMm + randomGaussian(rng, 0, 0.018), 0.005), 0.16, 0.48);
    screwZeroErrorMm = clamp(snapToLeastCount(randomGaussian(rng, 0.01, 0.02), screwLC), -0.04, 0.04);
    axisOffsetsMm = [
      snapToLeastCount(randomGaussian(rng, 0, 0.005), 0.005),
      snapToLeastCount(randomGaussian(rng, 0, 0.005), 0.005),
    ];
    screwJawMm = 1.4;
    screwOnWire = false;
    dimsRecorded = false;
    wireTempDeltaC = 0;
    keyClosedSec = 0;
    faultKeyWarned = false;
    loggedPoints = [];
  };
  randomizeWire(0);

  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn" data-cam="bench">Bench</button>
        <button type="button" class="lab3d-cam-btn" data-cam="meters">Meters</button>
        <button type="button" class="lab3d-cam-btn" data-cam="wire">Wire</button>
        <button type="button" class="lab3d-cam-btn" data-cam="key">Key</button>
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">⛶ Full Screen</button>
      </div>
      <div class="lab3d-loupe-card" style="width:206px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span class="lab3d-loupe-title" style="margin:0;" data-loupe="title">Screw Gauge</span>
          <button type="button" class="lab3d-guide-reopen" data-act="toggle-loupe">Scale</button>
        </div>
        <canvas data-loupe="canvas" width="190" height="112"></canvas>
        <div style="font-family:var(--font-mono);font-size:0.7rem;text-align:center;margin-top:4px;" data-loupe="read">Drag screw gauge onto wire</div>
      </div>
    </div>

    <div class="sim-controls">
      <div class="sim-readout-strip">
        <span class="sim-pill">Wires: <strong data-r="wires">0/7</strong></span>
        <span class="sim-pill">I = <strong data-r="i">0.00</strong> A</span>
        <span class="sim-pill">V = <strong data-r="v">0.00</strong> V</span>
        <span class="sim-pill">T: <strong data-r="t">25</strong> °C</span>
        <span class="sim-pill">Logged: <strong data-r="pts">0/5</strong></span>
      </div>

      <div class="sim-focus-bar">
        <div class="sim-step-group" data-step="wire">
          <span class="sim-focus-label" data-r="next-wire-lbl">✋ Click brass posts in 3D to clip wires (0/7):</span>
          <button type="button" class="btn btn-sm btn-ghost" data-act="undo-wire">Undo Last Wire</button>
        </div>

        <div class="sim-step-group" data-step="measure">
          <span class="sim-focus-label" data-r="sg-hint">✋ Drag <strong>Screw Gauge</strong> onto the Test Wire Coil!</span>
          <label class="sim-focus-slider" style="max-width:210px;">
            <span>Ratchet (<strong data-r="jaw">1.40</strong> mm)</span>
            <input type="range" min="0.1" max="2.0" step="0.01" value="1.4" data-ctrl="jaw" />
          </label>
          <button type="button" class="btn btn-sm" data-act="axis">Rotate 90°</button>
          <button type="button" class="btn btn-sm btn-primary" data-act="record-dim">Save l &amp; d</button>
        </div>

        <div class="sim-step-group" data-step="measure-readings">
          <span class="sim-focus-label">✋ Slide <strong>Teal Jockey</strong> &amp; push <strong>Brass Plug</strong> in/out!</span>
          <span class="sim-pill" style="font-size:0.75rem;">Rh: <strong data-r="rh">25%</strong></span>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log (I, V)</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="cool">Cool Wire</button>
        </div>
      </div>

      <details class="sim-more-drawer">
        <summary>⚙ Extra Tools, Wire Material &amp; Lab Mistakes</summary>
        <div class="sim-actions-row" style="margin-top:6px;">
          <select class="filter-select" style="padding:4px 8px;font-size:0.8rem;" data-ctrl="material"></select>
          <select class="filter-select" style="padding:4px 8px;font-size:0.8rem;" data-ctrl="supply">
            <option value="3">3 V DC Battery (safe)</option>
            <option value="6">6 V DC Battery (high current)</option>
          </select>
          <button type="button" class="btn btn-sm btn-ghost" data-act="clear-wires">Clear Wires</button>
        </div>
        <div class="sim-actions-row" style="margin-top:8px;">
          <label class="sim-toggle"><input type="checkbox" data-fault="polarity" /> Reverse meter polarity</label>
          <label class="sim-toggle"><input type="checkbox" data-fault="series" /> Voltmeter in series</label>
          <label class="sim-toggle"><input type="checkbox" data-fault="zero-err" /> Ignore screw gauge zero error</label>
        </div>
      </details>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const matSelect = root.querySelector<HTMLSelectElement>('[data-ctrl="material"]')!;
  const supplySelect = root.querySelector<HTMLSelectElement>('[data-ctrl="supply"]')!;
  const jawInput = root.querySelector<HTMLInputElement>('[data-ctrl="jaw"]')!;
  const loupeCanvas = root.querySelector<HTMLCanvasElement>('[data-loupe="canvas"]')!;
  const loupeCtx = loupeCanvas.getContext('2d')!;
  const loupeTitle = root.querySelector<HTMLElement>('[data-loupe="title"]')!;
  const loupeRead = root.querySelector<HTMLElement>('[data-loupe="read"]')!;
  const toggleLoupeBtn = root.querySelector<HTMLButtonElement>('[data-act="toggle-loupe"]')!;

  const rWires = root.querySelector<HTMLElement>('[data-r="wires"]')!;
  const rI = root.querySelector<HTMLElement>('[data-r="i"]')!;
  const rV = root.querySelector<HTMLElement>('[data-r="v"]')!;
  const rT = root.querySelector<HTMLElement>('[data-r="t"]')!;
  const rPts = root.querySelector<HTMLElement>('[data-r="pts"]')!;
  const rJaw = root.querySelector<HTMLElement>('[data-r="jaw"]')!;
  const rRh = root.querySelector<HTMLElement>('[data-r="rh"]')!;
  const sgHint = root.querySelector<HTMLElement>('[data-r="sg-hint"]')!;
  const polChk = root.querySelector<HTMLInputElement>('[data-fault="polarity"]')!;
  const serChk = root.querySelector<HTMLInputElement>('[data-fault="series"]')!;
  const zeroChk = root.querySelector<HTMLInputElement>('[data-fault="zero-err"]')!;
  const nextWireLbl = root.querySelector<HTMLElement>('[data-r="next-wire-lbl"]')!;
  const fsBtn = root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!;
  const disposeFs = attachFullscreenToggle(root, fsBtn);
  const stepGroups = root.querySelectorAll<HTMLElement>('[data-step]');
  const setActiveStep = (key: string) => {
    stepGroups.forEach((g) => g.classList.toggle('active', g.dataset['step'] === key));
  };
  setActiveStep('wire');

  materials.forEach((m, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = `${m.name} (ρ≈${(m.resistivityOhmM * 1e6).toFixed(2)}×10⁻⁶ Ω·m)`;
    matSelect.append(opt);
  });

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'wood' });
  const guide = createGameGuideOverlay(stage3d, {
    title: "Ohm's Law & Resistivity — Hands-On 3D Bench",
    subtitle: 'Physically wire the circuit post-to-post, carry the screw gauge to the wire, push the brass plug key, and slide the rheostat jockey yourself!',
    bullets: [
      '<strong>1. Wire Yourself:</strong> Click a glowing brass post, then its partner post to drape real 3D insulated jumper wires (7 connections).',
      '<strong>2. Measure Physically:</strong> Drag the <em>Screw Gauge</em> onto the test wire coil, tighten the ratchet until it clicks, rotate 90°, and save l &amp; d.',
      '<strong>3. Slide &amp; Insert Key:</strong> Physically drag the <em>Teal Rheostat Jockey</em> along the steel rail and drag/push the <em>Brass Plug</em> down into the slot to close the circuit!',
      '<strong>4. Avoid Heating:</strong> Log (I, V), pull the plug back out, and repeat for 5 rheostat positions.',
    ],
  });

  // ===== Terminals =====
  const terminals = new Map<TerminalId, { mesh: THREE.Mesh; pos: THREE.Vector3; baseColor: number }>();

  const addTerminal = (parent: THREE.Object3D, id: TerminalId, x: number, y: number, z: number, color: number, label: string) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.088, 0.16, 18),
      new THREE.MeshStandardMaterial({ color, metalness: 0.72, roughness: 0.25 })
    );
    mesh.position.set(x, y, z);
    parent.add(mesh);
    const worldPos = new THREE.Vector3();
    parent.updateMatrixWorld(true);
    mesh.getWorldPosition(worldPos);
    worldPos.y += 0.08;
    terminals.set(id, { mesh, pos: worldPos, baseColor: color });
    lab.registerInteractive(mesh, `term:${id}`, `Click Post: ${id} (${label})`);
  };

  const makeMeterRig = (label: string, unit: string, maxVal: number, accent: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 170;
    const mctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const drawDial = (val: number) => {
      mctx.fillStyle = '#f8fafc';
      mctx.fillRect(0, 0, 256, 170);
      mctx.strokeStyle = '#94a3b8';
      mctx.lineWidth = 6;
      mctx.strokeRect(4, 4, 248, 162);

      const cx = 128;
      const cy = 140;
      const r = 102;
      const startA = Math.PI * 1.15;
      const endA = Math.PI * 1.85;
      mctx.strokeStyle = '#1e293b';
      mctx.lineWidth = 3;
      mctx.beginPath();
      mctx.arc(cx, cy, r, startA, endA);
      mctx.stroke();

      mctx.font = '700 14px ui-monospace, monospace';
      mctx.fillStyle = '#1e293b';
      mctx.textAlign = 'center';
      for (let i = 0; i <= 10; i++) {
        const f = i / 10;
        const a = startA + (endA - startA) * f;
        const rIn = i % 2 === 0 ? r - 18 : r - 10;
        mctx.beginPath();
        mctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
        mctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        mctx.stroke();
        if (i % 2 === 0) {
          const v = maxVal * f;
          mctx.fillText(v >= 1 ? v.toFixed(1) : v.toFixed(2), cx + Math.cos(a) * (r - 34), cy + Math.sin(a) * (r - 34) + 5);
        }
      }
      const ratio = clamp(val / maxVal, -0.08, 1.05);
      const na = startA + (endA - startA) * ratio;
      mctx.strokeStyle = '#dc2626';
      mctx.lineWidth = 3.5;
      mctx.beginPath();
      mctx.moveTo(cx, cy);
      mctx.lineTo(cx + Math.cos(na) * (r - 8), cy + Math.sin(na) * (r - 8));
      mctx.stroke();
      mctx.fillStyle = '#0f172a';
      mctx.beginPath();
      mctx.arc(cx, cy, 8, 0, Math.PI * 2);
      mctx.fill();
      mctx.fillStyle = accent;
      mctx.font = '800 22px system-ui, sans-serif';
      mctx.fillText(`${label} (${unit})`, cx, 108);
      mctx.fillStyle = '#475569';
      mctx.font = '700 15px ui-monospace, monospace';
      mctx.fillText(`${formatFixed(val, 2)} ${unit}`, cx, 158);
      tex.needsUpdate = true;
    };
    drawDial(0);
    return { tex, drawDial };
  };

  // 1. Battery Eliminator
  const batGroup = new THREE.Group();
  batGroup.position.set(-2.7, 0, -0.7);
  const batBox = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.0, 1.05), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.25 }));
  batBox.position.y = 0.5;
  batBox.castShadow = true;
  batGroup.add(batBox);
  const batLbl = createLabelSprite('Battery 3V/6V', 'rgba(15, 23, 42, 0.9)', '#38bdf8');
  batLbl.position.set(0, 1.25, 0);
  batGroup.add(batLbl);
  lab.scene.add(batGroup);
  addTerminal(batGroup, 'B+', -0.35, 0.25, 0.58, 0xdc2626, '+ve');
  addTerminal(batGroup, 'B-', 0.35, 0.25, 0.58, 0x1e293b, '−ve');

  // 2. Ammeter
  const ammGroup = new THREE.Group();
  ammGroup.position.set(-0.95, 0, -0.9);
  const ammBox = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.98, 0.72), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }));
  ammBox.position.y = 0.49;
  ammBox.castShadow = true;
  ammGroup.add(ammBox);
  const ammDial = makeMeterRig('A', 'A', ammeterMax, '#0d9488');
  const ammFace = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.7), new THREE.MeshBasicMaterial({ map: ammDial.tex }));
  ammFace.position.set(0, 0.55, 0.37);
  ammGroup.add(ammFace);
  lab.scene.add(ammGroup);
  addTerminal(ammGroup, 'A+', -0.35, 0.14, 0.42, 0xdc2626, '+ve');
  addTerminal(ammGroup, 'A-', 0.35, 0.14, 0.42, 0x1e293b, '−ve');

  // 3. Voltmeter
  const voltGroup = new THREE.Group();
  voltGroup.position.set(0.65, 0, -0.9);
  const voltBox = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.98, 0.72), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }));
  voltBox.position.y = 0.49;
  voltBox.castShadow = true;
  voltGroup.add(voltBox);
  const voltDial = makeMeterRig('V', 'V', voltmeterMax, '#2563eb');
  const voltFace = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.7), new THREE.MeshBasicMaterial({ map: voltDial.tex }));
  voltFace.position.set(0, 0.55, 0.37);
  voltGroup.add(voltFace);
  lab.scene.add(voltGroup);
  addTerminal(voltGroup, 'V+', -0.35, 0.14, 0.42, 0xdc2626, '+ve');
  addTerminal(voltGroup, 'V-', 0.35, 0.14, 0.42, 0x1e293b, '−ve');

  // 4. Test Resistance Wire Board
  const WIRE_POS = new THREE.Vector3(2.45, 0, -0.65);
  const wireBoard = new THREE.Group();
  wireBoard.position.copy(WIRE_POS);
  const boardMesh = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.16, 0.9), new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.75 }));
  boardMesh.position.y = 0.08;
  boardMesh.castShadow = true;
  wireBoard.add(boardMesh);
  const coilPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    coilPts.push(new THREE.Vector3(-0.5 + t * 1.0, 0.28 + Math.sin(t * Math.PI * 10) * 0.06, Math.cos(t * Math.PI * 10) * 0.08));
  }
  const coilMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.25, emissive: 0xf97316, emissiveIntensity: 0 });
  wireBoard.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 64, 0.018, 8, false), coilMat));
  const wireLbl = createLabelSprite('Test Wire Coil');
  wireLbl.position.set(0, 0.78, 0);
  wireBoard.add(wireLbl);
  lab.scene.add(wireBoard);
  addTerminal(wireBoard, 'W1', -0.58, 0.22, 0, 0xd97706, 'Wire left');
  addTerminal(wireBoard, 'W2', 0.58, 0.22, 0, 0xd97706, 'Wire right');

  // 5. Draggable Micrometer Screw Gauge (world space!)
  const POS_SCREW_REST = new THREE.Vector3(3.35, 0.14, 1.3);
  const screwGroup = new THREE.Group();
  screwGroup.position.copy(POS_SCREW_REST);
  const sgMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.88, roughness: 0.2 });
  const sgU = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 10, 20, Math.PI), sgMat);
  sgU.rotation.z = Math.PI / 2;
  screwGroup.add(sgU);
  const sgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.52, 14), sgMat);
  sgBarrel.rotation.z = Math.PI / 2;
  sgBarrel.position.x = 0.28;
  screwGroup.add(sgBarrel);
  const sgThimble = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 14), new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.3 }));
  sgThimble.rotation.z = Math.PI / 2;
  sgThimble.position.x = 0.56;
  screwGroup.add(sgThimble);
  const sgLbl = createLabelSprite('Screw Gauge');
  sgLbl.position.set(0.2, 0.52, 0);
  screwGroup.add(sgLbl);
  lab.scene.add(screwGroup);

  // 6. One-Way Brass Plug Key (Base fixed + DRAGGABLE Brass Plug!)
  const KEY_POS = new THREE.Vector3(-0.85, 0, 1.15);
  const keyGroup = new THREE.Group();
  keyGroup.position.copy(KEY_POS);
  const keyBase = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.65), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55 }));
  keyBase.position.y = 0.08;
  keyBase.castShadow = true;
  keyGroup.add(keyBase);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.82, roughness: 0.22 });
  const blkL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.26), brassMat);
  blkL.position.set(-0.18, 0.22, 0);
  keyGroup.add(blkL);
  const blkR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.26), brassMat);
  blkR.position.set(0.18, 0.22, 0);
  keyGroup.add(blkR);
  const keyLbl = createLabelSprite('Plug Key');
  keyLbl.position.set(0, 0.96, 0);
  keyGroup.add(keyLbl);
  lab.scene.add(keyGroup);
  addTerminal(keyGroup, 'K1', -0.44, 0.22, 0, 0xd97706, 'Key left');
  addTerminal(keyGroup, 'K2', 0.44, 0.22, 0, 0xd97706, 'Key right');

  // Draggable brass plug (world space!)
  const PLUG_POS_OUT = new THREE.Vector3(KEY_POS.x, 0.62, KEY_POS.z);
  const PLUG_POS_IN = new THREE.Vector3(KEY_POS.x, 0.22, KEY_POS.z);
  const plugCap = new THREE.Group();
  plugCap.position.copy(PLUG_POS_OUT);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.22, 16), brassMat);
  pin.position.y = 0.11;
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.16, 16), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35 }));
  knob.position.y = 0.27;
  plugCap.add(pin, knob);
  lab.scene.add(plugCap);

  // 7. Ceramic Tube Rheostat (Base fixed + DRAGGABLE Teal Jockey along X rail!)
  const RH_POS = new THREE.Vector3(1.55, 0, 1.15);
  const rhGroup = new THREE.Group();
  rhGroup.position.copy(RH_POS);
  const rhTube = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 1.9, 28), new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.45, roughness: 0.55 }));
  rhTube.rotation.z = Math.PI / 2;
  rhTube.position.y = 0.38;
  rhTube.castShadow = true;
  rhGroup.add(rhTube);
  const rhRail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.05, 16), new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.2 }));
  rhRail.rotation.z = Math.PI / 2;
  rhRail.position.y = 0.78;
  rhGroup.add(rhRail);
  const rhLbl = createLabelSprite('Rheostat (Drag Jockey!)');
  rhLbl.position.set(0, 1.24, 0);
  rhGroup.add(rhLbl);
  lab.scene.add(rhGroup);
  addTerminal(rhGroup, 'R1', -1.04, 0.22, 0, 0xd97706, 'Rheostat lower');
  addTerminal(rhGroup, 'R2', 1.04, 0.22, 0, 0xd97706, 'Rheostat slider');

  // Draggable jockey (world space!)
  const jockey = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.28, 0.38),
    new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.28 })
  );
  jockey.position.set(RH_POS.x - 0.82 + rheostatPos * 1.64, 0.82, RH_POS.z);
  jockey.castShadow = true;
  lab.scene.add(jockey);

  // Snap Zones
  const zoneWire = lab.addSnapZone({ id: 'wire-sample', pos: new THREE.Vector3(WIRE_POS.x, 0.32, WIRE_POS.z), radius: 0.85, accepts: ['screw-gauge'], color: 0x38bdf8, label: 'Clamp onto Test Wire' });
  const zoneKeySlot = lab.addSnapZone({ id: 'key-slot', pos: new THREE.Vector3(KEY_POS.x, 0.26, KEY_POS.z), radius: 0.55, accepts: ['plug'], color: 0x22c55e, label: 'Insert Plug Key Slot' });

  // Register Draggables!
  lab.registerDraggable(screwGroup, {
    id: 'screw-gauge',
    label: 'Drag Screw Gauge onto Test Wire Coil',
    carryY: 0.55,
    onDrop: (_pos, zone) => {
      if (zone?.id === zoneWire.id) {
        screwOnWire = true;
        screwGroup.position.set(WIRE_POS.x, 0.34, WIRE_POS.z + 0.08);
        guide.showToast('Screw gauge clamped on wire! Close ratchet until it clicks.', 'success');
      } else {
        screwOnWire = false;
        screwGroup.position.copy(POS_SCREW_REST);
      }
    },
  });

  lab.registerDraggable(jockey, {
    id: 'jockey',
    label: 'Slide Rheostat Jockey left ↔ right',
    carryY: 0.82,
    constrain: (pos) => {
      const x = clamp(pos.x, RH_POS.x - 0.82, RH_POS.x + 0.82);
      rheostatPos = (x - (RH_POS.x - 0.82)) / 1.64;
      return new THREE.Vector3(x, 0.82, RH_POS.z);
    },
    onDragMove: () => {
      rRh.textContent = `${Math.round(rheostatPos * 100)}%`;
    },
  });

  lab.registerDraggable(plugCap, {
    id: 'plug',
    label: 'Drag Brass Plug down to close / up to open',
    verticalPlane: true,
    constrain: (pos) => new THREE.Vector3(KEY_POS.x, clamp(pos.y, 0.22, 0.72), KEY_POS.z),
    onDrop: (pos) => {
      const nowClosed = pos.y < 0.42;
      keyClosed = nowClosed;
      if (!keyClosed) keyClosedSec = 0;
      plugCap.position.copy(keyClosed ? PLUG_POS_IN : PLUG_POS_OUT);
      if (keyClosed && !isCircuitComplete()) {
        guide.showToast('Circuit incomplete — finish connecting all 7 copper wires first!', 'warning');
      } else {
        guide.showToast(keyClosed ? 'Plug Key CLOSED — circuit live!' : 'Plug Key OPEN — safe.', keyClosed ? 'warning' : 'info');
      }
    },
  });

  // Circuit helper
  const getMissingEdge = () => {
    const present = new Set(wires.map((w) => edgeKey(w.a, w.b)));
    return REQUIRED_EDGES.find(([a, b]) => !present.has(edgeKey(a, b))) ?? null;
  };
  const isCircuitComplete = () => getMissingEdge() === null;

  const addWire = (a: TerminalId, b: TerminalId) => {
    if (a === b) return;
    const k = edgeKey(a, b);
    if (wires.some((w) => edgeKey(w.a, w.b) === k)) {
      guide.showToast(`${a} and ${b} are already connected.`, 'info');
      return;
    }
    const ta = terminals.get(a)!;
    const tb = terminals.get(b)!;
    const mid = new THREE.Vector3().addVectors(ta.pos, tb.pos).multiplyScalar(0.5);
    mid.y += 0.34 + ta.pos.distanceTo(tb.pos) * 0.12;
    const curve = new THREE.QuadraticBezierCurve3(ta.pos.clone(), mid, tb.pos.clone());
    const isVolt = a.startsWith('V') || b.startsWith('V');
    const color = isVolt ? 0x2563eb : a === 'B+' || b === 'B+' || a === 'A+' || b === 'A+' ? 0xdc2626 : 0x0f172a;
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 24, 0.026, 8, false),
      new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 })
    );
    mesh.castShadow = true;
    lab.scene.add(mesh);
    wires.push({ a, b, mesh });
    rWires.textContent = `${wires.length}/7`;

    if (isCircuitComplete()) {
      ctx.onStepComplete('select-wire');
      guide.showToast('All 7 jumper wires connected! Now clamp the Screw Gauge on the wire.', 'success');
    } else {
      guide.showToast(`Clipped wire: ${a} ↔ ${b}`, 'success');
    }
  };

  const computeElectrical = (noise = false) => {
    const mat = materials[materialIdx] ?? materials[0]!;
    const lengthM = lengthCm / 100;
    const dM = trueDiameterMm / 1000;
    const area = (Math.PI * dM * dM) / 4;
    const r0 = (mat.resistivityOhmM * lengthM) / area;
    const rWire = r0 * (1 + mat.tempCoeffPerK * wireTempDeltaC);

    if (!keyClosed || !isCircuitComplete()) {
      return { r0, rWire, currentA: 0, voltageV: 0, overRange: false };
    }
    const rRh = 18 * (1 - rheostatPos);
    const rInt = 0.6;
    const rV = voltmeterInSeries ? 10000 : 1e9;
    const totalR = voltmeterInSeries ? rWire + rRh + rInt + rV : rWire + rRh + rInt;
    let currentA = supplyV / totalR;
    let voltageV = voltmeterInSeries ? currentA * rV : currentA * rWire;
    if (noise && !voltmeterInSeries) {
      currentA = Math.max(0, currentA + randomGaussian(rng, 0, ammeterLC * 0.35));
      voltageV = Math.max(0, voltageV + randomGaussian(rng, 0, voltmeterLC * 0.35));
    }
    const iSnap = snapToLeastCount(currentA, ammeterLC);
    const vSnap = snapToLeastCount(voltageV, voltmeterLC);
    return {
      r0,
      rWire,
      currentA: reversedPolarity ? -iSnap : iSnap,
      voltageV: reversedPolarity ? -vSnap : vSnap,
      overRange: iSnap > ammeterMax || vSnap > voltmeterMax,
    };
  };

  const getMeasuredDiameterMm = () => {
    const obs1 = snapToLeastCount(trueDiameterMm + axisOffsetsMm[0] + screwZeroErrorMm, screwLC);
    const obs2 = snapToLeastCount(trueDiameterMm + axisOffsetsMm[1] + screwZeroErrorMm, screwLC);
    const meanObs = (obs1 + obs2) / 2;
    return {
      obs1,
      obs2,
      corrected: ignoreZeroError ? meanObs : snapToLeastCount(meanObs - screwZeroErrorMm, screwLC),
    };
  };

  const drawLoupe = () => {
    const w = loupeCanvas.width;
    const h = loupeCanvas.height;
    loupeCtx.fillStyle = '#f8fafc';
    loupeCtx.fillRect(0, 0, w, h);

    if (loupeMode === 'scale') {
      loupeTitle.textContent = 'Metre Scale (Wire l)';
      loupeCtx.fillStyle = '#fde68a';
      loupeCtx.fillRect(10, 32, w - 20, 40);
      loupeCtx.strokeStyle = '#78350f';
      loupeCtx.lineWidth = 1.4;
      for (let cm = 0; cm <= 100; cm += 10) {
        const x = 16 + (cm / 100) * (w - 32);
        loupeCtx.beginPath();
        loupeCtx.moveTo(x, 32);
        loupeCtx.lineTo(x, 50);
        loupeCtx.stroke();
        if (cm % 20 === 0) {
          loupeCtx.fillStyle = '#451a03';
          loupeCtx.font = '600 9px ui-monospace, monospace';
          loupeCtx.textAlign = 'center';
          loupeCtx.fillText(String(cm), x, 64);
        }
      }
      loupeCtx.strokeStyle = '#2563eb';
      loupeCtx.lineWidth = 4;
      loupeCtx.beginPath();
      loupeCtx.moveTo(16, 86);
      loupeCtx.lineTo(16 + (lengthCm / 100) * (w - 32), 86);
      loupeCtx.stroke();
      loupeRead.textContent = `l = ${lengthCm}.0 cm = ${formatFixed(lengthCm / 100, 2)} m`;
      return;
    }

    loupeTitle.textContent = `Screw Gauge (Axis ${measureAxis + 1})`;
    const { obs1, obs2 } = getMeasuredDiameterMm();
    const targetObs = measureAxis === 0 ? obs1 : obs2;
    const snug = screwOnWire && Math.abs(screwJawMm - targetObs) <= 0.03;

    loupeCtx.fillStyle = '#cbd5e1';
    loupeCtx.fillRect(10, 26, 88, 56);
    loupeCtx.strokeStyle = '#0f172a';
    loupeCtx.lineWidth = 1.8;
    loupeCtx.beginPath();
    loupeCtx.moveTo(14, 54);
    loupeCtx.lineTo(98, 54);
    loupeCtx.stroke();

    loupeCtx.fillStyle = '#e2e8f0';
    loupeCtx.strokeStyle = '#334155';
    loupeCtx.fillRect(98, 16, 76, 76);
    loupeCtx.strokeRect(98, 16, 76, 76);

    const msr = Math.floor(screwJawMm);
    const csr = Math.round((screwJawMm - msr) * 100);
    loupeCtx.fillStyle = '#0f172a';
    loupeCtx.font = '700 9px ui-monospace, monospace';
    loupeCtx.textAlign = 'left';
    for (let d = -3; d <= 3; d++) {
      const val = (csr + d + 100) % 100;
      const y = 54 - d * 10;
      loupeCtx.beginPath();
      loupeCtx.moveTo(98, y);
      loupeCtx.lineTo(val % 5 === 0 ? 118 : 108, y);
      loupeCtx.stroke();
      if (val % 5 === 0) loupeCtx.fillText(String(val), 122, y + 3);
    }

    loupeCtx.fillStyle = !screwOnWire ? '#64748b' : snug ? '#15803d' : '#b45309';
    loupeCtx.font = '700 9.5px ui-monospace, monospace';
    loupeCtx.textAlign = 'center';
    loupeCtx.fillText(
      !screwOnWire
        ? 'Place screw gauge on wire first'
        : snug
          ? `CLICK! ${formatFixed(screwJawMm, 2)} mm (ZE ${screwZeroErrorMm >= 0 ? '+' : ''}${formatFixed(screwZeroErrorMm, 2)})`
          : screwJawMm > targetObs
            ? 'Close ratchet further ↓'
            : 'Too tight — open slightly ↑',
      w / 2,
      106
    );
    loupeRead.textContent = !screwOnWire ? 'Drag gauge → Test Wire Coil' : snug ? `Obs d${measureAxis + 1}: ${formatFixed(screwJawMm, 2)} mm` : `Jaw gap: ${formatFixed(screwJawMm, 2)} mm`;
  };

  const updateQuest = () => {
    const missing = getMissingEdge();
    if (missing) {
      setActiveStep('wire');
      const [a, b, label] = missing;
      nextWireLbl.textContent = `✋ Wire (${wires.length}/7): ${label}`;
      const targetId = selectedTerm === a ? b : selectedTerm === b ? a : a;
      lab.setBeaconTarget(terminals.get(targetId)!.mesh, 0x38bdf8);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 4,
        title: `Connect Wire (${wires.length}/7)`,
        action: selectedTerm
          ? `Selected ${selectedTerm} — click its partner brass post!`
          : `Click post ${a}, then click post ${b} (${label}).`,
        progressPct: (wires.length / 7) * 32,
      });
      return;
    }

    if (reversedPolarity) {
      setActiveStep('measure-readings');
      lab.setBeaconTarget(ammGroup, 0xef4444);
      guide.updateQuest({ stepNumber: 2, totalSteps: 4, title: 'Fault: Reversed Polarity', action: 'Uncheck "Reverse meter polarity" in Extra Tools.', tone: 'danger', progressPct: 40 });
      return;
    }
    if (voltmeterInSeries) {
      setActiveStep('measure-readings');
      lab.setBeaconTarget(voltGroup, 0xef4444);
      guide.updateQuest({ stepNumber: 2, totalSteps: 4, title: 'Fault: Voltmeter in Series', action: 'Uncheck "Voltmeter in series" in Extra Tools.', tone: 'danger', progressPct: 40 });
      return;
    }
    if (!dimsRecorded) {
      setActiveStep('measure');
      sgHint.innerHTML = screwOnWire
        ? '✅ Clamped! Close ratchet until it clicks, then Save l &amp; d:'
        : '✋ Drag <strong>Screw Gauge</strong> onto the Test Wire Coil!';
      lab.setBeaconTarget(screwOnWire ? wireBoard : screwGroup, 0x38bdf8);
      guide.updateQuest({
        stepNumber: 2,
        totalSteps: 4,
        title: screwOnWire ? 'Measure Wire Diameter' : 'Place Screw Gauge on Wire',
        action: screwOnWire
          ? 'Slide the Ratchet until it clicks snugly on the wire, then click "Save l & d".'
          : 'Pick up the silver Screw Gauge and drop it onto the copper Test Wire Coil.',
        progressPct: screwOnWire ? 48 : 40,
      });
      return;
    }

    setActiveStep('measure-readings');
    if (wireTempDeltaC > 40 && keyClosed) {
      lab.setBeaconTarget(plugCap, 0xef4444);
      guide.updateQuest({ stepNumber: 3, totalSteps: 4, title: 'Wire Heating! Pull Plug Out', action: 'Drag/click the Brass Plug UP immediately so Joule heating does not skew V–I.', tone: 'danger', progressPct: 68 });
      return;
    }
    if (loggedPoints.length < 5) {
      if (!keyClosed) {
        lab.setBeaconTarget(plugCap, 0x22c55e);
        guide.updateQuest({
          stepNumber: 3,
          totalSteps: 4,
          title: `Log Reading ${loggedPoints.length + 1} / 5`,
          action: loggedPoints.length > 0
            ? 'Slide the Teal Jockey on the Rheostat, then push/click the Brass Plug IN.'
            : 'Drag or click the Brass Plug DOWN into the slot to close the circuit!',
          progressPct: 50 + (loggedPoints.length / 5) * 40,
        });
        return;
      }
      lab.setBeaconTarget(ammGroup, 0xf59e0b);
      guide.updateQuest({ stepNumber: 3, totalSteps: 4, title: `Read Meters & Log (${loggedPoints.length}/5)`, action: 'Click "Log (I, V)" quickly, then lift the Brass Plug back out!', tone: 'warning', progressPct: 54 + (loggedPoints.length / 5) * 40 });
      return;
    }

    const fit = linearRegression(loggedPoints.map((p) => ({ x: p.i, y: p.v })), true);
    const rPerCm = fit.slope / lengthCm;
    lab.setBeaconTarget(null);
    guide.updateQuest({ stepNumber: 4, totalSteps: 4, title: 'Experiment Complete!', action: `R ≈ ${formatFixed(fit.slope, 2)} Ω · R/l ≈ ${formatFixed(rPerCm, 3)} Ω/cm (${formatFixed(rPerCm * 100, 1)} Ω/m). View V-I plot in Tab 4!`, tone: 'success', progressPct: 100 });
  };

  void zoneKeySlot;

  lab.onTick((dt) => {
    const elec = computeElectrical(false);
    displayI += (elec.currentA - displayI) * clamp(dt * 12, 0, 1);
    displayV += (elec.voltageV - displayV) * clamp(dt * 12, 0, 1);
    ammDial.drawDial(displayI);
    voltDial.drawDial(displayV);

    if (keyClosed && isCircuitComplete() && !voltmeterInSeries && Math.abs(elec.currentA) > 0.05) {
      keyClosedSec += dt;
      wireTempDeltaC = clamp(wireTempDeltaC + (elec.currentA ** 2) * elec.rWire * 14 * dt, 0, 150);
      if (keyClosedSec > 7 && !faultKeyWarned) {
        faultKeyWarned = true;
        ctx.onFaultTrigger('key-left-closed', 'Plug key left closed too long! Wire heated and resistance drifted.');
        guide.showToast('⚠ Joule heating! Lift the Brass Plug between readings.', 'danger');
      }
    } else {
      wireTempDeltaC = Math.max(0, wireTempDeltaC - dt * 5);
    }
    coilMat.emissiveIntensity = clamp(wireTempDeltaC / 110, 0, 1) * 1.8;

    terminals.forEach((t, id) => {
      const mat = t.mesh.material as THREE.MeshStandardMaterial;
      mat.emissive.setHex(selectedTerm === id ? 0x2dd4bf : 0x000000);
      mat.emissiveIntensity = selectedTerm === id ? 0.85 : 0;
    });

    drawLoupe();
    updateQuest();
    rI.textContent = formatFixed(displayI, 2);
    rV.textContent = formatFixed(displayV, 2);
    rT.textContent = String(Math.round(25 + wireTempDeltaC));
    rPts.textContent = `${loggedPoints.length}/5`;
    rRh.textContent = `${Math.round(rheostatPos * 100)}%`;
    rJaw.textContent = formatFixed(screwJawMm, 2);
  });

  // Tap click interactions
  const togglePlugKey = () => {
    keyClosed = !keyClosed;
    if (!keyClosed) keyClosedSec = 0;
    plugCap.position.copy(keyClosed ? PLUG_POS_IN : PLUG_POS_OUT);
    if (keyClosed && !isCircuitComplete()) {
      guide.showToast('Complete all 7 wires before closing the circuit!', 'warning');
    }
  };

  lab.onHover((_id, label) => guide.setHoverLabel(label));
  lab.onInteract((id) => {
    if (id.startsWith('term:')) {
      const tid = id.slice(5) as TerminalId;
      if (!selectedTerm) {
        selectedTerm = tid;
        guide.showToast(`Selected ${tid} — click partner brass post to attach wire.`, 'info');
      } else if (selectedTerm === tid) {
        selectedTerm = null;
      } else {
        addWire(selectedTerm, tid);
        selectedTerm = null;
      }
    } else if (id === 'plug') {
      togglePlugKey();
    }
  });

  // Camera buttons
  root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset['cam'];
      if (k === 'bench') lab.focusCamera(CAM_BENCH);
      else if (k === 'meters') lab.focusCamera(CAM_METERS);
      else if (k === 'wire') lab.focusCamera(CAM_WIRE);
      else if (k === 'key') lab.focusCamera(CAM_KEY);
    });
  });

  toggleLoupeBtn.addEventListener('click', () => {
    loupeMode = loupeMode === 'screw' ? 'scale' : 'screw';
    toggleLoupeBtn.textContent = loupeMode === 'screw' ? 'Scale' : 'Screw';
  });

  matSelect.addEventListener('change', () => {
    materialIdx = Number(matSelect.value) || 0;
    randomizeWire(materialIdx);
    jawInput.value = '1.4';
    screwGroup.position.copy(POS_SCREW_REST);
    ctx.onClearFault();
    guide.showToast(`Loaded new ${materials[materialIdx]?.name ?? 'wire'} sample!`, 'info');
  });
  supplySelect.addEventListener('change', () => { supplyV = Number(supplySelect.value) === 6 ? 6 : 3; });
  jawInput.addEventListener('input', () => { screwJawMm = Number(jawInput.value); });

  root.querySelector('[data-act="cool"]')?.addEventListener('click', () => {
    wireTempDeltaC = 0;
    keyClosedSec = 0;
    faultKeyWarned = false;
    ctx.onClearFault();
    guide.showToast('Wire cooled to room temperature (25 °C).', 'info');
  });

  root.querySelector('[data-act="axis"]')?.addEventListener('click', () => {
    measureAxis = measureAxis === 0 ? 1 : 0;
    screwJawMm = 1.4;
    jawInput.value = '1.4';
    guide.showToast(`Rotated wire 90° to measure Axis ${measureAxis + 1}.`, 'info');
  });

  root.querySelector('[data-act="record-dim"]')?.addEventListener('click', () => {
    if (!screwOnWire) {
      guide.showToast('Drag the Screw Gauge onto the Test Wire Coil first!', 'warning');
      return;
    }
    const { obs1, obs2, corrected } = getMeasuredDiameterMm();
    const targetObs = measureAxis === 0 ? obs1 : obs2;
    if (Math.abs(screwJawMm - targetObs) > 0.05) {
      guide.showToast('Turn the Screw Gauge ratchet until it snugly touches the wire first!', 'warning');
      return;
    }
    dimsRecorded = true;
    screwGroup.position.copy(POS_SCREW_REST);
    screwOnWire = false;
    ctx.onStepComplete('measure-dim');
    if (ignoreZeroError) {
      ctx.onFaultTrigger('screw-zero-error', 'Zero error ignored! Diameter bias is doubled in ρ ∝ d².');
    }
    guide.showToast(`Saved l=${formatFixed(lengthCm / 100, 2)} m, mean d=${formatFixed(corrected, 3)} mm!`, 'success');
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    if (!keyClosed || !isCircuitComplete()) {
      guide.showToast('Finish wiring and push the Brass Plug Key in first!', 'warning');
      return;
    }
    const r = computeElectrical(true);
    if (r.overRange) {
      guide.showToast('Over full-scale range! Lower voltage or slide rheostat jockey left.', 'warning');
      return;
    }
    const absI = Math.abs(r.currentA);
    const absV = Math.abs(r.voltageV);
    const ratio = absI > 0 ? snapToLeastCount(absV / absI, 0.01) : 0;
    ctx.onLogRow('vi-readings', {
      currentA: Number(formatFixed(absI, 2)),
      voltageV: Number(formatFixed(absV, 2)),
      ratioOhm: Number(formatFixed(ratio, 2)),
    });
    loggedPoints.push({ i: absI, v: absV, rhPos: rheostatPos });
    if (loggedPoints.length >= 5) {
      ctx.onStepComplete('record-vi');
      ctx.onStepComplete('compute-rho');
    }
    guide.showToast(`Logged #${loggedPoints.length}: I=${formatFixed(absI, 2)} A, V=${formatFixed(absV, 2)} V`, 'success');
  });

  root.querySelector('[data-act="undo-wire"]')?.addEventListener('click', () => {
    const last = wires.pop();
    if (last) {
      lab.scene.remove(last.mesh);
      last.mesh.geometry.dispose();
      rWires.textContent = `${wires.length}/7`;
    }
  });
  root.querySelector('[data-act="clear-wires"]')?.addEventListener('click', () => {
    wires.forEach((w) => { lab.scene.remove(w.mesh); w.mesh.geometry.dispose(); });
    wires = [];
    selectedTerm = null;
    rWires.textContent = '0/7';
  });

  polChk.addEventListener('change', () => {
    reversedPolarity = polChk.checked;
    if (reversedPolarity) ctx.onFaultTrigger('wrong-polarity', 'Meter polarity reversed!');
    else ctx.onClearFault();
  });
  serChk.addEventListener('change', () => {
    voltmeterInSeries = serChk.checked;
    if (voltmeterInSeries) ctx.onFaultTrigger('voltmeter-in-series', 'Voltmeter wired in series! Current dropped near 0 A.');
    else ctx.onClearFault();
  });
  zeroChk.addEventListener('change', () => {
    ignoreZeroError = zeroChk.checked;
    if (ignoreZeroError) ctx.onFaultTrigger('screw-zero-error', 'Zero error ignored in screw gauge measurement!');
    else ctx.onClearFault();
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
      wires.forEach((w) => { lab.scene.remove(w.mesh); w.mesh.geometry.dispose(); });
      wires = [];
      rWires.textContent = '0/7';
      selectedTerm = null;
      keyClosed = false;
      plugCap.position.copy(PLUG_POS_OUT);
      screwGroup.position.copy(POS_SCREW_REST);
      polChk.checked = false;
      serChk.checked = false;
      zeroChk.checked = false;
      reversedPolarity = false;
      voltmeterInSeries = false;
      ignoreZeroError = false;
      randomizeWire(materialIdx);
      jawInput.value = '1.4';
      rheostatPos = 0.25;
      jockey.position.set(RH_POS.x - 0.82 + rheostatPos * 1.64, 0.82, RH_POS.z);
      ctx.onClearFault();
      lab.focusCamera(CAM_BENCH);
      guide.showToast('New randomized wire & zero error loaded!', 'info');
    },
  };
}
