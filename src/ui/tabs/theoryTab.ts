import type { AnyPractical } from '../../types/practical';
import { escapeHtml } from '../../core/validation';

export function renderTheoryTab(practical: AnyPractical): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'tab-panel';

  const summaryCard = document.createElement('section');
  summaryCard.className = 'card';
  summaryCard.innerHTML = `
    <h2 style="margin:0 0 10px;font-size:1.08rem;">Principle &amp; Theory</h2>
    <p style="margin:0;white-space:pre-line;">${escapeHtml(practical.theory.summary)}</p>
  `;
  wrap.append(summaryCard);

  if (practical.theory.keyConcepts.length > 0) {
    const conceptsCard = document.createElement('section');
    conceptsCard.className = 'card';
    conceptsCard.innerHTML = `
      <h2 style="margin:0 0 12px;font-size:1.08rem;">Key Concepts</h2>
      <div class="grid-2">
        ${practical.theory.keyConcepts
          .map(
            (c) => `
          <div class="formula-card">
            <strong>${escapeHtml(c.term)}</strong>
            <p style="margin:4px 0 0;font-size:0.88rem;color:var(--text-muted);">${escapeHtml(c.definition)}</p>
          </div>`
          )
          .join('')}
      </div>
    `;
    wrap.append(conceptsCard);
  }

  if (practical.theory.formulas.length > 0) {
    const fCard = document.createElement('section');
    fCard.className = 'card';
    fCard.innerHTML = `
      <h2 style="margin:0 0 12px;font-size:1.08rem;">Standard Formulas &amp; SI Units</h2>
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${practical.theory.formulas
          .map(
            (f) => `
          <div class="formula-card">
            <div style="font-size:0.82rem;color:var(--text-soft);font-weight:600;">${escapeHtml(f.label)}</div>
            <div class="formula-expr">${escapeHtml(f.expression)}</div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Symbol</th><th>Meaning</th><th>SI / Lab Unit</th></tr></thead>
                <tbody>
                  ${f.variables
                    .map(
                      (v) =>
                        `<tr><td class="mono"><strong>${escapeHtml(v.symbol)}</strong></td><td>${escapeHtml(v.meaning)}</td><td class="mono">${escapeHtml(v.unit)}</td></tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;
    wrap.append(fCard);
  }

  // Subject-specific reference panels
  if (practical.subject === 'physics') {
    const ext = practical.physicsExtension;
    const extra = document.createElement('section');
    extra.className = 'card';
    extra.innerHTML = `
      <h2 style="margin:0 0 10px;font-size:1.08rem;">Instrument Specifications &amp; Least Counts</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Instrument</th><th>Range</th><th>Least Count</th><th>Unit</th></tr></thead>
          <tbody>
            ${ext.instruments
              .map(
                (i) =>
                  `<tr><td><strong>${escapeHtml(i.name)}</strong></td><td class="mono">${i.range[0]} – ${i.range[1]}</td><td class="mono">${i.leastCount}</td><td class="mono">${escapeHtml(i.unit)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
      ${ext.signConvention ? `<p class="callout" style="margin:12px 0 0;"><strong>Sign Convention:</strong> ${escapeHtml(ext.signConvention)}</p>` : ''}
      ${ext.graphTarget ? `<p class="callout" style="margin:12px 0 0;"><strong>Graph Interpretation:</strong> ${escapeHtml(ext.graphTarget)}</p>` : ''}
    `;
    wrap.append(extra);
  }

  if (practical.subject === 'chemistry') {
    const ext = practical.chemistryExtension;
    const extra = document.createElement('section');
    extra.className = 'card';
    extra.innerHTML = `
      <h2 style="margin:0 0 10px;font-size:1.08rem;">Balanced Chemical Equations</h2>
      <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px;">
        ${ext.equations
          .map(
            (eq) => `
          <div class="formula-card">
            <div style="font-size:0.78rem;color:var(--text-soft);font-weight:600;">${escapeHtml(eq.type)} — Molecular</div>
            <div class="mono" style="margin:4px 0 0;font-size:0.9rem;">${escapeHtml(eq.molecular)}</div>
            ${eq.ionic ? `<div style="font-size:0.78rem;color:var(--text-soft);font-weight:600;margin-top:8px;">Ionic</div><div class="mono" style="font-size:0.9rem;">${escapeHtml(eq.ionic)}</div>` : ''}
          </div>`
          )
          .join('')}
      </div>
      <h3 style="margin:0 0 8px;font-size:0.98rem;">Reagents &amp; Molar Masses</h3>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Reagent</th><th>Formula</th><th>Molar Mass (g mol⁻¹)</th><th>Role</th></tr></thead>
          <tbody>
            ${ext.reagents
              .map(
                (r) =>
                  `<tr><td><strong>${escapeHtml(r.name)}</strong></td><td class="mono">${escapeHtml(r.formula)}</td><td class="mono">${r.molarMassGPerMol ?? '—'}</td><td>${escapeHtml(r.role)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    wrap.append(extra);
  }

  if (practical.subject === 'biology') {
    const ext = practical.biologyExtension;
    const extra = document.createElement('section');
    extra.className = 'card';
    extra.innerHTML = `
      <h2 style="margin:0 0 8px;font-size:1.08rem;">Specimen &amp; Diagnostic Stages</h2>
      <p style="margin:0 0 12px;color:var(--text-muted);font-size:0.9rem;">
        <strong>${escapeHtml(ext.specimen.commonName)}</strong>
        ${ext.specimen.scientificName ? ` (<em>${escapeHtml(ext.specimen.scientificName)}</em>)` : ''}
        ${ext.specimen.tissueOrPart ? ` — ${escapeHtml(ext.specimen.tissueOrPart)}` : ''}
      </p>
      <div class="grid-2">
        ${ext.diagnosticStages
          .map(
            (st) => `
          <div class="formula-card">
            <strong>${escapeHtml(st.label)}</strong>
            <ul class="clean-list" style="margin-top:6px;font-size:0.86rem;color:var(--text-muted);">
              ${st.keyFeatures.map((kf) => `<li>${escapeHtml(kf)}</li>`).join('')}
            </ul>
          </div>`
          )
          .join('')}
      </div>
    `;
    wrap.append(extra);
  }

  return wrap;
}
