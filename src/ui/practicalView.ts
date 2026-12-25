import {
  PRACTICAL_TABS,
  SUBJECT_META,
  type AnyPractical,
  type PracticalTab,
} from '../types/practical';
import { navigateTo } from '../core/router';
import { getPracticalProgress, updatePracticalProgress } from '../core/storage';
import { escapeHtml } from '../core/validation';
import { renderProgressBadge } from './components/progressBadge';
import { renderAimTab } from './tabs/aimTab';
import { renderTheoryTab } from './tabs/theoryTab';
import { renderLabTab } from './tabs/labTab';
import { renderObservationsTab } from './tabs/observationsTab';
import { renderVivaTab } from './tabs/vivaTab';

export interface PracticalViewHandle {
  element: HTMLElement;
  dispose: () => void;
}

export function renderPracticalView(
  practical: AnyPractical,
  activeTab: PracticalTab
): PracticalViewHandle {
  const wrap = document.createElement('div');
  wrap.className = `subject-${practical.subject}`;

  let progress = updatePracticalProgress(practical.id, (cur) => ({
    ...cur,
    lastTab: activeTab,
  }));

  const meta = SUBJECT_META[practical.subject];

  const header = document.createElement('header');
  header.className = 'practical-header';
  const renderHeader = () => {
    const doneTabs = Object.values(progress.tabsCompleted).filter(Boolean).length;
    header.innerHTML = `
      <div class="practical-header-top">
        <div>
          <a href="#/${practical.subject}" style="font-size:0.84rem;color:var(--text-muted);">← ${meta.name} (${meta.code}) Catalog</a>
          <h1>${escapeHtml(practical.title)}</h1>
          <div class="meta-row">
            <span class="subject-chip">${meta.name}</span>
            ${practical.isPilot ? '<span class="badge badge-pilot">Pilot</span>' : ''}
            <span>${escapeHtml(practical.section)}</span>
            <span>·</span>
            <span>${escapeHtml(practical.difficulty)}</span>
            <span>·</span>
            <span>~${practical.estimatedMinutes} min</span>
            <span>·</span>
            <span>${doneTabs}/5 sections done</span>
          </div>
        </div>
        <div class="no-print" style="display:flex;align-items:center;gap:8px;">
          ${renderProgressBadge(progress.status)}
          <button type="button" class="btn btn-sm" data-action="print">Print Record</button>
        </div>
      </div>
    `;
    header.querySelector('[data-action="print"]')?.addEventListener('click', () => {
      window.print();
    });
  };
  renderHeader();
  wrap.append(header);

  const tabBar = document.createElement('nav');
  tabBar.className = 'tab-bar';
  tabBar.setAttribute('role', 'tablist');
  tabBar.setAttribute('aria-label', 'Practical sections');

  const renderTabBar = () => {
    tabBar.innerHTML = PRACTICAL_TABS.map((t) => {
      const isSelected = t.id === activeTab;
      const isDone = progress.tabsCompleted[t.id];
      return `
        <button
          type="button"
          class="tab-btn"
          role="tab"
          aria-selected="${isSelected ? 'true' : 'false'}"
          data-tab="${t.id}"
        >
          <span class="tab-num">${t.num}</span>
          <span>${escapeHtml(t.label)}</span>
          ${isDone ? '<span class="tab-done-dot" aria-label="completed">✓</span>' : ''}
        </button>
      `;
    }).join('');

    tabBar.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset['tab'] as PracticalTab;
        navigateTo({ view: 'practical', subject: practical.subject, id: practical.id, tab: nextTab });
      });
    });
  };
  renderTabBar();
  wrap.append(tabBar);

  const contentHost = document.createElement('div');
  contentHost.setAttribute('role', 'tabpanel');
  wrap.append(contentHost);

  const onProgressUpdate = (next: typeof progress) => {
    progress = next;
    renderHeader();
    renderTabBar();
    renderFooter();
  };

  let disposeLab: (() => void) | null = null;
  if (activeTab === 'aim') {
    contentHost.append(renderAimTab(practical));
  } else if (activeTab === 'theory') {
    contentHost.append(renderTheoryTab(practical));
  } else if (activeTab === 'lab') {
    const lab = renderLabTab(practical, progress, onProgressUpdate);
    contentHost.append(lab.element);
    disposeLab = lab.dispose;
  } else if (activeTab === 'observations') {
    contentHost.append(renderObservationsTab(practical, progress, onProgressUpdate));
  } else {
    contentHost.append(renderVivaTab(practical, progress, onProgressUpdate));
  }

  const footer = document.createElement('div');
  footer.className = 'tab-footer';
  const currentIdx = PRACTICAL_TABS.findIndex((t) => t.id === activeTab);

  const renderFooter = () => {
    const prevTab = currentIdx > 0 ? PRACTICAL_TABS[currentIdx - 1] : null;
    const nextTab = currentIdx < PRACTICAL_TABS.length - 1 ? PRACTICAL_TABS[currentIdx + 1] : null;
    const isDone = progress.tabsCompleted[activeTab];

    footer.innerHTML = `
      <div>
        ${prevTab ? `<button type="button" class="btn btn-sm" data-nav="${prevTab.id}">← ${escapeHtml(prevTab.shortLabel)}</button>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm ${isDone ? '' : 'btn-primary'}" data-action="toggle-done">
          ${isDone ? '✓ Section Completed' : 'Mark Section Done'}
        </button>
        ${nextTab ? `<button type="button" class="btn btn-sm" data-nav="${nextTab.id}">${escapeHtml(nextTab.shortLabel)} →</button>` : ''}
      </div>
    `;

    footer.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset['nav'] as PracticalTab;
        navigateTo({ view: 'practical', subject: practical.subject, id: practical.id, tab: target });
      });
    });

    footer.querySelector<HTMLButtonElement>('[data-action="toggle-done"]')?.addEventListener('click', () => {
      const next = updatePracticalProgress(
        practical.id,
        (cur) => ({
          ...cur,
          tabsCompleted: {
            ...cur.tabsCompleted,
            [activeTab]: !cur.tabsCompleted[activeTab],
          },
        }),
        true
      );
      onProgressUpdate(next);
    });
  };
  renderFooter();
  wrap.append(footer);

  // Keyboard shortcuts 1–5 to jump tabs quickly
  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const idx = Number(event.key) - 1;
    const chosen = PRACTICAL_TABS[idx];
    if (chosen && chosen.id !== activeTab) {
      navigateTo({ view: 'practical', subject: practical.subject, id: practical.id, tab: chosen.id });
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Ensure initial progress snapshot stays synced
  progress = getPracticalProgress(practical.id);

  return {
    element: wrap,
    dispose: () => {
      window.removeEventListener('keydown', onKeyDown);
      disposeLab?.();
    },
  };
}
