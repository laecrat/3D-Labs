import './styles/tokens.css';
import './styles/layout.css';
import './styles/print.css';

import physicsData from './data/physics.json';
import chemistryData from './data/chemistry.json';
import biologyData from './data/biology.json';

import type {
  AnyPractical,
  BiologyPractical,
  ChemistryPractical,
  PhysicsPractical,
  SubjectCatalog,
} from './types/practical';
import { startRouter, type AppRoute } from './core/router';
import { isStorageAvailable, loadPrefs, savePrefs } from './core/storage';
import { escapeHtml } from './core/validation';
import { renderHomeView } from './ui/home';
import { renderCatalogView } from './ui/catalog';
import { renderPracticalView } from './ui/practicalView';

const physicsCatalog = physicsData as unknown as SubjectCatalog<PhysicsPractical>;
const chemistryCatalog = chemistryData as unknown as SubjectCatalog<ChemistryPractical>;
const biologyCatalog = biologyData as unknown as SubjectCatalog<BiologyPractical>;

const allPracticals: AnyPractical[] = [
  ...physicsCatalog.practicals,
  ...chemistryCatalog.practicals,
  ...biologyCatalog.practicals,
];

function applyTheme(theme: 'light' | 'dark' | 'system'): void {
  const resolved =
    theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme;
  document.documentElement.dataset['theme'] = resolved;
}

function mountApp(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('Missing #app container');

  const prefs = loadPrefs();
  applyTheme(prefs.theme);

  root.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="topbar-inner">
          <a href="#/" class="brand">
            <span class="brand-mark">12</span>
            <span class="brand-text">CBSE PCB Virtual Lab</span>
          </a>
          <nav class="nav-links" aria-label="Primary navigation">
            <a class="nav-link" data-nav="home" href="#/">Dashboard</a>
            <a class="nav-link" data-nav="physics" href="#/physics">Physics</a>
            <a class="nav-link" data-nav="chemistry" href="#/chemistry">Chemistry</a>
            <a class="nav-link" data-nav="biology" href="#/biology">Biology</a>
            <a class="nav-link" data-nav="catalog" href="#/catalog">All</a>
          </nav>
          <div class="topbar-actions">
            <button type="button" class="btn btn-sm btn-ghost" id="theme-toggle" title="Toggle light/dark theme">
              Theme
            </button>
          </div>
        </div>
      </header>
      <main class="main-content" id="main-content"></main>
      <footer class="footer">
        <div class="footer-inner">
          <span>CBSE Class 12 Virtual Practical Portal · Physics (042) · Chemistry (043) · Biology (044)</span>
          <span>Offline-safe static build · Syllabus session ${physicsCatalog.syllabusSession}</span>
        </div>
      </footer>
    </div>
  `;

  const mainEl = root.querySelector<HTMLElement>('#main-content');
  const themeBtn = root.querySelector<HTMLButtonElement>('#theme-toggle');
  if (!mainEl) throw new Error('Missing #main-content container');

  const syncThemeButton = () => {
    const isDark = document.documentElement.dataset['theme'] === 'dark';
    if (themeBtn) themeBtn.textContent = isDark ? '☀ Light' : '☾ Dark';
  };
  syncThemeButton();

  themeBtn?.addEventListener('click', () => {
    const nextTheme = document.documentElement.dataset['theme'] === 'dark' ? 'light' : 'dark';
    prefs.theme = nextTheme;
    savePrefs(prefs);
    applyTheme(nextTheme);
    syncThemeButton();
  });

  let activeDispose: (() => void) | null = null;
  let currentRoute: AppRoute = { view: 'home' };

  const highlightNav = (route: AppRoute) => {
    root.querySelectorAll<HTMLAnchorElement>('.nav-link').forEach((link) => {
      const target = link.dataset['nav'];
      const active =
        (route.view === 'home' && target === 'home') ||
        (route.view === 'catalog' &&
          ((route.subject === 'all' && target === 'catalog') || route.subject === target)) ||
        (route.view === 'practical' && route.subject === target);
      link.classList.toggle('active', active);
    });
  };

  const renderRoute = (route: AppRoute) => {
    currentRoute = route;
    activeDispose?.();
    activeDispose = null;
    mainEl.innerHTML = '';

    if (!isStorageAvailable()) {
      const banner = document.createElement('div');
      banner.className = 'storage-banner';
      banner.textContent =
        'Local storage is unavailable in this browser context. Progress will stay active for this session only.';
      mainEl.append(banner);
    }

    highlightNav(route);

    if (route.view === 'home') {
      mainEl.append(renderHomeView(allPracticals, () => renderRoute(currentRoute)));
      return;
    }

    if (route.view === 'catalog') {
      mainEl.append(renderCatalogView(allPracticals, route.subject));
      return;
    }

    const practical = allPracticals.find((p) => p.id === route.id && p.subject === route.subject);
    if (!practical) {
      const missing = document.createElement('div');
      missing.className = 'card';
      missing.innerHTML = `
        <h2 style="margin:0 0 8px;">Practical not found</h2>
        <p style="margin:0 0 12px;color:var(--text-muted);">Could not find <span class="mono">${escapeHtml(route.id)}</span> in ${escapeHtml(route.subject)}.</p>
        <a class="btn btn-primary" href="#/catalog">Back to catalog</a>
      `;
      mainEl.append(missing);
      return;
    }

    const handle = renderPracticalView(practical, route.tab);
    mainEl.append(handle.element);
    activeDispose = handle.dispose;
    window.scrollTo({ top: 0 });
  };

  startRouter(renderRoute);
}

mountApp();
