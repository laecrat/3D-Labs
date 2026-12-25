import {
  SUBJECT_META,
  type AnyPractical,
  type SubjectKey,
} from '../types/practical';
import {
  exportProgressJson,
  getPracticalProgress,
  importProgressJson,
  resetAllProgress,
} from '../core/storage';
import { escapeHtml } from '../core/validation';
import { renderProgressBadge } from './components/progressBadge';

export function renderHomeView(allPracticals: AnyPractical[], onDataChange: () => void): HTMLElement {
  const wrap = document.createElement('div');

  const totalCount = allPracticals.length;
  const completedCount = allPracticals.filter(
    (p) => getPracticalProgress(p.id).status === 'completed'
  ).length;
  const inProgressCount = allPracticals.filter(
    (p) => getPracticalProgress(p.id).status === 'in-progress'
  ).length;
  const pilotCount = allPracticals.filter((p) => p.isPilot).length;

  const hero = document.createElement('section');
  hero.className = 'hero';
  hero.innerHTML = `
    <div>
      <div class="subject-chip" style="margin-bottom:12px;">CBSE Class 12 · Static Virtual Lab</div>
      <h1>Practice Physics, Chemistry &amp; Biology practicals before exam day.</h1>
      <p>
        Built around the 5-part CBSE lab record structure — Aim &amp; Precautions, Theory &amp; Formulas,
        Interactive Lab bench, Observations &amp; Graphs, and Viva Voce with common mistakes.
        Runs locally and offline on GitHub Pages with zero backend.
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:10px;">
        <a class="btn btn-primary" href="#/catalog">Browse All Practicals</a>
        <a class="btn btn-ghost" href="#/catalog">View All Subjects</a>
      </div>
    </div>
    <div class="hero-stats">
      <div class="stat-tile">
        <div class="stat-value">${totalCount}</div>
        <div class="stat-label">Catalog entries loaded</div>
      </div>
      <div class="stat-tile">
        <div class="stat-value">${pilotCount}</div>
        <div class="stat-label">Pilot practicals ready</div>
      </div>
      <div class="stat-tile">
        <div class="stat-value">${inProgressCount}</div>
        <div class="stat-label">In progress</div>
      </div>
      <div class="stat-tile">
        <div class="stat-value">${completedCount}</div>
        <div class="stat-label">Completed</div>
      </div>
    </div>
  `;
  wrap.append(hero);

  // Subject cards
  const subjHeading = document.createElement('div');
  subjHeading.className = 'section-heading';
  subjHeading.innerHTML = `<h2>Subjects</h2><a href="#/catalog" class="btn btn-sm btn-ghost">View all</a>`;
  wrap.append(subjHeading);

  const subjGrid = document.createElement('div');
  subjGrid.className = 'grid-3';

  (['physics', 'chemistry', 'biology'] as SubjectKey[]).forEach((subj) => {
    const meta = SUBJECT_META[subj];
    const items = allPracticals.filter((p) => p.subject === subj);
    const done = items.filter((p) => getPracticalProgress(p.id).status === 'completed').length;
    const pct = items.length === 0 ? 0 : Math.round((done / items.length) * 100);

    const card = document.createElement('a');
    card.href = `#/${subj}`;
    card.className = `card card-interactive subject-${subj}`;
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.gap = '10px';
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="subject-chip">${meta.name} (${meta.code})</span>
        <span class="mono" style="font-size:0.8rem;color:var(--text-soft);">30 marks</span>
      </div>
      <p style="margin:0;color:var(--text-muted);font-size:0.88rem;flex:1;">${escapeHtml(meta.tagline)}</p>
      <div>
        <div style="display:flex;justify-content:space-between;font-size:0.78rem;color:var(--text-soft);margin-bottom:5px;">
          <span>${done}/${items.length} completed</span>
          <span>${pct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
    subjGrid.append(card);
  });
  wrap.append(subjGrid);

  // Pilot practicals section
  const pilots = allPracticals.filter((p) => p.isPilot);
  if (pilots.length > 0) {
    const pHeading = document.createElement('div');
    pHeading.className = 'section-heading';
    pHeading.innerHTML = `<h2>Featured Pilot Practicals</h2><a href="#/catalog" class="btn btn-sm btn-ghost">View catalog →</a>`;
    wrap.append(pHeading);

    const pGrid = document.createElement('div');
    pGrid.className = 'grid-3';
    for (const p of pilots) {
      const prog = getPracticalProgress(p.id);
      const meta = SUBJECT_META[p.subject];
      const card = document.createElement('a');
      card.href = `#/${p.subject}/${encodeURIComponent(p.id)}/${prog.lastTab}`;
      card.className = `card card-interactive subject-${p.subject}`;
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.gap = '10px';
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <span class="subject-chip">${meta.name}</span>
          ${renderProgressBadge(prog.status)}
        </div>
        <h3 style="margin:0;font-size:1rem;line-height:1.3;">${escapeHtml(p.shortTitle)}</h3>
        <p style="margin:0;font-size:0.84rem;color:var(--text-muted);flex:1;">${escapeHtml(p.section)} · ~${p.estimatedMinutes} min · ${p.viva.length} viva Qs</p>
      `;
      pGrid.append(card);
    }
    wrap.append(pGrid);
  }

  // Backup / Reset controls
  const backupCard = document.createElement('section');
  backupCard.className = 'card';
  backupCard.style.marginTop = '26px';
  backupCard.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;align-items:flex-start;gap:12px;">
      <div style="flex:1 1 280px;">
        <h3 style="margin:0 0 2px;font-size:0.98rem;">Local Progress Backup</h3>
        <p style="margin:0;font-size:0.84rem;color:var(--text-muted);">Saved in this browser under <span class="mono">cbse-lab:v1:progress</span>.</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button type="button" class="btn btn-sm" data-action="export">Export JSON</button>
        <label class="btn btn-sm" style="cursor:pointer;">
          Import JSON
          <input type="file" accept="application/json,.json" data-action="import" hidden />
        </label>
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="reset">Reset All</button>
      </div>
    </div>
    <div data-role="backup-msg" style="margin-top:8px;font-size:0.84rem;color:var(--text-muted);"></div>
  `;

  const msgEl = backupCard.querySelector<HTMLElement>('[data-role="backup-msg"]');
  backupCard.querySelector<HTMLButtonElement>('[data-action="export"]')?.addEventListener('click', () => {
    const blob = new Blob([exportProgressJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cbse-virtual-lab-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    if (msgEl) msgEl.textContent = 'Exported progress backup JSON.';
  });

  backupCard.querySelector<HTMLInputElement>('[data-action="import"]')?.addEventListener('change', (ev) => {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    void file.text().then((txt) => {
      const result = importProgressJson(txt);
      if (msgEl) msgEl.textContent = result.message;
      if (result.ok) onDataChange();
    });
  });

  backupCard.querySelector<HTMLButtonElement>('[data-action="reset"]')?.addEventListener('click', () => {
    if (window.confirm('Reset all saved lab progress and viva scores? This cannot be undone.')) {
      resetAllProgress();
      onDataChange();
    }
  });

  wrap.append(backupCard);
  return wrap;
}
