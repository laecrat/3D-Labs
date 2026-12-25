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

const CAM_BENCH: CameraPreset = { pos: [0.0, 2.7, 6.2], target: [0.0, 1.0, 0.0] };
const POS_CAP_REST = new THREE.Vector3(-2.4, 0.2, 0.65);
const POS_SPRAY_REST = new THREE.Vector3(2.4, 0.35, 0.45);
const POS_STRIP_REST = new THREE.Vector3(-1.35, 1.0, 0.35);

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Chromatography lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  let rfCuTrue = Number((0.46 + rng() * 0.1).toFixed(2));
  let rfFeTrue = Number((0.76 + rng() * 0.1).toFixed(2));
  let spotted = false;
  let inJar = false;
  let developing = false;
  let solventFrontCm = 0; // target 10.0 cm
  let sprayed = false;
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
        <span class="sim-pill">Spot: <strong data-r="spot">NO</strong></span>
        <span class="sim-pill">Front: <strong data-r="fr">0.0</strong> / 10.0 cm</span>
        <span class="sim-pill">Developer: <strong data-r="dev">NO</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <span class="sim-focus-label">1. Capillary → Strip · 2. Strip → Jar · 3. Spray K₄[Fe(CN)₆]</span>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log Rf Values</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const rSpot = root.querySelector<HTMLElement>('[data-r="spot"]')!;
  const rFr = root.querySelector<HTMLElement>('[data-r="fr"]')!;
  const rDev = root.querySelector<HTMLElement>('[data-r="dev"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_BENCH, { benchColor: 'slate' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Paper Chromatography of Two Cations (Cu²⁺ + Fe³⁺)',
    subtitle: 'Spot the cation mixture onto Whatman No. 1 paper, hang it in the solvent jar, wait for separation, and spray K₄[Fe(CN)₆] to reveal bands!',
    bullets: [
      '<strong>1. Spot Mixture:</strong> Drag the <em>Capillary Tube</em> onto the pencil baseline of the paper strip.',
      '<strong>2. Hang in Jar:</strong> Drag the spotted <em>Paper Strip</em> inside the glass developing jar above the mobile phase.',
      '<strong>3. Spray &amp; Measure:</strong> After solvent front reaches 10.0 cm, drag the <em>Developer Spray</em> onto the strip to reveal Prussian blue (Fe³⁺) and brown (Cu²⁺) bands.',
    ],
  });

  // Gas jar with solvent pool
  const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 2.35, 24, 1, true), createGlassMaterial(0xe0f2fe, 0.32));
  jar.position.set(0, 1.175, 0);
  const solventPool = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.28, 22), new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.48 }));
  solventPool.position.set(0, 0.14, 0);
  const jarLbl = createLabelSprite('Developing Jar', 'rgba(2,132,199,0.9)');
  jarLbl.position.set(0, 2.65, 0);
  lab.scene.add(jar, solventPool, jarLbl);

  // Live canvas texture on Whatman paper strip!
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 128;
  pCanvas.height = 384;
  const pCtx = pCanvas.getContext('2d')!;
  const pTex = new THREE.CanvasTexture(pCanvas);
  pTex.colorSpace = THREE.SRGBColorSpace;
  const stripMesh = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.9, 0.02), new THREE.MeshBasicMaterial({ map: pTex }));
  stripMesh.position.copy(POS_STRIP_REST);
  lab.scene.add(stripMesh);

  // Draggable Capillary tube
  const capMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 10), createGlassMaterial(0xf8fafc, 0.8));
  capMesh.rotation.z = Math.PI / 3;
  capMesh.position.copy(POS_CAP_REST);
  lab.scene.add(capMesh);

  // Draggable Developer Spray bottle
  const sprayGroup = new THREE.Group();
  sprayGroup.position.copy(POS_SPRAY_REST);
  sprayGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.68, 16), new THREE.MeshStandardMaterial({ color: 0xf59e0b })));
  const spLbl = createLabelSprite('K₄[Fe(CN)₆] Spray', 'rgba(180,83,9,0.9)');
  spLbl.position.set(0, 0.68, 0);
  sprayGroup.add(spLbl);
  lab.scene.add(sprayGroup);

  const zoneStrip = lab.addSnapZone({ id: 'strip-spot', pos: POS_STRIP_REST.clone(), radius: 0.72, accepts: ['capillary', 'spray'], color: 0x38bdf8, label: 'Paper Strip' });
  const zoneJar = lab.addSnapZone({ id: 'jar-hang', pos: new THREE.Vector3(0, 1.35, 0), radius: 0.8, accepts: ['strip', 'spray'], color: 0x0ea5e9, label: 'Inside Solvent Jar' });

  lab.registerDraggable(capMesh, {
    id: 'capillary',
    label: 'Drag Capillary Tube onto Paper Strip baseline',
    carryY: 1.0,
    onDragMove: (_pos, zone) => {
      if (zone?.id === zoneStrip.id && !spotted) {
        spotted = true;
        ctx.onStepComplete('spot-mixture');
        guide.showToast('Sample spotted on pencil baseline! Now hang strip inside jar.', 'success');
      }
    },
    onDrop: () => { capMesh.position.copy(POS_CAP_REST); },
  });

  lab.registerDraggable(stripMesh, {
    id: 'strip',
    label: 'Drag Paper Strip into Developing Jar',
    carryY: 1.4,
    onDrop: (_pos, zone) => {
      if (zone?.id === zoneJar.id) {
        if (!spotted) {
          guide.showToast('Spot the cation mixture onto the strip first!', 'warning');
          stripMesh.position.copy(POS_STRIP_REST);
          return;
        }
        inJar = true;
        developing = true;
        stripMesh.position.set(0, 1.28, 0);
        ctx.onStepComplete('hang-strip');
        guide.showToast('Solvent rising! Watch the mobile front reach 10.0 cm.', 'info');
      } else if (!inJar) {
        stripMesh.position.copy(POS_STRIP_REST);
      }
    },
  });

  lab.registerDraggable(sprayGroup, {
    id: 'spray',
    label: 'Drag Developer Spray over developed strip',
    carryY: 1.2,
    onDragMove: (_pos, zone) => {
      if ((zone?.id === zoneJar.id || zone?.id === zoneStrip.id) && solventFrontCm >= 9.5 && !sprayed) {
        sprayed = true;
        ctx.onStepComplete('spray-measure');
        guide.showToast('Bands revealed! Fe³⁺ = Prussian blue, Cu²⁺ = chocolate brown!', 'success');
      }
    },
    onDrop: () => { sprayGroup.position.copy(POS_SPRAY_REST); },
  });

  const drawStrip = () => {
    pCtx.fillStyle = '#fefce8';
    pCtx.fillRect(0, 0, 128, 384);
    const baseLineY = 326;
    const cmToPx = 26;
    // Pencil baseline
    pCtx.strokeStyle = '#64748b';
    pCtx.lineWidth = 2;
    pCtx.beginPath(); pCtx.moveTo(10, baseLineY); pCtx.lineTo(118, baseLineY); pCtx.stroke();

    if (spotted && solventFrontCm < 0.2) {
      pCtx.fillStyle = '#0f766e';
      pCtx.beginPath(); pCtx.arc(64, baseLineY, 9, 0, Math.PI * 2); pCtx.fill();
    }

    if (solventFrontCm > 0.1) {
      const fY = baseLineY - solventFrontCm * cmToPx;
      pCtx.fillStyle = 'rgba(56, 189, 248, 0.2)';
      pCtx.fillRect(0, fY, 128, baseLineY - fY + 58);
      pCtx.strokeStyle = '#0284c7';
      pCtx.setLineDash([4, 4]);
      pCtx.beginPath(); pCtx.moveTo(0, fY); pCtx.lineTo(128, fY); pCtx.stroke();
      pCtx.setLineDash([]);

      const yCu = baseLineY - solventFrontCm * rfCuTrue * cmToPx;
      const yFe = baseLineY - solventFrontCm * rfFeTrue * cmToPx;
      pCtx.fillStyle = sprayed ? '#78350f' : 'rgba(120, 53, 15, 0.14)';
      pCtx.beginPath(); pCtx.ellipse(64, yCu, 22, 11, 0, 0, Math.PI * 2); pCtx.fill();
      pCtx.fillStyle = sprayed ? '#1d4ed8' : 'rgba(29, 78, 216, 0.14)';
      pCtx.beginPath(); pCtx.ellipse(64, yFe, 22, 11, 0, 0, Math.PI * 2); pCtx.fill();

      if (sprayed) {
        pCtx.fillStyle = '#ffffff';
        pCtx.font = '700 13px ui-monospace';
        pCtx.textAlign = 'center';
        pCtx.fillText('Cu²⁺', 64, yCu + 4);
        pCtx.fillText('Fe³⁺', 64, yFe + 4);
      }
    }
    pTex.needsUpdate = true;
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick((dt) => {
    if (developing && solventFrontCm < 10.0) {
      solventFrontCm = clamp(solventFrontCm + dt * 2.2, 0, 10.0);
      if (solventFrontCm >= 10.0) {
        developing = false;
        ctx.onStepComplete('develop');
        guide.showToast('Solvent front reached 10.0 cm! Drag K₄[Fe(CN)₆] Spray onto the strip.', 'success');
      }
    }
    drawStrip();
    rSpot.textContent = spotted ? 'YES' : 'NO';
    rFr.textContent = formatFixed(solventFrontCm, 1);
    rDev.textContent = sprayed ? 'SPRAYED' : 'NO';

    if (!spotted) {
      lab.setBeaconTarget(capMesh, 0x38bdf8);
      guide.updateQuest({ stepNumber: 1, totalSteps: 4, title: 'Spot Mixture', action: 'Drag Capillary Tube onto the pencil baseline of the paper strip.', progressPct: 15 });
    } else if (!inJar) {
      lab.setBeaconTarget(stripMesh, 0x38bdf8);
      guide.updateQuest({ stepNumber: 2, totalSteps: 4, title: 'Hang Strip in Jar', action: 'Drag the spotted Paper Strip inside the glass developing jar.', progressPct: 35 });
    } else if (solventFrontCm < 9.9) {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 3, totalSteps: 4, title: 'Developing...', action: `Mobile phase ascending (${formatFixed(solventFrontCm, 1)} / 10.0 cm).`, progressPct: 35 + solventFrontCm * 4 });
    } else if (!sprayed) {
      lab.setBeaconTarget(sprayGroup, 0xf59e0b);
      guide.updateQuest({ stepNumber: 4, totalSteps: 4, title: 'Spray Developer', action: 'Drag yellow K₄[Fe(CN)₆] Spray onto the jar to reveal Cu²⁺ & Fe³⁺ bands.', tone: 'warning', progressPct: 82 });
    } else {
      lab.setBeaconTarget(null);
      guide.updateQuest({ stepNumber: 4, totalSteps: 4, title: logged ? 'Complete!' : 'Bands Clear!', action: logged ? 'Check Rf values in Tab 4.' : 'Click Log Rf Values!', tone: 'success', progressPct: 100 });
    }
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    if (!sprayed) {
      ctx.onFaultTrigger('missed-developer', 'Spray K₄[Fe(CN)₆] developer before measuring Rf bands!');
      guide.showToast('Spray the developer bottle onto the strip first!', 'warning');
      return;
    }
    const dCu = snapToLeastCount(10.0 * rfCuTrue + randomGaussian(rng, 0, 0.1), 0.1);
    const dFe = snapToLeastCount(10.0 * rfFeTrue + randomGaussian(rng, 0, 0.1), 0.1);
    ctx.onReplaceRows('chrom-readings', [
      { ion: 'Cu²⁺ (brown)', dSpotCm: Number(formatFixed(dCu, 1)), dSolventCm: 10.0, rf: Number(formatFixed(dCu / 10.0, 2)) },
      { ion: 'Fe³⁺ (Prussian blue)', dSpotCm: Number(formatFixed(dFe, 1)), dSolventCm: 10.0, rf: Number(formatFixed(dFe / 10.0, 2)) },
    ]);
    logged = true;
    guide.showToast(`Saved Rf(Cu²⁺)=${formatFixed(dCu / 10.0, 2)}, Rf(Fe³⁺)=${formatFixed(dFe / 10.0, 2)}`, 'success');
  });

  return {
    dispose: () => {
      disposeFs();
      pTex.dispose();
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      if (typeof newSeed === 'number') rng = createSeededRng(newSeed);
      rfCuTrue = Number((0.46 + rng() * 0.1).toFixed(2));
      rfFeTrue = Number((0.76 + rng() * 0.1).toFixed(2));
      spotted = false; inJar = false; developing = false; solventFrontCm = 0; sprayed = false; logged = false;
      stripMesh.position.copy(POS_STRIP_REST);
      ctx.onClearFault();
      guide.showToast('Fresh chromatography strip ready!', 'info');
    },
  };
}
