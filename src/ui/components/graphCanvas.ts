import type { GraphDef } from '../../types/practical';
import { linearRegression, type Point2D } from '../../core/math';
import { escapeHtml, formatFixed } from '../../core/validation';

export interface BarDatum {
  label: string;
  value: number;
}

export function renderSvgGraph(
  def: GraphDef,
  points: Point2D[],
  bars: BarDatum[] = []
): string {
  const width = 620;
  const height = 300;
  const padL = 62;
  const padR = 24;
  const padT = 36;
  const padB = 50;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const titleEl = `<text x="${width / 2}" y="20" text-anchor="middle" font-size="13" font-weight="600" fill="var(--text)">${escapeHtml(def.title)}</text>`;
  const xLabelEl = `<text x="${padL + plotW / 2}" y="${height - 12}" text-anchor="middle" font-size="11.5" fill="var(--text-muted)">${escapeHtml(def.xLabel)} (${escapeHtml(def.xUnit)})</text>`;
  const yLabelEl = `<text x="16" y="${padT + plotH / 2}" text-anchor="middle" font-size="11.5" fill="var(--text-muted)" transform="rotate(-90 16 ${padT + plotH / 2})">${escapeHtml(def.yLabel)} (${escapeHtml(def.yUnit)})</text>`;

  if (def.type === 'bar' || def.type === 'histogram') {
    if (bars.length === 0) {
      return emptyGraphSvg(width, height, padL, padT, plotW, plotH, titleEl, xLabelEl, yLabelEl, 'Enter observation counts above to generate the bar chart.');
    }
    const maxY = Math.max(1, ...bars.map((b) => b.value)) * 1.15;
    const step = plotW / bars.length;
    const barW = Math.min(54, step * 0.62);

    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map((f) => {
        const y = padT + plotH * (1 - f);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 3" />
          <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="var(--text-soft)">${formatFixed(maxY * f, 1)}</text>`;
      })
      .join('');

    const barEls = bars
      .map((b, i) => {
        const h = (b.value / maxY) * plotH;
        const x = padL + i * step + (step - barW) / 2;
        const y = padT + plotH - h;
        return `<rect x="${x}" y="${y}" width="${barW}" height="${Math.max(1, h)}" rx="4" fill="var(--subj-color, var(--accent))" opacity="0.88" />
          <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="10" fill="var(--text)">${formatFixed(b.value, 1)}</text>
          <text x="${x + barW / 2}" y="${padT + plotH + 16}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">${escapeHtml(b.label)}</text>`;
      })
      .join('');

    return `<svg class="graph-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(def.title)}">
      ${titleEl}${grid}
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-width="1.3"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-width="1.3"/>
      ${barEls}${xLabelEl}${yLabelEl}
    </svg>`;
  }

  if (points.length === 0) {
    return emptyGraphSvg(width, height, padL, padT, plotW, plotH, titleEl, xLabelEl, yLabelEl, 'Record at least 2 points in the observation table to plot.');
  }

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(0, ...xs);
  const maxX = Math.max(1, ...xs) * 1.1;
  const minY = Math.min(0, ...ys);
  const maxY = Math.max(1, ...ys) * 1.15;
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  const toX = (x: number) => padL + ((x - minX) / spanX) * plotW;
  const toY = (y: number) => padT + plotH - ((y - minY) / spanY) * plotH;

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const gx = padL + plotW * f;
      const gy = padT + plotH * (1 - f);
      return `<line x1="${gx}" y1="${padT}" x2="${gx}" y2="${padT + plotH}" stroke="var(--border)" stroke-dasharray="3 3" />
        <line x1="${padL}" y1="${gy}" x2="${padL + plotW}" y2="${gy}" stroke="var(--border)" stroke-dasharray="3 3" />
        <text x="${gx}" y="${padT + plotH + 16}" text-anchor="middle" font-size="10" fill="var(--text-soft)">${formatFixed(minX + spanX * f, 2)}</text>
        <text x="${padL - 8}" y="${gy + 4}" text-anchor="end" font-size="10" fill="var(--text-soft)">${formatFixed(minY + spanY * f, 2)}</text>`;
    })
    .join('');

  let fitLine = '';
  let fitBadge = '';
  if (points.length >= 2 && (def.fit === 'linear-origin' || def.fit === 'linear-free')) {
    const fit = linearRegression(points, def.fit === 'linear-origin');
    if (Number.isFinite(fit.slope)) {
      const y1 = fit.slope * minX + fit.intercept;
      const y2 = fit.slope * maxX + fit.intercept;
      fitLine = `<line x1="${toX(minX)}" y1="${toY(y1)}" x2="${toX(maxX)}" y2="${toY(y2)}" stroke="var(--subj-color, var(--accent))" stroke-width="2" />`;
      fitBadge = `<text x="${padL + plotW - 6}" y="${padT + 14}" text-anchor="end" font-size="10.5" font-family="var(--font-mono)" fill="var(--subj-color, var(--accent))">slope = ${formatFixed(fit.slope, 3)} | R² = ${formatFixed(fit.rSquared, 3)}</text>`;
    }
  } else if (points.length >= 2 && def.fit === 'smooth') {
    const sorted = [...points].sort((a, b) => a.x - b.x);
    const d = sorted.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.x)} ${toY(p.y)}`).join(' ');
    fitLine = `<path d="${d}" fill="none" stroke="var(--subj-color, var(--accent))" stroke-width="2" />`;
  }

  const dots = points
    .map(
      (p) =>
        `<circle cx="${toX(p.x)}" cy="${toY(p.y)}" r="4.5" fill="var(--bg-elevated)" stroke="var(--subj-color, var(--accent))" stroke-width="2.2"><title>(${formatFixed(p.x, 3)}, ${formatFixed(p.y, 3)})</title></circle>`
    )
    .join('');

  return `<svg class="graph-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(def.title)}">
    ${titleEl}${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-width="1.3"/>
    <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-width="1.3"/>
    ${fitLine}${dots}${fitBadge}${xLabelEl}${yLabelEl}
  </svg>`;
}

function emptyGraphSvg(
  width: number,
  height: number,
  padL: number,
  padT: number,
  plotW: number,
  plotH: number,
  titleEl: string,
  xLabelEl: string,
  yLabelEl: string,
  message: string
): string {
  return `<svg class="graph-svg" viewBox="0 0 ${width} ${height}" role="img">
    ${titleEl}
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="var(--bg-subtle)" stroke="var(--border)" stroke-dasharray="4 4"/>
    <text x="${padL + plotW / 2}" y="${padT + plotH / 2}" text-anchor="middle" font-size="12" fill="var(--text-soft)">${escapeHtml(message)}</text>
    ${xLabelEl}${yLabelEl}
  </svg>`;
}
