import { PRACTICAL_TABS, type PracticalTab, type SubjectKey } from '../types/practical';

export type AppRoute =
  | { view: 'home' }
  | { view: 'catalog'; subject: SubjectKey | 'all' }
  | { view: 'practical'; subject: SubjectKey; id: string; tab: PracticalTab };

const SUBJECTS: ReadonlySet<string> = new Set(['physics', 'chemistry', 'biology']);
const TABS: ReadonlySet<string> = new Set(PRACTICAL_TABS.map((t) => t.id));

export function parseHashRoute(hash: string): AppRoute {
  const cleaned = hash.replace(/^#\/?/, '').trim();
  if (!cleaned) return { view: 'home' };

  const parts = cleaned.split('/').filter(Boolean);
  const first = parts[0];

  if (first === 'catalog') {
    const maybeSubject = parts[1];
    if (maybeSubject && SUBJECTS.has(maybeSubject)) {
      return { view: 'catalog', subject: maybeSubject as SubjectKey };
    }
    return { view: 'catalog', subject: 'all' };
  }

  if (first && SUBJECTS.has(first)) {
    const subject = first as SubjectKey;
    const id = parts[1];
    if (!id) {
      return { view: 'catalog', subject };
    }
    const rawTab = parts[2];
    const tab: PracticalTab = rawTab && TABS.has(rawTab) ? (rawTab as PracticalTab) : 'aim';
    return { view: 'practical', subject, id, tab };
  }

  return { view: 'home' };
}

export function buildHashUrl(route: AppRoute): string {
  switch (route.view) {
    case 'home':
      return '#/';
    case 'catalog':
      return route.subject === 'all' ? '#/catalog' : `#/${route.subject}`;
    case 'practical':
      return `#/${route.subject}/${encodeURIComponent(route.id)}/${route.tab}`;
  }
}

export function navigateTo(route: AppRoute, replace = false): void {
  const target = buildHashUrl(route);
  if (replace) {
    window.history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else if (window.location.hash !== target) {
    window.location.hash = target;
  } else {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

export function startRouter(onRoute: (route: AppRoute) => void): () => void {
  const handle = () => {
    onRoute(parseHashRoute(window.location.hash));
  };
  window.addEventListener('hashchange', handle);
  handle();
  return () => window.removeEventListener('hashchange', handle);
}
