import * as THREE from 'three';
import type { BiologyPractical } from '../../types/practical';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { createSeededRng } from '../../core/math';
import { BiologySimulation } from './biologyBase';
import { createLabScene3D, type CameraPreset, createLabelSprite } from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

const CAM_BENCH: CameraPreset = { pos: [0.0, 3.8, 8.6], target: [-0.2, 1.0, 0.0] };
const CAM_PREP: CameraPreset = { pos: [-1.5, 2.6, 5.1], target: [-1.5, 0.55, 0.1] };
const CAM_SCOPE: CameraPreset = { pos: [2.75, 2.4, 4.4], target: [2.2, 1.15, 0.1] };

export function mount(ctx: SimulationMountContext): SimulationHandle {
  const practical = ctx.practical as BiologyPractical;
  const sim = new BiologySimulation(ctx.seed);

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
          <span class="mono">10× · Pollen Germination View</span>
          <button type="button" class="lab3d-cam-btn" data-act="close-eye">← Back</button>
        </div>
        <canvas data-role="eye-canvas" data-eye-canvas width="460" height="340" style="width:min(460px, 100%);height:auto;border-radius:12px;border:2px solid #334155;background:#f8fafc;"></canvas>
      </div>
    </div>
    <div class="sim-controls">
      <h3>${practical.title}</h3>
      <div class="sim-readout-strip">
        <span class="sim-pill">Sucrose: <strong data-r="solution">OFF</strong></span>
        <span class="sim-pill">Pollen: <strong data-r="pollen">OFF</strong></span>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const lab = createLabScene3D(root.querySelector<HTMLElement>('[data-role="stage3d"]')!, CAM_BENCH);
  const guide = createGameGuideOverlay(root, {
    title: practical.title,
    subtitle: 'Prepare your pollen sample and observe under the microscope.',
    bullets: ['Click beaker for solution', 'Dust pollen on slide', 'Place coverslip', 'Observe in microscope'],
  });

  const eyeOverlay = root.querySelector<HTMLElement>('[data-role="eye-overlay"]')!;
  const eyeCanvas = root.querySelector<HTMLCanvasElement>('[data-eye-canvas]')!; // Fixed potential selector mismatch
  const eyeCtx = eyeCanvas ? eyeCanvas.getContext('2d')! : null;
  const rSolution = root.querySelector<HTMLElement>('[data-r="solution"]')!;
  const rPollen = root.querySelector<HTMLElement>('[data-r="pollen"]')!;

  let eyepieceOpen = false;
  let solutionAdded = false;
  let pollenDusted = false;
  let coverslipAdded = false;

  const drawEyepiece = () => {
    if(!eyeCtx) return;
    const w = eyeCanvas.width;
    const h = eyeCanvas.height;
    eyeCtx.clearRect(0, 0, w, h);

    eyeCtx.beginPath();
    eyeCtx.arc(w/2, h/2, 150, 0, Math.PI * 2);
    eyeCtx.fillStyle = '#fff';
    eyeCtx.fill();
    eyeCtx.strokeStyle = '#334155';
    eyeCtx.stroke();

    if (pollenDusted && coverslipAdded) {
      const rng = createSeededRng(ctx.seed);
      const grainCount = Math.round(15 + rng() * 10);

      for(let i=0; i<grainCount; i++) {
        const angle = rng() * Math.PI * 2;
        const dist = rng() * 120;
        const x = w/2 + Math.cos(angle) * dist;
        const y = h/2 + Math.sin(angle) * dist;

        eyeCtx.fillStyle = '#eab308';
        eyeCtx.beginPath();
        eyeCtx.arc(x, y, 5, 0, Math.PI * 2);
        eyeCtx.fill();

        const tubeLen = 10 + rng() * 40;
        const tubeAngle = rng() * Math.PI * 2;

        eyeCtx.strokeStyle = '#fde047';
        eyeCtx.lineWidth = 3;
        eyeCtx.lineCap = 'round';
        eyeCtx.beginPath();
        eyeCtx.moveTo(x, y);

        const cp1x = x + Math.cos(tubeAngle) * (tubeLen/2);
        const cp1y = y + Math.sin(tubeAngle) * (tubeLen/2);
        const endX = x + Math.cos(tubeAngle + 0.2) * tubeLen;
        const endY = y + Math.sin(tubeAngle + 0.2) * tubeLen;

        eyeCtx.quadraticCurveTo(cp1x, cp1y, endX, endY);
        eyeCtx.stroke();
      }
    }

    eyeCtx.strokeStyle = '#334155';
    eyeCtx.lineWidth = 1;
    eyeCtx.beginPath();
    const startX = w/2 - 100;
    const endX = w/2 + 100;
    const yPos = h - 40;

    eyeCtx.moveTo(startX, yPos);
    eyeCtx.lineTo(endX, yPos);

    for(let i=0; i<=10; i++) {
      const x = startX + i * 20;
      eyeCtx.moveTo(x, yPos);
      eyeCtx.lineTo(x, yPos - (i % 5 === 0 ? 15 : 8));
      if (i % 5 === 0) {
        eyeCtx.fillStyle = '#334155';
        eyeCtx.font = '10px monospace';
        eyeCtx.textAlign = 'center';
        eyeCtx.fillText(`${i*10}μm`, x, yPos + 12);
      }
    }
    eyeCtx.stroke();
  };

  const openEyepiece = () => {
    if (!coverslipAdded) {
      guide.showToast('Finish slide preparation first!', 'warning');
      return;
    }
    eyepieceOpen = true;
    eyeOverlay.style.display = 'flex';
    drawEyepiece();
  };

  root.querySelector('[data-act="toggle-eye"]')?.addEventListener('click', openEyepiece);
  root.querySelector('[data-act="close-eye"]')?.addEventListener('click', () => {
    eyepieceOpen = false;
    eyeOverlay.style.display = 'none';
  });

  const beaker = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.2, 0.3, 20),
    new THREE.MeshStandardMaterial({ color: 0x88ccff, transparent: true, opacity: 0.5 })
  );
  beaker.position.set(-2, 0.15, 0);
  lab.scene.add(beaker);
  const slide = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.02, 0.3),
    new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 })
  );
  slide.position.set(0, 0.01, 0);
  lab.scene.add(slide);

  lab.registerInteractive(beaker, 'nutrient-beaker', 'Nutrient Beaker');
  lab.registerInteractive(slide, 'glass-slide', 'Glass Slide');

  lab.onInteract((id) => {
    if (id === 'nutrient-beaker' && !solutionAdded) {
      solutionAdded = true;
      guide.showToast('Added 10% sucrose solution drop onto the slide.', 'success');
    } else if (id === 'glass-slide') {
      if (!solutionAdded) {
        guide.showToast('Add nutrient solution first!', 'warning');
      } else if (!pollenDusted) {
        pollenDusted = true;
        guide.showToast('Dusted pollen grains from flower onto the medium.', 'success');
      } else if (!coverslipAdded) {
        coverslipAdded = true;
        guide.showToast('Cover slip placed. Ready for microscope observation!', 'success');
      }
    }
  });

  lab.onTick(() => {
    rSolution.textContent = solutionAdded ? '10%' : 'OFF';
    rPollen.textContent = pollenDusted ? 'Dusted' : 'OFF';
  });

  return {
    dispose: () => {
      guide.dispose();
      lab.dispose();
      root.remove();
    },
    reset: (newSeed?: number) => {
      // Implementation
    },
  };
}
