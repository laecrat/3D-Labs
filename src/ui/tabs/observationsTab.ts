import type { AnyPractical } from '../../types/practical';
import type { ObservationRow, PracticalProgress } from '../../types/progress';
import { linearRegression, mean, type Point2D } from '../../core/math';
import { escapeHtml, formatFixed } from '../../core/validation';
import { saveObservationRows } from '../../core/storage';
import { createDataTable } from '../components/dataTable';
import { renderSvgGraph, type BarDatum } from '../components/graphCanvas';

export function renderObservationsTab(
  practical: AnyPractical,
  progress: PracticalProgress,
  onProgressUpdate: (next: PracticalProgress) => void
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'tab-panel';

  const tablesState: Record<string, ObservationRow[]> = {};
  for (const def of practical.observations.tables) {
    tablesState[def.id] = progress.observations?.tables[def.id] ?? [];
  }

  const graphCard = document.createElement('section');
  graphCard.className = 'card';

  const updateGraph = () => {
    const graphDef = practical.observations.graph;
    if (!graphDef) return;
    const primaryTable = practical.observations.tables[0];
    if (!primaryTable) return;
    const rows = tablesState[primaryTable.id] ?? [];

    let points: Point2D[] = [];
    let bars: BarDatum[] = [];

    if (graphDef.type === 'bar' || graphDef.type === 'histogram') {
      const labelCol = primaryTable.columns[0];
      const valCol = primaryTable.columns.find((c, i) => i > 0 && c.unit !== 'label' && c.unit !== 'text');
      if (labelCol && valCol) {
        bars = rows
          .filter((r) => typeof r[valCol.key] === 'number' && Number.isFinite(r[valCol.key]))
          .map((r, i) => ({
            label: String(r[labelCol.key] ?? `Row ${i + 1}`),
            value: Number(r[valCol.key]),
          }));
      }
    } else {
      const numCols = primaryTable.columns.filter((c) => c.unit !== 'label' && c.unit !== 'text');
      const xCol = numCols[0];
      const yCol = numCols[1];
      if (xCol && yCol) {
        points = rows
          .filter(
            (r) =>
              typeof r[xCol.key] === 'number' &&
              Number.isFinite(r[xCol.key]) &&
              typeof r[yCol.key] === 'number' &&
              Number.isFinite(r[yCol.key])
          )
          .map((r) => ({
            x: Number(r[xCol.key]),
            y: Number(r[yCol.key]),
          }));
      }
    }

    graphCard.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;">
        <h3 style="margin:0;font-size:1rem;">Graph Plot</h3>
        ${graphDef.referenceNote ? `<span style="font-size:0.8rem;color:var(--text-soft);">${escapeHtml(graphDef.referenceNote)}</span>` : ''}
      </div>
      ${renderSvgGraph(graphDef, points, bars)}
    `;
  };

  const calcCard = document.createElement('section');
  calcCard.className = 'card';

  const computeLiveSummary = (): string => {
    const primaryTable = practical.observations.tables[0];
    if (!primaryTable) return '';
    const rows = tablesState[primaryTable.id] ?? [];

    if (practical.id === 'phy-exp-a1-ohms-law-resistivity') {
      const pts = rows
        .filter((r) => typeof r['currentA'] === 'number' && typeof r['voltageV'] === 'number')
        .map((r) => ({ x: Number(r['currentA']), y: Number(r['voltageV']) }));
      if (pts.length >= 2) {
        const fit = linearRegression(pts, true);
        return `<strong>Live Summary:</strong> From ${pts.length} logged points, least-squares slope <strong>R = ${formatFixed(fit.slope, 2)} Ω</strong> (R² = ${formatFixed(fit.rSquared, 3)}). Divide R by measured wire length l (cm) for Ω·cm⁻¹.`;
      }
      return '<strong>Live Summary:</strong> Log or enter at least 2 (I, V) pairs to compute slope resistance R and R/l.';
    }

    if (practical.id === 'phy-exp-prism-min-deviation') {
      const devs = rows.map((r) => r['deviationDeg']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (devs.length > 0) {
        const dm = Math.min(...devs);
        const nEst = Math.sin(((60 + dm) * Math.PI) / 360) / Math.sin((60 * Math.PI) / 360);
        return `<strong>Live Summary:</strong> Minimum recorded deviation <strong>D_m = ${formatFixed(dm, 1)}°</strong> -> refractive index <strong>n = ${formatFixed(nEst, 2)}</strong>.`;
      }
      return '<strong>Live Summary:</strong> Log (i, δ) points to locate D_m and compute prism refractive index n.';
    }

    if (practical.id === 'phy-exp-concave-mirror-focal') {
      const fs = rows.map((r) => r['fCm']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (fs.length > 0) {
        return `<strong>Live Summary:</strong> Mean focal length from ${fs.length} readings: <strong>f = ${formatFixed(mean(fs), 2)} cm</strong>.`;
      }
      return '<strong>Live Summary:</strong> Log sharp (u, v) pairs to compute mean focal length f.';
    }

    if (practical.id === 'phy-exp-metre-bridge-resistivity') {
      const xs = rows.map((r) => r['xOhm']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (xs.length > 0) {
        return `<strong>Live Summary:</strong> Mean unknown resistance from ${xs.length} readings: <strong>X = ${formatFixed(mean(xs), 2)} Ω</strong>.`;
      }
      return '<strong>Live Summary:</strong> Log balanced metre bridge lengths to compute mean X.';
    }

    if (practical.id === 'phy-exp-galvanometer-half-deflection') {
      const gs = rows.map((r) => r['gOhm']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (gs.length > 0) {
        const gMean = mean(gs);
        const ks = rows
          .filter((r) => typeof r['rOhm'] === 'number' && typeof r['thetaDiv'] === 'number' && Number(r['thetaDiv']) > 0)
          .map((r) => 2.0 / ((Number(r['rOhm']) + gMean) * Number(r['thetaDiv'])));
        const kStr = ks.length > 0 ? mean(ks).toExponential(2) : '-';
        return `<strong>Live Summary:</strong> Mean <strong>G = ${formatFixed(gMean, 1)} Ω</strong> · Figure of merit <strong>k = ${kStr} A/div</strong>.`;
      }
      return '<strong>Live Summary:</strong> Log half-deflection sets to calculate G and k.';
    }

    if (practical.id === 'phy-exp-potentiometer-internal-res') {
      const rs = rows.map((r) => r['internalROhm']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (rs.length > 0) {
        return `<strong>Live Summary:</strong> Mean internal resistance: <strong>r = ${formatFixed(mean(rs), 2)} Ω</strong>.`;
      }
      return '<strong>Live Summary:</strong> Log (R, l₁, l₂) balance sets to compute mean internal resistance r.';
    }

    if (practical.id === 'phy-exp-liquid-ri-convex-lens') {
      const ns = rows.map((r) => r['nLiquid']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (ns.length > 0) {
        return `<strong>Live Summary:</strong> Calculated liquid refractive index: <strong>n = ${formatFixed(mean(ns), 2)}</strong>.`;
      }
      return '<strong>Live Summary:</strong> Log f_g and F with liquid to calculate refractive index n.';
    }

    if (practical.id === 'chem-vol-prep-oxalic-m40') {
      const row = rows[0];
      if (row && typeof row['molarityM'] === 'number') {
        return `<strong>Live Summary:</strong> Prepared standard oxalic acid molarity: <strong>${formatFixed(row['molarityM'], 4)} mol L⁻¹</strong> (target M/40 = 0.0250 M).`;
      }
      return '<strong>Live Summary:</strong> Prepare 250 mL standard M/40 oxalic acid solution (~0.788 g).';
    }

    if (practical.id === 'chem-vol-kmno4-oxalic') {
      const vols = rows
        .map((r) => {
          if (typeof r['volumeMl'] === 'number' && r['volumeMl'] > 0) return r['volumeMl'];
          if (typeof r['initialMl'] === 'number' && typeof r['finalMl'] === 'number' && r['finalMl'] > r['initialMl']) {
            return r['finalMl'] - r['initialMl'];
          }
          return NaN;
        })
        .filter((v) => Number.isFinite(v));
      if (vols.length > 0) {
        const avgV = mean(vols);
        const m1 = (2 * 0.025 * 20.0) / (5 * avgV);
        const strength = m1 * 158.04;
        return `<strong>Live Summary:</strong> Mean titre V₁ = <strong>${formatFixed(avgV, 2)} mL</strong> (${vols.length} trial${vols.length > 1 ? 's' : ''}) against M/40 oxalic acid -> M₁ = <strong>${formatFixed(m1, 4)} mol L⁻¹</strong> · Strength = <strong>${formatFixed(strength, 2)} g L⁻¹</strong>.`;
      }
      return '<strong>Live Summary:</strong> Record titration readings to calculate molarity M₁ and strength (g L⁻¹).';
    }

    if (practical.id === 'chem-vol-kmno4-mohrs-m20') {
      const vols = rows.map((r) => r['volumeMl']).filter((v): v is number => typeof v === 'number' && v > 0);
      if (vols.length > 0) {
        const avgV = mean(vols);
        const m1 = (0.05 * 20.0) / (5 * avgV);
        const strength = m1 * 158.04;
        return `<strong>Live Summary:</strong> Mean titre V₁ = <strong>${formatFixed(avgV, 2)} mL</strong> against M/20 Mohr's salt -> M₁ = <strong>${formatFixed(m1, 4)} mol L⁻¹</strong> · Strength = <strong>${formatFixed(strength, 2)} g L⁻¹</strong>.`;
      }
      return "<strong>Live Summary:</strong> Record cold titration readings against M/20 Mohr's salt.";
    }

    if (practical.id === 'chem-kin-thiosulphate-hcl') {
      const pts = rows
        .filter((r) => typeof r['volThioMl'] === 'number' && typeof r['rateInvS'] === 'number')
        .map((r) => ({ x: Number(r['volThioMl']), y: Number(r['rateInvS']) }));
      if (pts.length >= 2) {
        const fit = linearRegression(pts, true);
        return `<strong>Live Summary:</strong> ${pts.length} concentration points logged; linear fit R² = <strong>${formatFixed(fit.rSquared, 3)}</strong> (confirms Rate proportional to [Na₂S₂O₃]).`;
      }
      return '<strong>Live Summary:</strong> Log at least 4 (V_thio, t) trials to plot Rate (1/t) vs concentration.';
    }

    if (practical.id === 'chem-thermo-neutralization') {
      const hs = rows.map((r) => r['deltaH']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (hs.length > 0) {
        return `<strong>Live Summary:</strong> Enthalpy of neutralization: <strong>ΔH = ${formatFixed(mean(hs), 2)} kJ·mol⁻¹</strong> (standard ≈ -57.3 kJ·mol⁻¹).`;
      }
      return '<strong>Live Summary:</strong> Mix HCl and NaOH in calorimeter to determine ΔH_neut.';
    }

    if (practical.id === 'chem-chrom-two-cations') {
      const valid = rows.filter((r) => typeof r['rf'] === 'number');
      if (valid.length > 0) {
        const summary = valid.map((r) => `${String(r['ion'] ?? 'Ion')}: ${formatFixed(Number(r['rf']), 2)}`).join(' · ');
        return `<strong>Live Summary:</strong> Calculated Rf values: <strong>${escapeHtml(summary)}</strong>.`;
      }
      return '<strong>Live Summary:</strong> Develop and spray the chromatogram to log Rf values.';
    }

    if (practical.id === 'bio-exp-mitosis-onion-root') {
      let dividing = 0;
      let total = 0;
      for (const r of rows) {
        const stage = String(r['stage'] ?? '').toLowerCase();
        const cnt = typeof r['count'] === 'number' ? r['count'] : 0;
        if (!stage || cnt < 0) continue;
        total += cnt;
        if (stage !== 'interphase') dividing += cnt;
      }
      if (total > 0) {
        const mi = (dividing / total) * 100;
        return `<strong>Live Summary:</strong> ${dividing} dividing / ${total} total cells → Mitotic Index = <strong>${formatFixed(mi, 1)}%</strong>.`;
      }
      return '<strong>Live Summary:</strong> Tally cells in Tab 3 or enter phase counts above to calculate Mitotic Index.';
    }

    return '';
  };

  const liveSummaryEl = document.createElement('div');
  liveSummaryEl.className = 'callout callout-success';
  liveSummaryEl.style.marginBottom = '12px';

  const refreshLiveSummary = () => {
    const html = computeLiveSummary();
    if (html) {
      liveSummaryEl.innerHTML = html;
      liveSummaryEl.style.display = 'block';
    } else {
      liveSummaryEl.style.display = 'none';
    }
  };

  for (const def of practical.observations.tables) {
    const tableEl = createDataTable({
      def,
      rows: tablesState[def.id] ?? [],
      onChange: (nextRows) => {
        tablesState[def.id] = nextRows;
        const nextProgress = saveObservationRows(practical.id, def.id, nextRows);
        onProgressUpdate(nextProgress);
        updateGraph();
        refreshLiveSummary();
      },
    });
    wrap.append(tableEl);
  }

  if (practical.observations.graph) {
    updateGraph();
    wrap.append(graphCard);
  }

  const calcItems = practical.observations.calculations
    .map(
      (c) => `
      <tr>
        <td><strong>${escapeHtml(c.label)}</strong></td>
        <td class="mono">${escapeHtml(c.formulaRef)}</td>
        <td class="mono">${escapeHtml(c.resultUnit)}</td>
        <td class="mono">±${c.expectedTolerancePercent}%</td>
      </tr>`
    )
    .join('');

  calcCard.innerHTML = `
    <h3 style="margin:0 0 10px;font-size:1rem;">Expected Calculations &amp; Result Format</h3>
    <div data-role="live-summary-slot"></div>
    ${
      calcItems
        ? `<div class="table-wrap" style="margin-bottom:12px;">
            <table class="data-table">
              <thead><tr><th>Quantity</th><th>Formula Ref</th><th>Result Unit</th><th>Tolerance</th></tr></thead>
              <tbody>${calcItems}</tbody>
            </table>
          </div>`
        : ''
    }
    <div class="callout">
      <strong>Result statement template:</strong> <span class="mono">${escapeHtml(practical.observations.resultTemplate)}</span>
    </div>
  `;
  calcCard.querySelector('[data-role="live-summary-slot"]')?.replaceWith(liveSummaryEl);
  refreshLiveSummary();
  wrap.append(calcCard);

  return wrap;
}
