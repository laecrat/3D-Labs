export interface GuideStepState {
  stepNumber: number;
  totalSteps: number;
  title: string;
  action: string;
  hint?: string;
  tone?: 'info' | 'warning' | 'danger' | 'success';
  progressPct?: number;
}

export interface WelcomeConfig {
  title: string;
  subtitle: string;
  bullets: string[];
}

export interface GameGuideHandle {
  updateQuest: (step: GuideStepState) => void;
  setHoverLabel: (label: string | null) => void;
  showToast: (message: string, tone?: 'success' | 'warning' | 'danger' | 'info') => void;
  showWelcome: () => void;
  dispose: () => void;
}

export function createGameGuideOverlay(
  host: HTMLElement,
  config: WelcomeConfig
): GameGuideHandle {
  // 1. Top-left Mission / Quest Tracker HUD
  const questEl = document.createElement('div');
  questEl.className = 'lab3d-hud-quest';
  questEl.innerHTML = `
    <div class="lab3d-quest-top">
      <span class="lab3d-quest-badge" data-q="badge">STEP 1</span>
      <button type="button" class="lab3d-guide-reopen" data-q="reopen" title="Open Starting Guide">? Guide</button>
    </div>
    <div class="lab3d-quest-title" data-q="title">Loading lab...</div>
    <div class="lab3d-quest-action" data-q="action"></div>
    <div class="lab3d-quest-bar"><div class="lab3d-quest-bar-fill" data-q="bar" style="width:0%"></div></div>
    <div class="lab3d-quest-hint" data-q="hint" style="display:none;"></div>
  `;
  host.append(questEl);

  const badgeEl = questEl.querySelector<HTMLElement>('[data-q="badge"]')!;
  const titleEl = questEl.querySelector<HTMLElement>('[data-q="title"]')!;
  const actionEl = questEl.querySelector<HTMLElement>('[data-q="action"]')!;
  const barEl = questEl.querySelector<HTMLElement>('[data-q="bar"]')!;
  const hintEl = questEl.querySelector<HTMLElement>('[data-q="hint"]')!;

  // 2. Hover tooltip pill (bottom-center of 3D stage)
  const hoverPill = document.createElement('div');
  hoverPill.className = 'lab3d-hover-pill';
  hoverPill.style.display = 'none';
  host.append(hoverPill);

  // 3. Toast notification stack
  const toastEl = document.createElement('div');
  toastEl.className = 'lab3d-toast';
  toastEl.style.display = 'none';
  host.append(toastEl);

  let toastTimer: number | null = null;

  // 4. Game-Style Starting Guide Welcome Overlay
  const welcomeEl = document.createElement('div');
  welcomeEl.className = 'lab3d-guide-overlay';
  welcomeEl.innerHTML = `
    <div class="lab3d-guide-card">
      <div class="lab3d-guide-eyebrow">3D Interactive Lab · Starting Guide</div>
      <button type="button" class="lab3d-guide-close" data-g="close" title="Close guide">✕</button>
      <h3>${config.title}</h3>
      <p>${config.subtitle}</p>
      <ul class="lab3d-guide-list">
        ${config.bullets.map((b) => `<li>${b}</li>`).join('')}
      </ul>
      <div class="lab3d-guide-controls">
        <span><strong>Drag apparatus</strong> = Pick up / Carry / Pour</span>
        <span><strong>Drag empty bench</strong> = Orbit 3D</span>
        <span><strong>Scroll</strong> = Zoom</span>
        <span><strong>Follow pulsing arrow &amp; ring</strong> = Target spot</span>
      </div>
      <div class="lab3d-guide-actions">
        <button type="button" class="btn btn-primary" data-g="start">Start Experiment →</button>
      </div>
    </div>
  `;
  host.append(welcomeEl);
  // The starting guide no longer opens automatically on lab load.
  welcomeEl.classList.add('hidden');

  const closeWelcome = () => {
    welcomeEl.classList.add('hidden');
  };
  const showWelcome = () => {
    welcomeEl.classList.remove('hidden');
  };

  welcomeEl.querySelector('[data-g="start"]')?.addEventListener('click', closeWelcome);
  welcomeEl.querySelector('[data-g="close"]')?.addEventListener('click', closeWelcome);
  questEl.querySelector('[data-q="reopen"]')?.addEventListener('click', showWelcome);

  // Dismiss the starting guide by tapping the darkened backdrop (outside the card).
  // This is the natural way to close a modal on mobile, where the "Start Experiment"
  // button is otherwise the only way to exit the overlay.
  welcomeEl.addEventListener('click', (ev) => {
    if (ev.target === welcomeEl) closeWelcome();
  });

  return {
    updateQuest: (step) => {
      badgeEl.textContent = `STEP ${step.stepNumber} / ${step.totalSteps}`;
      titleEl.textContent = step.title;
      actionEl.textContent = step.action;
      questEl.dataset['tone'] = step.tone ?? 'info';
      const pct =
        step.progressPct !== undefined
          ? step.progressPct
          : Math.round(((step.stepNumber - 1) / Math.max(1, step.totalSteps)) * 100);
      barEl.style.width = `${Math.max(4, Math.min(100, pct))}%`;
      if (step.hint) {
        hintEl.textContent = `💡 ${step.hint}`;
        hintEl.style.display = 'block';
      } else {
        hintEl.style.display = 'none';
      }
    },
    setHoverLabel: (label) => {
      if (!label) {
        hoverPill.style.display = 'none';
      } else {
        hoverPill.textContent = label.includes(':') ? label : `Interact: ${label}`;
        hoverPill.style.display = 'block';
      }
    },
    showToast: (message, tone = 'info') => {
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      toastEl.textContent = message;
      toastEl.dataset['tone'] = tone;
      toastEl.style.display = 'block';
      toastTimer = window.setTimeout(() => {
        toastEl.style.display = 'none';
        toastTimer = null;
      }, 3200);
    },
    showWelcome,
    dispose: () => {
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      questEl.remove();
      hoverPill.remove();
      toastEl.remove();
      welcomeEl.remove();
    },
  };
}
