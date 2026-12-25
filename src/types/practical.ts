export type SubjectKey = 'physics' | 'chemistry' | 'biology';

export type PracticalCategory =
  | 'experiment'
  | 'activity'
  | 'spotting'
  | 'volumetric'
  | 'salt-analysis'
  | 'content-based';

export type PracticalDifficulty = 'foundational' | 'standard' | 'advanced';

export type PracticalTab = 'aim' | 'theory' | 'lab' | 'observations' | 'viva';

export interface ApparatusItem {
  name: string;
  spec?: string;
  quantity?: number;
}

export interface PrecautionItem {
  text: string;
  reason: string;
}

export interface KeyConcept {
  term: string;
  definition: string;
}

export interface FormulaVariable {
  symbol: string;
  meaning: string;
  unit: string;
}

export interface FormulaItem {
  id: string;
  label: string;
  expression: string;
  asciiFormula: string;
  variables: FormulaVariable[];
}

export interface TheorySection {
  summary: string;
  keyConcepts: KeyConcept[];
  formulas: FormulaItem[];
  diagramId?: string;
}

export interface GuidedStep {
  id: string;
  instruction: string;
  hint?: string;
}

export interface SimulationConfig {
  engineId: string;
  renderer: 'canvas2d' | 'svg' | 'hybrid-threejs';
  status?: 'planned' | 'ready';
  defaultSeed: number;
  guidedSteps: GuidedStep[];
  faultIds: string[];
}

export interface ObservationColumn {
  key: string;
  label: string;
  unit: string;
  sigFigs?: number;
  decimalPlaces?: number;
  computed?: boolean;
  range?: { min: number; max: number };
}

export interface ObservationTableDef {
  id: string;
  title: string;
  minRows: number;
  columns: ObservationColumn[];
}

export interface CalculationDef {
  id: string;
  label: string;
  formulaRef: string;
  resultUnit: string;
  expectedTolerancePercent: number;
  decimalPlaces: number;
}

export interface GraphDef {
  id: string;
  type: 'scatter-line' | 'curve' | 'bar' | 'histogram';
  title: string;
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  fit?: 'linear-origin' | 'linear-free' | 'smooth' | 'none';
  referenceNote?: string;
}

export interface ObservationsSection {
  tables: ObservationTableDef[];
  calculations: CalculationDef[];
  graph?: GraphDef;
  resultTemplate: string;
}

export interface VivaQuestion {
  id: string;
  type: 'recall' | 'conceptual' | 'instrument-error' | 'application';
  question: string;
  answer: string;
  options?: string[];
  correctIndex?: number;
}

export interface CommonMistake {
  id: string;
  mistake: string;
  effect: string;
  fix: string;
  detectableInLab: boolean;
}

export interface PhysicsInstrument {
  name: string;
  unit: string;
  range: [number, number];
  leastCount: number;
  zeroErrorRange?: [number, number];
}

export interface PhysicsMaterial {
  name: string;
  resistivityOhmM: number;
  tempCoeffPerK: number;
  typicalDiameterMm: number;
  lengthRangeM: [number, number];
}

export interface PhysicsExtension {
  instruments: PhysicsInstrument[];
  materials?: PhysicsMaterial[];
  signConvention?: string;
  graphTarget?: string;
}

export interface ChemistryEquation {
  molecular: string;
  ionic?: string;
  type: string;
}

export interface ChemistryReagent {
  name: string;
  formula: string;
  concentration?: string;
  molarMassGPerMol?: number;
  role: string;
  hazardLevel?: 'low' | 'moderate' | 'high';
}

export interface TitrationConfig {
  titrant: string;
  analyte: string;
  indicatorType: 'self' | 'external';
  nFactorTitrant: number;
  nFactorAnalyte: number;
  targetTempC?: [number, number];
  endpointColorDesc: string;
  overshootColorDesc: string;
  buretteLeastCountMl: number;
  concordantToleranceMl: number;
}

export interface SaltTestEntry {
  ion: string;
  group: string;
  preliminaryTests: string[];
  confirmatoryTests: string[];
  precipitateOrGasColor: string;
}

export interface ChemistryExtension {
  equations: ChemistryEquation[];
  reagents: ChemistryReagent[];
  titrationConfig?: TitrationConfig;
  saltTestMatrix?: SaltTestEntry[];
}

export interface BiologySpecimen {
  commonName: string;
  scientificName?: string;
  tissueOrPart?: string;
  magnificationRange?: number[];
}

export interface BiologyPrepStep {
  step: string;
  reagent?: string;
  durationNote: string;
}

export interface DiagnosticStage {
  id: string;
  label: string;
  keyFeatures: string[];
  typicalProportionRange?: [number, number];
}

export interface BiologyExtension {
  specimen: BiologySpecimen;
  preparationSteps?: BiologyPrepStep[];
  diagnosticStages: DiagnosticStage[];
  salientComments?: string[];
}

export interface PracticalBase {
  id: string;
  subject: SubjectKey;
  category: PracticalCategory;
  section: string;
  order: number;
  isPilot?: boolean;
  title: string;
  shortTitle: string;
  marksWeight?: number;
  difficulty: PracticalDifficulty;
  estimatedMinutes: number;
  syllabusRef: string;
  aim: string;
  apparatus: ApparatusItem[];
  safetyNotes?: string[];
  precautions: PrecautionItem[];
  theory: TheorySection;
  simulation: SimulationConfig;
  observations: ObservationsSection;
  viva: VivaQuestion[];
  commonMistakes: CommonMistake[];
}

export interface PhysicsPractical extends PracticalBase {
  subject: 'physics';
  physicsExtension: PhysicsExtension;
}

export interface ChemistryPractical extends PracticalBase {
  subject: 'chemistry';
  chemistryExtension: ChemistryExtension;
}

export interface BiologyPractical extends PracticalBase {
  subject: 'biology';
  biologyExtension: BiologyExtension;
}

export type AnyPractical = PhysicsPractical | ChemistryPractical | BiologyPractical;

export interface SubjectCatalog<T extends AnyPractical = AnyPractical> {
  schemaVersion: string;
  subject: SubjectKey;
  subjectCode: '042' | '043' | '044';
  syllabusSession: string;
  marksTotal: 30;
  practicals: T[];
}

export const PRACTICAL_TABS: Array<{ id: PracticalTab; num: string; label: string; shortLabel: string }> = [
  { id: 'aim', num: '1', label: 'Aim & Precautions', shortLabel: 'Aim' },
  { id: 'theory', num: '2', label: 'Theory & Formulas', shortLabel: 'Theory' },
  { id: 'lab', num: '3', label: 'Interactive Lab', shortLabel: 'Lab' },
  { id: 'observations', num: '4', label: 'Observations & Graphs', shortLabel: 'Data' },
  { id: 'viva', num: '5', label: 'Viva & Mistakes', shortLabel: 'Viva' },
];

export const SUBJECT_META: Record<
  SubjectKey,
  { name: string; code: '042' | '043' | '044'; accent: string; tagline: string }
> = {
  physics: {
    name: 'Physics',
    code: '042',
    accent: 'var(--subject-physics)',
    tagline: 'Electricity, Magnetism, Ray Optics & Semiconductors',
  },
  chemistry: {
    name: 'Chemistry',
    code: '043',
    accent: 'var(--subject-chemistry)',
    tagline: 'Volumetric Analysis, Salt Analysis & Content-Based Labs',
  },
  biology: {
    name: 'Biology',
    code: '044',
    accent: 'var(--subject-biology)',
    tagline: 'Slide Preparation, Ecology Experiments & Spotting',
  },
};
