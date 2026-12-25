/**
 * HiDPI (devicePixelRatio) HTML5 2D Canvas setup and ResizeObserver lifecycle helper.
 */

export interface CanvasSurface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  dispose: () => void;
}

export function mountHiDpiCanvas(
  container: HTMLElement,
  onResize?: (surface: { width: number; height: number; dpr: number }) => void,
  aspectRatio?: number
): CanvasSurface {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  const surface: CanvasSurface = {
    canvas,
    ctx,
    width: 0,
    height: 0,
    dpr: 1,
    dispose: () => {
      observer.disconnect();
      canvas.remove();
    },
  };

  let ready = false;

  const syncSize = (notify: boolean) => {
    const rect = container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(
      1,
      Math.floor(aspectRatio ? width / aspectRatio : rect.height || 360)
    );
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    surface.width = width;
    surface.height = height;
    surface.dpr = dpr;

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (notify && onResize) onResize({ width, height, dpr });
  };

  const observer = new ResizeObserver(() => {
    if (ready) syncSize(true);
  });
  observer.observe(container);

  const themeObserver = new MutationObserver(() => {
    if (ready && onResize) onResize({ width: surface.width, height: surface.height, dpr: surface.dpr });
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  syncSize(false);
  ready = true;

  surface.dispose = () => {
    observer.disconnect();
    themeObserver.disconnect();
    canvas.remove();
  };

  return surface;
}

export function getRelativePointer(
  canvas: HTMLCanvasElement,
  event: PointerEvent
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}
