/**
 * Fullscreen toggle helper that works with the native Fullscreen API
 * and gracefully falls back to a fixed viewport CSS overlay.
 */
export function attachFullscreenToggle(
  root: HTMLElement,
  button: HTMLButtonElement
): () => void {
  const isFullscreen = () =>
    document.fullscreenElement === root || root.classList.contains('is-fullscreen');

  const syncLabel = () => {
    const fs = isFullscreen();
    button.textContent = fs ? '✕ Exit Full' : '⛶ Full Screen';
    button.title = fs ? 'Exit Full Screen (Esc)' : 'Open Full Screen Lab (F)';
    // Let ResizeObserver react immediately on next frame
    window.dispatchEvent(new Event('resize'));
  };

  const toggle = () => {
    if (isFullscreen()) {
      if (document.fullscreenElement === root && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {
          root.classList.remove('is-fullscreen');
          syncLabel();
        });
      } else {
        root.classList.remove('is-fullscreen');
        syncLabel();
      }
      return;
    }

    if (root.requestFullscreen) {
      void root.requestFullscreen().catch(() => {
        root.classList.add('is-fullscreen');
        syncLabel();
      });
    } else {
      root.classList.add('is-fullscreen');
      syncLabel();
    }
  };

  const onFsChange = () => {
    if (document.fullscreenElement !== root && root.classList.contains('is-fullscreen')) {
      // Keep fallback state untouched
    }
    syncLabel();
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if (ev.key === 'Escape' && root.classList.contains('is-fullscreen')) {
      root.classList.remove('is-fullscreen');
      syncLabel();
    } else if (ev.key.toLowerCase() === 'f' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      toggle();
    }
  };

  button.addEventListener('click', toggle);
  document.addEventListener('fullscreenchange', onFsChange);
  window.addEventListener('keydown', onKeyDown);
  syncLabel();

  return () => {
    button.removeEventListener('click', toggle);
    document.removeEventListener('fullscreenchange', onFsChange);
    window.removeEventListener('keydown', onKeyDown);
    root.classList.remove('is-fullscreen');
  };
}
