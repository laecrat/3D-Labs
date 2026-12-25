import type { AnyPractical } from '../../types/practical';
import { escapeHtml } from '../../core/validation';

export function renderAimTab(practical: AnyPractical): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'tab-panel';

  const aimCard = document.createElement('section');
  aimCard.className = 'card';
  aimCard.innerHTML = `
    <h2 style="margin:0 0 8px;font-size:1.08rem;">Aim</h2>
    <p style="margin:0;font-size:0.98rem;">${escapeHtml(practical.aim)}</p>
    <p style="margin:10px 0 0;font-size:0.82rem;color:var(--text-soft);">Syllabus ref: ${escapeHtml(practical.syllabusRef)}</p>
  `;
  wrap.append(aimCard);

  const apparatusCard = document.createElement('section');
  apparatusCard.className = 'card';
  const rows = practical.apparatus
    .map(
      (item) => `
      <tr>
        <td><strong>${escapeHtml(item.name)}</strong></td>
        <td>${escapeHtml(item.spec ?? 'Standard lab grade')}</td>
        <td class="mono">${item.quantity ?? 1}</td>
      </tr>`
    )
    .join('');

  apparatusCard.innerHTML = `
    <h2 style="margin:0 0 12px;font-size:1.08rem;">Apparatus & Materials</h2>
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr><th>Item</th><th>Specification / Range / Least Count</th><th>Qty</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
  wrap.append(apparatusCard);

  if (practical.safetyNotes && practical.safetyNotes.length > 0) {
    const safety = document.createElement('section');
    safety.className = 'callout callout-warning';
    safety.innerHTML = `
      <strong style="display:block;margin-bottom:6px;">Lab Safety Notes</strong>
      <ul class="clean-list">
        ${practical.safetyNotes.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
      </ul>
    `;
    wrap.append(safety);
  }

  const precCard = document.createElement('section');
  precCard.className = 'card';
  precCard.innerHTML = `
    <h2 style="margin:0 0 12px;font-size:1.08rem;">Precautions (What &amp; Why)</h2>
    <ol class="clean-list">
      ${practical.precautions
        .map(
          (p) =>
            `<li><strong>${escapeHtml(p.text)}</strong><br/><span style="color:var(--text-muted);font-size:0.88rem;">Why: ${escapeHtml(p.reason)}</span></li>`
        )
        .join('')}
    </ol>
  `;
  wrap.append(precCard);

  return wrap;
}
