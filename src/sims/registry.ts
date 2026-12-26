import type { AnyPractical } from '../types/practical';
import type { PracticalProgress } from '../types/progress';

export interface SimulationMountContext {
  container: HTMLElement;
  practical: AnyPractical;
  progress: PracticalProgress;
  seed: number;
  onLogRow: (tableId: string, row: Record<string, number | string | null>) => void;
  onReplaceRows: (tableId: string, rows: Array<Record<string, number | string | null>>) => void;
  onStepComplete: (stepId: string) => void;
  onFaultTrigger: (mistakeId: string, message: string) => void;
  onClearFault: () => void;
}

export interface SimulationHandle {
  dispose: () => void;
  reset: (newSeed?: number) => void;
}

export type SimulationLoader = () => Promise<{
  mount: (ctx: SimulationMountContext) => SimulationHandle;
}>;

/**
 * Maps `simulation.engineId` from JSON data to lazy-loaded simulation modules.
 * Dynamic imports keep the initial portal bundle small and split each bench into its own chunk.
 */
const registry = new Map<string, SimulationLoader>([
  // Physics (042)
  ['physics/ohms-law', () => import('./physics/ohmsLaw')],
  ['physics/prism-deviation', () => import('./physics/prismDeviation')],
  ['physics/concave-mirror', () => import('./physics/concaveMirror')],
  ['physics/metre-bridge', () => import('./physics/metreBridge')],
  ['physics/galvanometer-half-defl', () => import('./physics/galvanometerHalfDefl')],
  ['physics/potentiometer-internal', () => import('./physics/potentiometerInternal')],
  ['physics/liquid-ri-convex-lens', () => import('./physics/liquidRiConvexLens')],

  // Chemistry (043)
  ['chemistry/thiosulphate-kinetics', () => import('./chemistry/thiosulphateKinetics')],
  ['chemistry/enthalpy-neutralization', () => import('./chemistry/enthalpyNeutralization')],
  ['chemistry/cation-chromatography', () => import('./chemistry/cationChromatography')],
  ['chemistry/prep-mohrs-salt', () => import('./chemistry/doubleSaltPrep')],
  ['chemistry/prep-potash-alum', () => import('./chemistry/doubleSaltPrep')],
  ['chemistry/fg-carboxylic', () => import('./chemistry/functionalGroupLab')],
  ['chemistry/fg-alcoholic', () => import('./chemistry/functionalGroupLab')],
  ['chemistry/fg-aldehydic', () => import('./chemistry/functionalGroupLab')],
  ['chemistry/kmno4-oxalic-titration', () => import('./chemistry/kmno4Titration')],
  ['chemistry/kmno4-mohrs-titration', () => import('./chemistry/kmno4MohrsTitration')],
  ['chemistry/salt-analysis', () => import('./chemistry/saltAnalysis')],

  // Biology (044)
  ['biology/pollen-germination-slide', () => import('./biology/pollenGerminationSlide')],
  ['biology/onion-mitosis', () => import('./biology/onionMitosis')],
  ['biology/dna-isolation', () => import('./biology/dnaIsolation')],
  ['biology/pollen-germination-stigma', () => import('./biology/pollenGerminationStigma')],
  ['biology/gamete-development', () => import('./biology/gameteDevelopment')],
  ['biology/controlled-pollination', () => import('./biology/controlledPollination')],
  ['biology/symbiotic-associations', () => import('./biology/symbioticAssociations')],
]);

export function registerSimulation(engineId: string, loader: SimulationLoader): void {
  registry.set(engineId, loader);
}

export function hasSimulation(engineId: string): boolean {
  return registry.has(engineId);
}

export async function loadSimulation(engineId: string): Promise<SimulationLoader | null> {
  return registry.get(engineId) ?? null;
}

export function listRegisteredSimulations(): string[] {
  return [...registry.keys()].sort();
}
