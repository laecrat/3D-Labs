import type { AnyPractical } from '../../types/practical';
import type { PracticalProgress } from '../../types/progress';
import { escapeHtml } from '../../core/validation';
import { getPracticalProgress, saveObservationRows, updatePracticalProgress } from '../../core/storage';
import { loadSimulation, type SimulationHandle } from '../../sims/registry';

export interface LabTabResult {
  element: HTMLElement;
  dispose: () => void;
}

export function renderLabTab(
  practical: AnyPractical,
  progress: PracticalProgress,
  onProgressUpdate: (next: PracticalProgress) => void
): LabTabResult {
  const wrap = document.createElement('div');
  wrap.className = 'tab-panel';

  const shell = document.createElement('div');
  shell.className = 'lab-shell';

  const benchCard = document.createElement('section');
  benchCard.className = 'card';
  const benchHeader = document.createElement('div');
  benchHeader.style.display = 'flex';
  benchHeader.style.justifyContent = 'space-between';
  benchHeader.style.alignItems = 'center';
  benchHeader.style.gap = '10px';
  benchHeader.style.marginBottom = '12px';
  benchHeader.innerHTML = `
    <div>
      <h2 style="margin:0;font-size:1.06rem;">Interactive Virtual Bench</h2>
      <div style="font-size:0.8rem;color:var(--text-soft);">Engine: <span class="mono">${escapeHtml(practical.simulation.engineId)}</span> · Renderer: ${escapeHtml(practical.simulation.renderer)}</div>
    </div>
  `;

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn btn-sm';
  resetBtn.textContent = 'Reset bench';
  benchHeader.append(resetBtn);

  const stage = document.createElement('div');
  stage.className = 'lab-stage';
  benchCard.append(benchHeader, stage);

  const faultBox = document.createElement('div');
  faultBox.style.marginTop = '12px';
  faultBox.style.display = 'none';
  benchCard.append(faultBox);

  // Side checklist panel
  const stepsCard = document.createElement('aside');
  stepsCard.className = 'card';
  stepsCard.innerHTML = `<h3 style="margin:0 0 10px;font-size:0.98rem;">Guided Lab Steps</h3>`;

  const completedSet = new Set(progress.labState?.completedStepIds ?? []);
  const stepList = document.createElement('ul');
  stepList.className = 'step-list';
  const stepCheckboxes = new Map<string, HTMLInputElement>();

  for (const step of practical.simulation.guidedSteps) {
    const li = document.createElement('li');
    li.className = 'step-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = completedSet.has(step.id);
    cb.setAttribute('aria-label', step.instruction);
    stepCheckboxes.set(step.id, cb);
    cb.addEventListener('change', () => {
      if (cb.checked) completedSet.add(step.id);
      else completedSet.delete(step.id);
      const updated = updatePracticalProgress(practical.id, (cur) => ({
        ...cur,
        labState: {
          seed: cur.labState?.seed ?? practical.simulation.defaultSeed,
          completedStepIds: [...completedSet],
          triggeredMistakeIds: cur.labState?.triggeredMistakeIds ?? [],
          bestRunSummary: cur.labState?.bestRunSummary,
          completedAt:
            completedSet.size === practical.simulation.guidedSteps.length
              ? new Date().toISOString()
              : cur.labState?.completedAt,
        },
      }));
      onProgressUpdate(updated);
    });

    const textWrap = document.createElement('div');
    textWrap.innerHTML = `<div>${escapeHtml(step.instruction)}</div>${step.hint ? `<div style="font-size:0.78rem;color:var(--text-soft);margin-top:2px;">Hint: ${escapeHtml(step.hint)}</div>` : ''}`;
    li.append(cb, textWrap);
    stepList.append(li);
  }
  stepsCard.append(stepList);

  shell.append(benchCard, stepsCard);
  wrap.append(shell);

  let activeHandle: SimulationHandle | null = null;
  let disposed = false;

  const seed = progress.labState?.seed ?? practical.simulation.defaultSeed;

  void loadSimulation(practical.simulation.engineId).then((loader) => {
    if (disposed) return;
    if (!loader) {
      resetBtn.disabled = true;
      stage.innerHTML = `
        <div style="max-width:440px;">
          <div class="subject-chip" style="margin-bottom:10px;">Phase 2 Simulation Pending</div>
          <h3 style="margin:0 0 8px;font-size:1.08rem;">${escapeHtml(practical.shortTitle)} Bench Ready</h3>
          <p style="margin:0 0 12px;color:var(--text-muted);font-size:0.9rem;">
            The procedural <span class="mono">${escapeHtml(practical.simulation.renderer)}</span> engine
            (<span class="mono">${escapeHtml(practical.simulation.engineId)}</span>) is registered in the blueprint and will mount inside this canvas container in Phase 2.
          </p>
          <p style="margin:0;font-size:0.82rem;color:var(--text-soft);">
            Meanwhile, you can walk through the guided steps on the right, enter observations manually in Tab 4, and practice the viva questions in Tab 5.
          </p>
        </div>
      `;
      return;
    }

    stage.innerHTML = '';
    stage.style.padding = '0';
    stage.style.borderStyle = 'solid';
    stage.style.display = 'block';
    stage.style.textAlign = 'left';

    void loader()
      .then((mod) => {
        if (disposed) return;
        activeHandle = mod.mount({
          container: stage,
          practical,
          progress: getPracticalProgress(practical.id),
          seed,
          onLogRow: (tableId, row) => {
            const fresh = getPracticalProgress(practical.id);
            const existing = fresh.observations?.tables[tableId] ?? [];
            const next = saveObservationRows(practical.id, tableId, [...existing, row]);
            onProgressUpdate(next);
          },
          onReplaceRows: (tableId, rows) => {
            const next = saveObservationRows(practical.id, tableId, rows);
            onProgressUpdate(next);
          },
          onStepComplete: (stepId) => {
            completedSet.add(stepId);
            const cb = stepCheckboxes.get(stepId);
            if (cb) cb.checked = true;
            const updated = updatePracticalProgress(practical.id, (cur) => ({
              ...cur,
              labState: {
                seed: cur.labState?.seed ?? seed,
                completedStepIds: [...completedSet],
                triggeredMistakeIds: cur.labState?.triggeredMistakeIds ?? [],
                bestRunSummary: cur.labState?.bestRunSummary,
                completedAt:
                  completedSet.size === practical.simulation.guidedSteps.length
                    ? new Date().toISOString()
                    : cur.labState?.completedAt,
              },
            }));
            onProgressUpdate(updated);
          },
          onFaultTrigger: (mistakeId, message) => {
            faultBox.style.display = 'block';
            faultBox.className = 'callout callout-danger';
            faultBox.innerHTML = `<strong>Lab Fault Detected:</strong> ${escapeHtml(message)} <span style="color:var(--text-soft);">(See Tab 5: Viva &amp; Mistakes)</span>`;
            const updated = updatePracticalProgress(practical.id, (cur) => {
              const existing = new Set(cur.labState?.triggeredMistakeIds ?? []);
              existing.add(mistakeId);
              return {
                ...cur,
                labState: {
                  seed: cur.labState?.seed ?? seed,
                  completedStepIds: [...completedSet],
                  triggeredMistakeIds: [...existing],
                  bestRunSummary: cur.labState?.bestRunSummary,
                  completedAt: cur.labState?.completedAt,
                },
              };
            });
            onProgressUpdate(updated);
          },
          onClearFault: () => {
            faultBox.style.display = 'none';
          },
        });
      })
      .catch((err: unknown) => {
        if (disposed) return;
        const msg = err instanceof Error ? err.message : String(err);
        faultBox.style.display = 'block';
        faultBox.className = 'callout callout-danger';
        faultBox.innerHTML = `<strong>Failed to load simulation:</strong> ${escapeHtml(msg)}`;
      });
  });

  resetBtn.addEventListener('click', () => {
    faultBox.style.display = 'none';
    activeHandle?.reset(Math.floor(Math.random() * 100000));
  });

  return {
    element: wrap,
    dispose: () => {
      disposed = true;
      activeHandle?.dispose();
      activeHandle = null;
    },
  };
}
