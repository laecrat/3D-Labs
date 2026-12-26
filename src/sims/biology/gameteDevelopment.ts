import type { BiologyPractical } from '../../types/practical';
import type { SimulationHandle, SimulationMountContext } from '../registry';
import { createSeededRng } from '../../core/math';
import { createLabScene3D, type CameraPreset } from '../shared/labScene3D';
import { createGameGuideOverlay } from '../shared/gameGuide';
import { attachFullscreenToggle } from '../shared/fullscreen';

type Specimen = 'testis' | 'ovary';

const TESTIS_STAGES = [
  { id: 'spermatogonium', label: 'Spermatogonium' },
  { id: 'primary-spermatocyte', label: 'Primary Spermatocyte' },
  { id: 'secondary-spermatocyte', label: 'Secondary Spermatocyte' },
  { id: 'spermatid', label: 'Spermatid' },
  { id: 'spermatozoa', label: 'Spermatozoa' },
];
const OVARY_STAGES = [
  { id: 'oogonium', label: 'Oogonium' },
  { id: 'primary-oocyte', label: 'Primary Oocyte' },
  { id: 'secondary-oocyte', label: 'Secondary Oocyte' },
  { id: 'ovum', label: 'Ovum' },
];

interface Cell { id: number; x: number; y: number; w: number; h: number; stage: string; classified?: string; }

export function mount(ctx: SimulationMountContext): SimulationHandle {
  const practical = ctx.practical as BiologyPractical;
  const seed = ctx.seed;
  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="lab3d-stage" data-role="stage3d">
      <div class="lab3d-camera-bar">
        <button type="button" class="lab3d-cam-btn sim-fs-btn" data-act="fullscreen">Full Screen</button>
      </div>
    </div>
    <div class="sim-controls">
      <h3>${practical.title}</h3>
      <div class="sim-readout-strip">
        <span class="sim-pill">Specimen: <strong data-r="spec">Testis</strong></span>
        <span class="sim-pill">Tallied: <strong data-r="tot">0</strong></span>
      </div>
      <div class="sim-focus-bar">
        <select class="filter-select" data-ctrl="spec">
          <option value="testis" selected>T.S. of Testis</option>
          <option value="ovary">T.S. of Ovary</option>
        </select>
        <button type="button" class="btn btn-sm btn-primary" data-act="open-eye">Open Eyepiece</button>
        <button type="button" class="btn btn-sm" data-act="save">Save Tally</button>
      </div>
    </div>
    <div data-role="eye-overlay" style="display:none;position:fixed;inset:0;z-index:50;background:rgba(2,6,23,0.92);flex-direction:column;align-items:center;justify-content:center;padding:10px;gap:8px;">
      <div style="display:flex;width:100%;max-width:640px;justify-content:space-between;align-items:center;color:#f8fafc;font-size:0.82rem;">
        <span class="mono" data-r="eye-hud">45x · Click a cell to classify</span>
        <button type="button" class="lab3d-cam-btn" data-act="close-eye">Back</button>
      </div>
      <canvas data-role="eye-canvas" width="520" height="380" style="width:min(520px,100%);height:auto;border-radius:12px;border:2px solid #334155;cursor:crosshair;touch-action:none;"></canvas>
      <div class="sim-classify-bar" data-role="classify-bar" style="display:none;border-radius:8px;max-width:640px;width:100%;justify-content:center;flex-wrap:wrap;gap:6px;">
        <strong style="margin-right:4px;">Stage?</strong>
        <span data-role="stage-btns"></span>
        <button type="button" class="btn btn-sm btn-ghost" data-act="cancel-pick">x</button>
      </div>
    </div>
  `;
  ctx.container.append(root);

  const stage3d = root.querySelector<HTMLElement>('[data-role="stage3d"]')!;
  const lab = createLabScene3D(stage3d, { pos: [0, 3, 6], target: [0, 0, 0] } as CameraPreset);
  const guide = createGameGuideOverlay(stage3d, {
    title: practical.title,
    subtitle: 'Spot and classify gamete development stages under the microscope.',
    bullets: ['Select specimen (testis/ovary)', 'Open eyepiece', 'Click a cell, pick its stage', 'Save tally'],
  });
  const fsBtn = root.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')!;
  attachFullscreenToggle(root, fsBtn);

  const eyeOverlay = root.querySelector<HTMLElement>('[data-role="eye-overlay"]')!;
  const eyeCanvas = root.querySelector<HTMLCanvasElement>('[data-role="eye-canvas"]')!;
  const eyeCtx = eyeCanvas.getContext('2d')!;
  const eyeHud = root.querySelector<HTMLElement>('[data-r="eye-hud"]')!;
  const classifyBar = root.querySelector<HTMLElement>('[data-role="classify-bar"]')!;
  const stageBtns = root.querySelector<HTMLElement>('[data-role="stage-btns"]')!;

  let specimen: Specimen = 'testis';
  let cells: Cell[] = [];
  let selectedId: number | null = null;
  let rng = createSeededRng(seed);

  const stagesFor = (s: Specimen) => (s === 'testis' ? TESTIS_STAGES : OVARY_STAGES);

  function genCells() {
    cells = [];
    const stages = stagesFor(specimen);
    const cols = 6, rows = 5;
    let id = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const stage = stages[Math.floor(rng() * stages.length)]!.id;
        cells.push({
          id: id++,
          x: (c - cols / 2 + 0.5) * 78 + (rng() - 0.5) * 8,
          y: (r - rows / 2 + 0.5) * 62 + (rng() - 0.5) * 6,
          w: 58 + rng() * 10,
          h: 46 + rng() * 8,
          stage,
        });
      }
    }
    // ensure at least one of each stage
    stages.forEach((st, i) => {
      if (!cells.some((cl) => cl.stage === st.id) && cells[i]) cells[i]!.stage = st.id;
    });
  }
  genCells();

  function drawCell(c: CanvasRenderingContext2D, cell: Cell) {
    c.save();
    c.translate(cell.x, cell.y);
    c.fillStyle = 'rgba(253,242,248,0.75)';
    c.strokeStyle = cell.classified ? '#15803d' : (selectedId === cell.id ? '#0d9488' : 'rgba(159,18,57,0.4)');
    c.lineWidth = cell.classified ? 2.4 : (selectedId === cell.id ? 3 : 1.4);
    c.beginPath();
    c.roundRect(-cell.w / 2, -cell.h / 2, cell.w, cell.h, 8);
    c.fill(); c.stroke();
    // draw a simple nucleus/shape hint
    c.fillStyle = 'rgba(136,19,55,0.55)';
    if (cell.stage.includes('sperm') || cell.stage === 'ovum') {
      c.beginPath(); c.arc(0, 0, 6, 0, Math.PI * 2); c.fill();
    } else {
      c.beginPath(); c.arc(0, 0, 10, 0, Math.PI * 2); c.fill();
    }
    if (cell.classified) {
      c.fillStyle = '#0d9488';
      c.beginPath(); c.arc(cell.w / 2 - 10, -cell.h / 2 + 10, 7, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.font = '700 8px monospace'; c.textAlign = 'center';
      c.fillText(cell.classified.slice(0, 2).toUpperCase(), cell.w / 2 - 10, -cell.h / 2 + 13);
    }
    c.restore();
  }

  function drawEye() {
    const w = eyeCanvas.width, h = eyeCanvas.height;
    eyeCtx.fillStyle = '#020617'; eyeCtx.fillRect(0, 0, w, h);
    eyeCtx.save();
    const rad = Math.min(w, h) * 0.46;
    const cx = w / 2, cy = h / 2;
    eyeCtx.beginPath(); eyeCtx.arc(cx, cy, rad, 0, Math.PI * 2); eyeCtx.clip();
    eyeCtx.fillStyle = '#f8fafc'; eyeCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    eyeCtx.translate(cx, cy);
    for (const cell of cells) drawCell(eyeCtx, cell);
    eyeCtx.restore();
    eyeCtx.strokeStyle = '#334155'; eyeCtx.lineWidth = 5;
    eyeCtx.beginPath(); eyeCtx.arc(cx, cy, rad, 0, Math.PI * 2); eyeCtx.stroke();
    const tallied = cells.filter((c) => c.classified).length;
    eyeHud.textContent = `${specimen === 'testis' ? 'Testis' : 'Ovary'} · ${tallied}/${cells.length} classified`;
  }

  const rSpec = root.querySelector<HTMLElement>('[data-r="spec"]')!;
  const rTot = root.querySelector<HTMLElement>('[data-r="tot"]')!;

  function rebuildStageBtns() {
    stageBtns.innerHTML = stagesFor(specimen).map((s) => `<button type="button" class="btn btn-sm" data-pick="${s.id}">${s.label}</button>`).join(' ');
    stageBtns.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.dataset['pick']!;
        const cell = cells.find((c) => c.id === selectedId);
        if (!cell) return;
        if (cell.classified) {
          // allow reclassify
        }
        cell.classified = chosen;
        guide.showToast(`Recorded as ${chosen}`, 'success');
        selectedId = null;
        classifyBar.style.display = 'none';
        drawEye();
        updateReadout();
      });
    });
  }
  rebuildStageBtns();

  function updateReadout() {
    rSpec.textContent = specimen === 'testis' ? 'Testis' : 'Ovary';
    rTot.textContent = String(cells.filter((c) => c.classified).length);
  }

  // click handling
  eyeCanvas.addEventListener('pointerup', (ev) => {
    const rect = eyeCanvas.getBoundingClientRect();
    const cx = ((ev.clientX - rect.left) / rect.width) * eyeCanvas.width - eyeCanvas.width / 2;
    const cy = ((ev.clientY - rect.top) / rect.height) * eyeCanvas.height - eyeCanvas.height / 2;
    const hit = cells.find((c) => Math.abs(cx - c.x) <= c.w / 2 && Math.abs(cy - c.y) <= c.h / 2);
    if (!hit) { selectedId = null; classifyBar.style.display = 'none'; return; }
    selectedId = hit.id;
    classifyBar.style.display = 'flex';
    drawEye();
  });

  root.querySelector('[data-act="cancel-pick"]')?.addEventListener('click', () => {
    selectedId = null; classifyBar.style.display = 'none'; drawEye();
  });

  const openEye = () => { eyeOverlay.style.display = 'flex'; drawEye(); };
  const closeEye = () => { eyeOverlay.style.display = 'none'; classifyBar.style.display = 'none'; selectedId = null; };
  root.querySelector('[data-act="open-eye"]')?.addEventListener('click', openEye);
  root.querySelector('[data-act="close-eye"]')?.addEventListener('click', closeEye);

  root.querySelector<HTMLSelectElement>('[data-ctrl="spec"]')?.addEventListener('change', (e) => {
    specimen = (e.target as HTMLSelectElement).value as Specimen;
    rng = createSeededRng(seed + (specimen === 'ovary' ? 7 : 0));
    genCells();
    rebuildStageBtns();
    updateReadout();
    if (eyeOverlay.style.display === 'flex') drawEye();
    guide.showToast(`Switched to ${specimen === 'testis' ? 'T.S. of Testis' : 'T.S. of Ovary'}`, 'info');
  });

  root.querySelector('[data-act="save"]')?.addEventListener('click', () => {
    const stages = stagesFor(specimen);
    const tallied = cells.filter((c) => c.classified).length;
    if (tallied === 0) { guide.showToast('Classify cells first!', 'warning'); return; }
    const rows = stages.map((s) => ({
      stage: s.label,
      count: cells.filter((c) => c.classified === s.id).length,
    }));
    ctx.onReplaceRows('stage-tally', rows);
    ctx.onStepComplete('tally-stages');
    guide.showToast(`Saved ${tallied} cells to Tab 4!`, 'success');
  });

  // tick for readout
  lab.onTick(() => { updateReadout(); });

  return {
    dispose: () => { guide.dispose(); lab.dispose(); root.remove(); },
    reset: (newSeed?: number) => {
      const s = typeof newSeed === 'number' ? newSeed : seed;
      rng = createSeededRng(s);
      genCells();
      selectedId = null;
      classifyBar.style.display = 'none';
      updateReadout();
      if (eyeOverlay.style.display === 'flex') drawEye();
    },
  };
}
