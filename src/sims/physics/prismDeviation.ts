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

const CAM_TOP: CameraPreset = { pos: [0.0, 5.2, 4.2], target: [0.0, 0.25, 0.0] };
const CAM_SIDE: CameraPreset = { pos: [3.2, 2.5, 4.8], target: [0.0, 0.35, 0.0] };
const POS_PRISM_REST = new THREE.Vector3(-2.6, 0.02, 1.15);
const POS_OUTLINE = new THREE.Vector3(0, 0.02, 0);

export function mount(ctx: SimulationMountContext): SimulationHandle {
  if (!isWebGLAvailable()) {
    const el = document.createElement('div');
    el.className = 'callout callout-danger';
    el.style.margin = '16px';
    el.textContent = 'WebGL is required for the 3D Prism lab.';
    ctx.container.append(el);
    return { dispose: () => el.remove(), reset: () => {} };
  }

  let rng = createSeededRng(ctx.seed);
  const A = 60;
  let trueN = Number((1.49 + rng() * 0.14).toFixed(3));
  let prismPlaced = false;
  let incidenceDeg = 42;
  let loggedCount = 0;
  let tirWarned = false;
  let minDevSeen = Infinity;

  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn" data-cam="top">Top</button>
        <button type="button" class="lab3d-cam-btn" data-cam="side">Side</button>
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">Full Screen</button>
      </div>
    </div>
    <div class="sim-controls">
      <div class="sim-readout-strip">
        <span class="sim-pill">Prism A: <strong>60°</strong></span>
        <span class="sim-pill">i = <strong data-r="i">42.0</strong>°</span>
        <span class="sim-pill">e = <strong data-r="e">-</strong>°</span>
        <span class="sim-pill">δ = <strong data-r="d">-</strong>°</span>
        <span class="sim-pill">Logged: <strong data-r="cnt">0/5</strong></span>
      </div>
      <div class="sim-focus-bar">
        <div class="sim-step-group active">
          <label class="sim-focus-slider" style="max-width:260px;">
            <span>Incidence i (<strong data-r="isl">42</strong>°)</span>
            <input type="range" min="25" max="65" step="1" value="42" data-ctrl="inc" />
          </label>
          <button type="button" class="btn btn-sm btn-primary" data-act="log">Log (i, δ)</button>
        </div>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const incInput = root.querySelector<HTMLInputElement>('[data-ctrl="inc"]')!;
  const rI = root.querySelector<HTMLElement>('[data-r="i"]')!;
  const rE = root.querySelector<HTMLElement>('[data-r="e"]')!;
  const rD = root.querySelector<HTMLElement>('[data-r="d"]')!;
  const rCnt = root.querySelector<HTMLElement>('[data-r="cnt"]')!;
  const rIsl = root.querySelector<HTMLElement>('[data-r="isl"]')!;
  const disposeFs = attachFullscreenToggle(root, root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!);

  const lab = createLabScene3D(stage3d, CAM_TOP, { benchColor: 'wood' });
  const guide = createGameGuideOverlay(stage3d, {
    title: 'Glass Prism: Angle of Minimum Deviation',
    subtitle: 'Place the equilateral glass prism onto its pencilled outline, sweep the incidence angle, and trace the U-shaped deviation curve.',
    bullets: [
      '<strong>1. Place Prism:</strong> Drag the 3D equilateral glass prism onto the dashed triangle on the white sheet.',
      '<strong>2. Sweep Ray:</strong> Slide angle of incidence <strong>i</strong> from 35° to 60° and watch the refracted laser beam bend inside the glass.',
      '<strong>3. Watch for TIR:</strong> Dropping below ~30° triggers Total Internal Reflection inside the prism!',
      '<strong>4. Find D_m:</strong> Log at least 5 (i, δ) points to locate minimum deviation where i = e.',
    ],
  });

  // White drawing sheet
  const sheet = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 0.03, 4.4),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92 })
  );
  sheet.position.y = 0.015;
  sheet.receiveShadow = true;
  lab.scene.add(sheet);

  // Pencilled equilateral outline
  const triR = 1.1;
  const vTop = new THREE.Vector3(0, 0.035, -triR);
  const vBL = new THREE.Vector3(-triR * Math.cos(Math.PI / 6), 0.035, triR * Math.sin(Math.PI / 6));
  const vBR = new THREE.Vector3(triR * Math.cos(Math.PI / 6), 0.035, triR * Math.sin(Math.PI / 6));
  const outlineGeo = new THREE.BufferGeometry().setFromPoints([vTop, vBL, vBR, vTop]);
  lab.scene.add(new THREE.Line(outlineGeo, new THREE.LineBasicMaterial({ color: 0x334155 })));

  // Draggable equilateral prism
  const prismShape = new THREE.Shape();
  prismShape.moveTo(0, triR);
  prismShape.lineTo(-triR * Math.cos(Math.PI / 6), -triR * Math.sin(Math.PI / 6));
  prismShape.lineTo(triR * Math.cos(Math.PI / 6), -triR * Math.sin(Math.PI / 6));
  prismShape.closePath();
  const prismGeo = new THREE.ExtrudeGeometry(prismShape, { depth: 0.72, bevelEnabled: false });
  prismGeo.rotateX(Math.PI / 2);
  const prismGroup = new THREE.Group();
  const prismMesh = new THREE.Mesh(prismGeo, createGlassMaterial(0xbae6fd, 0.45));
  prismMesh.position.y = 0.72;
  prismGroup.add(prismMesh);
  const pEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(prismGeo),
    new THREE.LineBasicMaterial({ color: 0x0284c7 })
  );
  pEdges.position.y = 0.72;
  prismGroup.add(pEdges);
  prismGroup.position.copy(POS_PRISM_REST);
  const pLbl = createLabelSprite('Glass Prism (A=60°)', 'rgba(2,132,199,0.9)');
  pLbl.position.set(0, 1.15, 0);
  prismGroup.add(pLbl);
  lab.scene.add(prismGroup);

  const zoneOutline = lab.addSnapZone({
    id: 'prism-outline',
    pos: POS_OUTLINE.clone(),
    radius: 0.95,
    accepts: ['prism'],
    color: 0x0ea5e9,
    label: 'Place Prism on Outline',
  });

  // Laser beam lines (incident, inside, emergent, extended dashed)
  const makeRay = (hex: number) => {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex }));
    lab.scene.add(line);
    return line;
  };
  const rayInc = makeRay(0xef4444);
  const rayInt = makeRay(0xf97316);
  const rayEmg = makeRay(0xef4444);
  const rayExt = makeRay(0x94a3b8);

  const pins: THREE.Mesh[] = [];
  const pinGeo = new THREE.CylinderGeometry(0.032, 0.015, 0.52, 10);
  const pinMatInc = new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.5, roughness: 0.3 });
  const pinMatEmg = new THREE.MeshStandardMaterial({ color: 0x22c55e, metalness: 0.5, roughness: 0.3 });
  for (let k = 0; k < 4; k++) {
    const m = new THREE.Mesh(pinGeo, k < 2 ? pinMatInc : pinMatEmg);
    m.visible = false;
    lab.scene.add(m);
    pins.push(m);
  }

  const solvePrism = (iDeg: number) => {
    const iRad = (iDeg * Math.PI) / 180;
    const sinR1 = Math.sin(iRad) / trueN;
    const r1 = Math.asin(clamp(sinR1, -1, 1));
    const r2Deg = A - (r1 * 180) / Math.PI;
    const r2Rad = (r2Deg * Math.PI) / 180;
    const sinE = trueN * Math.sin(r2Rad);
    if (sinE >= 1) {
      return { tir: true, r1Deg: (r1 * 180) / Math.PI, r2Deg, eDeg: NaN, deltaDeg: NaN };
    }
    const eDeg = (Math.asin(sinE) * 180) / Math.PI;
    const deltaDeg = iDeg + eDeg - A;
    return { tir: false, r1Deg: (r1 * 180) / Math.PI, r2Deg, eDeg, deltaDeg };
  };

  const updateRays = () => {
    const show = prismPlaced;
    rayInc.visible = show;
    rayInt.visible = show;
    rayEmg.visible = show;
    rayExt.visible = show;
    pins.forEach((p) => (p.visible = show));
    if (!show) {
      rE.textContent = '-';
      rD.textContent = '-';
      return;
    }

    const res = solvePrism(incidenceDeg);
    const y = 0.34;
    // Left face entry midpoint roughly at (-0.47, y, -0.26)
    const entry = new THREE.Vector3(-0.48, y, -0.26);
    // Normal to left face points outward at angle -150 deg (cos=-sqrt(3)/2, sin=-0.5)
    const nLeftAngle = Math.PI + Math.PI / 6; // pointing left-up
    const incDirAngle = nLeftAngle + (incidenceDeg * Math.PI) / 180;
    const pStart = entry.clone().add(new THREE.Vector3(Math.cos(incDirAngle) * 2.5, 0, Math.sin(incDirAngle) * 2.5));
    const pExt = entry.clone().add(new THREE.Vector3(-Math.cos(incDirAngle) * 2.7, 0, -Math.sin(incDirAngle) * 2.7));

    rayInc.geometry.setFromPoints([pStart, entry]);
    rayExt.geometry.setFromPoints([entry, pExt]);

    pins[0]!.position.copy(entry.clone().add(new THREE.Vector3(Math.cos(incDirAngle) * 0.9, 0.0, Math.sin(incDirAngle) * 0.9)));
    pins[1]!.position.copy(entry.clone().add(new THREE.Vector3(Math.cos(incDirAngle) * 1.9, 0.0, Math.sin(incDirAngle) * 1.9)));

    const insideAngle = nLeftAngle + Math.PI + (res.r1Deg * Math.PI) / 180;
    const exit = entry.clone().add(new THREE.Vector3(Math.cos(insideAngle) * 0.98, 0, Math.sin(insideAngle) * 0.98));
    rayInt.geometry.setFromPoints([entry, exit]);

    if (res.tir) {
      rayEmg.visible = false;
      pins[2]!.visible = false;
      pins[3]!.visible = false;
      rE.textContent = 'TIR!';
      rD.textContent = 'TIR!';
      if (!tirWarned) {
        tirWarned = true;
        ctx.onFaultTrigger('tir-low-angle', 'Total Internal Reflection! Increase angle of incidence above ~32°.');
        guide.showToast('TIR occurred inside prism! Raise i above 32°.', 'danger');
      }
      return;
    }

    tirWarned = false;
    const emgAngle = (nLeftAngle + Math.PI) + (res.deltaDeg * Math.PI) / 180 + (incidenceDeg * Math.PI) / 180;
    const dirEmg = new THREE.Vector3(Math.cos(emgAngle), 0, Math.sin(emgAngle));
    // Actually compute exact emergent ray angle relative to extended incident direction (-incDirAngle)
    const baseFwd = Math.atan2(-Math.sin(incDirAngle), -Math.cos(incDirAngle));
    const exactEmg = baseFwd + (res.deltaDeg * Math.PI) / 180;
    dirEmg.set(Math.cos(exactEmg), 0, Math.sin(exactEmg));
    const pEnd = exit.clone().add(dirEmg.clone().multiplyScalar(2.6));
    rayEmg.geometry.setFromPoints([exit, pEnd]);
    pins[2]!.position.copy(exit.clone().add(dirEmg.clone().multiplyScalar(0.95)));
    pins[3]!.position.copy(exit.clone().add(dirEmg.clone().multiplyScalar(1.95)));

    rE.textContent = formatFixed(res.eDeg, 1);
    rD.textContent = formatFixed(res.deltaDeg, 1);
  };

  lab.registerDraggable(prismGroup, {
    id: 'prism',
    label: 'Drag Glass Prism onto pencilled outline',
    carryY: 0.35,
    onDrop: (_pos, zone) => {
      if (zone?.id === zoneOutline.id) {
        prismPlaced = true;
        prismGroup.position.copy(POS_OUTLINE);
        ctx.onStepComplete('place-prism');
        guide.showToast('Prism aligned inside outline! Sweep angle i and log 5 points.', 'success');
      } else {
        prismPlaced = false;
        prismGroup.position.copy(POS_PRISM_REST);
      }
    },
  });

  const updateQuest = () => {
    if (!prismPlaced) {
      lab.setBeaconTarget(prismGroup, 0x38bdf8);
      guide.updateQuest({
        stepNumber: 1,
        totalSteps: 3,
        title: 'Place Prism on Outline',
        action: 'Drag the equilateral glass prism onto the dashed triangle on the white sheet.',
        progressPct: 15,
      });
      return;
    }
    if (loggedCount < 5) {
      lab.setBeaconTarget(null);
      guide.updateQuest({
        stepNumber: 2,
        totalSteps: 3,
        title: `Log Readings (${loggedCount}/5)`,
        action: 'Sweep incidence angle i (35° to 60°) and click Log (i, δ) to trace the U-curve.',
        progressPct: 25 + loggedCount * 14,
      });
      return;
    }
    guide.updateQuest({
      stepNumber: 3,
      totalSteps: 3,
      title: 'Minimum Deviation Mapped!',
      action: `Lowest δ ≈ ${formatFixed(minDevSeen, 1)}°. Open Tab 4 to view the i-δ curve and verify n!`,
      tone: 'success',
      progressPct: 100,
    });
  };

  lab.onHover((_id, lbl) => guide.setHoverLabel(lbl));
  lab.onTick(() => {
    updateRays();
    updateQuest();
    rI.textContent = formatFixed(incidenceDeg, 1);
    rIsl.textContent = String(incidenceDeg);
    rCnt.textContent = `${loggedCount}/5`;
  });

  incInput.addEventListener('input', () => {
    incidenceDeg = Number(incInput.value);
    ctx.onStepComplete('set-angle');
  });

  root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => lab.focusCamera(btn.dataset['cam'] === 'side' ? CAM_SIDE : CAM_TOP));
  });

  root.querySelector('[data-act="log"]')?.addEventListener('click', () => {
    if (!prismPlaced) {
      guide.showToast('Place the prism onto its outline first!', 'warning');
      return;
    }
    const res = solvePrism(incidenceDeg);
    if (res.tir) {
      guide.showToast('Cannot log TIR ray! Increase i above 32°.', 'danger');
      return;
    }
    const noisyD = snapToLeastCount(res.deltaDeg + randomGaussian(rng, 0, 0.25), 0.5);
    const obsE = snapToLeastCount(noisyD + A - incidenceDeg, 0.5);
    if (noisyD < minDevSeen) minDevSeen = noisyD;
    ctx.onLogRow('prism-readings', {
      incidenceDeg: Number(formatFixed(incidenceDeg, 1)),
      deviationDeg: Number(formatFixed(noisyD, 1)),
      emergenceDeg: Number(formatFixed(obsE, 1)),
    });
    loggedCount += 1;
    if (loggedCount >= 5) {
      ctx.onStepComplete('log-curve');
      ctx.onStepComplete('find-dm');
    }
    guide.showToast(`Logged #${loggedCount}: i=${incidenceDeg}°, δ=${formatFixed(noisyD, 1)}°`, 'success');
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
      trueN = Number((1.49 + rng() * 0.14).toFixed(3));
      prismPlaced = false;
      prismGroup.position.copy(POS_PRISM_REST);
      incidenceDeg = 42;
      incInput.value = '42';
      loggedCount = 0;
      minDevSeen = Infinity;
      tirWarned = false;
      ctx.onClearFault();
      lab.focusCamera(CAM_TOP);
      guide.showToast('New randomized glass prism loaded!', 'info');
    },
  };
}
