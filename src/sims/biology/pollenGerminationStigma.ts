import type { SimulationHandle, SimulationMountContext } from '../registry';

export function mount(ctx: SimulationMountContext): SimulationHandle {
  const root = document.createElement('div');
  root.className = 'sim-root';
  root.innerHTML = `
    <div class="card">
      <h3>${ctx.practical.title}</h3>
      <p>Pollen germination on stigma simulation content is being prepared. Use the guided steps, observations and viva tabs in the meantime.</p>
    </div>
  `;
  ctx.container.append(root);
  return {
    dispose: () => root.remove(),
    reset: () => {},
  };
}
