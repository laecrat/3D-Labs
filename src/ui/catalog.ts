import {
  SUBJECT_META,
  type AnyPractical,
  type SubjectKey,
} from '../types/practical';
import { getPracticalProgress } from '../core/storage';
import { escapeHtml } from '../core/validation';
import { renderProgressBadge } from './components/progressBadge';

export function renderCatalogView(
  allPracticals: AnyPractical[],
  initialSubject: SubjectKey | 'all'
): HTMLElement {
  const wrap = document.createElement('div');

  const heading = document.createElement('div');
  heading.className = 'section-heading';
  heading.style.marginTop = '0';
  heading.innerHTML = `<h1 style="margin:0;font-size:1.5rem;letter-spacing:-0.02em;">Practical Catalog</h1>`;
  wrap.append(heading);

  const filterBar = document.createElement('div');
  filterBar.className = 'filter-bar';

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'filter-input';
  searchInput.placeholder = 'Search by title, section, or syllabus ref...';
  searchInput.setAttribute('aria-label', 'Search practicals');

  const subjSelect = document.createElement('select');
  subjSelect.className = 'filter-select';
  subjSelect.setAttribute('aria-label', 'Filter by subject');
  subjSelect.innerHTML = `
    <option value="all">All Subjects</option>
    <option value="physics">Physics (042)</option>
    <option value="chemistry">Chemistry (043)</option>
    <option value="biology">Biology (044)</option>
  `;
  subjSelect.value = initialSubject;

  const statusSelect = document.createElement('select');
  statusSelect.className = 'filter-select';
  statusSelect.setAttribute('aria-label', 'Filter by completion status');
  statusSelect.innerHTML = `
    <option value="all">Any Status</option>
    <option value="not-started">Not started</option>
    <option value="in-progress">In progress</option>
    <option value="completed">Completed</option>
  `;

  filterBar.append(searchInput, subjSelect, statusSelect);
  wrap.append(filterBar);

  const grid = document.createElement('div');
  grid.className = 'grid-2';
  wrap.append(grid);

  const renderList = () => {
    const q = searchInput.value.trim().toLowerCase();
    const subj = subjSelect.value;
    const status = statusSelect.value;

    const filtered = allPracticals.filter((p) => {
      if (subj !== 'all' && p.subject !== subj) return false;
      const prog = getPracticalProgress(p.id);
      if (status !== 'all' && prog.status !== status) return false;
      if (q) {
        const hay = `${p.title} ${p.shortTitle} ${p.section} ${p.syllabusRef} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="card" style="grid-column:1 / -1;text-align:center;color:var(--text-muted);">No practicals match the current filters.</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((p) => {
        const prog = getPracticalProgress(p.id);
        const meta = SUBJECT_META[p.subject];
        const doneTabs = Object.values(prog.tabsCompleted).filter(Boolean).length;
        return `
        <a href="#/${p.subject}/${encodeURIComponent(p.id)}/${prog.lastTab}" class="card card-interactive subject-${p.subject}" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;">
            <div style="display:flex;gap:6px;align-items:center;">
              <span class="subject-chip">${meta.name} (${meta.code})</span>
              ${p.isPilot ? '<span class="badge badge-pilot">Pilot</span>' : ''}
            </div>
            ${renderProgressBadge(prog.status)}
          </div>
          <h2 style="margin:0;font-size:1.06rem;line-height:1.3;">${escapeHtml(p.title)}</h2>
          <div class="meta-row">
            <span>${escapeHtml(p.section)}</span>
            <span>·</span>
            <span>${escapeHtml(p.category)}</span>
            <span>·</span>
            <span>~${p.estimatedMinutes} min</span>
          </div>
          <div style="margin-top:auto;">
            <div style="display:flex;justify-content:space-between;font-size:0.78rem;color:var(--text-soft);margin-bottom:5px;">
              <span>${doneTabs}/5 tabs completed</span>
              <span>${p.viva.length} viva Qs</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${(doneTabs / 5) * 100}%"></div></div>
          </div>
        </a>`;
      })
      .join('');
  };

  searchInput.addEventListener('input', renderList);
  subjSelect.addEventListener('change', renderList);
  statusSelect.addEventListener('change', renderList);

  renderList();
  return wrap;
}
