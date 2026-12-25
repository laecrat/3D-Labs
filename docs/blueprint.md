# CBSE Class 12 PCB Virtual Practical Portal — Blueprint

> **Status:** Planning & Architecture Draft (pre-implementation)  
> **Stack:** Vite + Vanilla TypeScript · HTML5 2D Canvas / SVG (optional procedural Three.js 3D) · Static GitHub Pages  
> **Syllabus Target:** CBSE Class 12 — Physics (042), Chemistry (043), Biology (044)  
> **3D Asset Policy:** Zero external `.glb`/`.gltf` files; all apparatus and specimens are procedurally rendered.

---

## 1. Architecture Overview

The app is a fast, static, client-side Single Page Application (SPA) with hash routing and versioned `localStorage` persistence.

```mermaid
flowchart LR
    U["Student Browser (Desktop / Tablet / Mobile)"] --> Shell["App Shell (index.html + Hash Router)"]
    Shell --> Data["Static JSON Catalog (physics.json, chemistry.json, biology.json)"]
    Shell --> Store["localStorage Progress Store (cbse-lab:v1:progress)"]
    Shell --> View["5-Tab Practical View"]
    View --> T1["1. Aim, Apparatus & Precautions"]
    View --> T2["2. Theory & Formulas"]
    View --> T3["3. Interactive Lab (Lazy Canvas/SVG Engine)"]
    View --> T4["4. Observations, Calculations & Graphs"]
    View --> T5["5. Viva Voce & Common Mistakes"]
    T3 <-->|"Auto-logged trials & fault events"| T4
    T3 -->|"Fault triggers"| T5
    Schemas["schemas/*.schema.json + scripts/validate-data.ts"] -.->|"Build/CI Gate"| Data
```

### Core Design Goals
- **Board-exam fidelity:** Mirrors real CBSE practical procedures, least counts, color endpoints, calculations, graphs, and viva questions.
- **Hands-on mistake learning:** Students can make realistic lab errors (parallax, wrong range, cold titration, overshooting, unfocused microscope) and see the consequence before the board exam.
- **Static & portable:** Runs straight out of `dist/` locally (`npm run preview` or `python -m http.server`) and on GitHub Pages (`base: './'`, hash routing).
- **Accessible & lightweight:** Fast on school laptops and mid-range phones; procedural graphics mean tiny bundle sizes and instant offline reliability.

---

## 2. Class 12 CBSE Syllabus Coverage

All items below are aligned with CBSE Class 12 official practical guidelines (verify minor wording changes against the active academic year's `cbseacademic.nic.in` PDF whenever adding new entries).

### 2.1 Physics (Subject Code: 042) — 30 Marks

**Evaluation Scheme:** Two experiments (1 from Sec A + 1 from Sec B): 7 + 7 = **14** · Practical record (min. 8 exp + 6 activities): **5** · One activity: **3** · Investigatory project: **3** · Viva voce: **5**.

#### Section A — Experiments (Electricity & Magnetism)
1. **Ohm's Law & Resistivity** *(Pilot)* — Determine resistivity of two or three wires by plotting a graph for potential difference versus current.
2. **Metre Bridge (Unknown Resistance)** — Find resistance of a given wire / standard resistor using a metre bridge.
3. **Metre Bridge (Combination Laws)** — Verify laws of combination of resistances (series and parallel) using a metre bridge.
4. **Galvanometer Half-Deflection** — Determine resistance of a galvanometer by half-deflection method and find its figure of merit.
5. **Conversion of Galvanometer** — Convert a galvanometer into a voltmeter / ammeter of desired range and verify the same.
6. **Sonometer (AC Frequency)** — Find frequency of AC mains using a sonometer.

#### Section B — Experiments (Optics & Modern Physics)
1. **Concave Mirror** — Find $v$ for different values of $u$ and determine focal length.
2. **Convex Mirror** — Find focal length of a convex mirror using a convex lens.
3. **Convex Lens** — Find focal length of a convex lens by plotting $u\text{–}v$ and $1/u\text{–}1/v$ graphs.
4. **Concave Lens** — Find focal length of a concave lens using a convex lens.
5. **Glass Prism** — Determine angle of minimum deviation ($\delta_m$) by plotting angle of incidence ($i$) vs. deviation ($\delta$).
6. **Glass Slab (Travelling Microscope)** — Determine refractive index of a glass slab using a travelling microscope.
7. **Liquid Refractive Index (Convex Lens & Plane Mirror)** — Find refractive index of a liquid using a convex lens and plane mirror (requires spherometer $R$).
8. **Liquid Refractive Index (Concave Mirror)** — Find refractive index of a liquid using a concave mirror.
9. **p–n Junction Diode** — Draw the $I\text{–}V$ characteristic curve in forward and reverse bias.

#### Section A — Activities
1. Measure resistance and impedance of an inductor with/without an iron core.
2. Measure resistance, AC/DC voltage, AC current, and check continuity using a multimeter.
3. Assemble a household circuit (3 bulbs, 3 switches, fuse, power source).
4. Assemble the components of a given electrical circuit.
5. Study variation in potential drop with length of a wire for a steady current.
6. Draw a given open circuit diagram, mark wrongly connected components, correct it, and redraw.

#### Section B — Activities
1. Identify a diode, LED, transistor, IC, resistor, and capacitor from a mixed collection.
2. Observe diffraction of light due to a thin slit.
3. Obtain a lens combination with specified focal length using two lenses from a given set.
4. Additional standard CBSE Sec B optics activities *(verify active circular before implementation)*: refraction & lateral deviation across a glass slab; nature/size of image formed by convex lens / concave mirror using candle & screen; check whether a diode/LED conducts unidirectionally using a multimeter.

> **Excluded Legacy Topics (do not mix into active syllabus):** Potentiometer (EMF comparison, internal resistance) and Zener diode reverse characteristics were removed from recent CBSE Class 12 curricula.

---

### 2.2 Chemistry (Subject Code: 043) — 30 Marks

**Evaluation Scheme:** Volumetric analysis: **8** · Salt analysis: **8** · Content-based experiment: **6** · Project work: **4** · Class record & viva voce: **4**.

#### A. Volumetric Analysis (Titrations)
1. **$\text{KMnO}_4$ vs. Oxalic Acid** *(Pilot)* — Determine concentration/molarity of $\text{KMnO}_4$ by titrating against standard hydrated oxalic acid ($\text{H}_2\text{C}_2\text{O}_4 \cdot 2\text{H}_2\text{O}$).
2. **$\text{KMnO}_4$ vs. Mohr's Salt** — Determine concentration/molarity of $\text{KMnO}_4$ by titrating against standard ferrous ammonium sulphate ($\text{FeSO}_4\cdot(\text{NH}_4)_2\text{SO}_4\cdot 6\text{H}_2\text{O}$).

*(Both include standard solution preparation by weighing into a $250\text{ mL}$ volumetric flask.)*

#### B. Qualitative Salt Analysis (1 Cation + 1 Anion; insoluble salts excluded)
- **Cations (13):** $\text{NH}_4^+$ (Group 0), $\text{Pb}^{2+}$ (I & II), $\text{Cu}^{2+}$ (II), $\text{Al}^{3+}, \text{Fe}^{3+}$ (III), $\text{Zn}^{2+}, \text{Mn}^{2+}, \text{Ni}^{2+}, \text{Co}^{2+}$ (IV), $\text{Ba}^{2+}, \text{Sr}^{2+}, \text{Ca}^{2+}$ (V), $\text{Mg}^{2+}$ (VI).
- **Anions (10):** $\text{CO}_3^{2-}, \text{S}^{2-}, \text{SO}_3^{2-}, \text{NO}_2^-$ (dil. $\text{H}_2\text{SO}_4$ group), $\text{Cl}^-, \text{Br}^-, \text{I}^-, \text{NO}_3^-$ (conc. $\text{H}_2\text{SO}_4$ group), $\text{SO}_4^{2-}, \text{PO}_4^{3-}$ (special/independent group). *(Check active CBSE PDF for acetate $\text{CH}_3\text{COO}^-$ inclusion if needed.)*

#### C. Content-Based Experiments
1. **Surface Chemistry:** Preparation of lyophilic sol (starch / egg albumin / gum) and lyophobic sol ($\text{Al(OH)}_3$ / $\text{Fe(OH)}_3$ / $\text{As}_2\text{S}_3$); effect of emulsifying agents on oil-water emulsions.
2. **Chromatography:** Paper chromatography separation of plant/flower pigments and $R_f$ calculation.
3. **Thermochemistry:** Enthalpy of dissolution ($\text{CuSO}_4$ / $\text{KNO}_3$) or enthalpy of neutralization ($\text{HCl} + \text{NaOH}$).
4. **Chemical Kinetics:** Effect of concentration and temperature on the reaction rate between $\text{Na}_2\text{S}_2\text{O}_3$ and $\text{HCl}$ (disappearing cross).
5. **Inorganic Preparation:** Double salt — Potash alum or Mohr's salt.
6. **Organic Preparation:** Acetanilide or dibenzal acetone.
7. **Organic Functional Group Tests:** Alcoholic, phenolic, aldehydic, ketonic, carboxylic, and primary amino groups.
8. **Foodstuff Tests:** Characteristic tests for carbohydrates, fats, and proteins.

---

### 2.3 Biology (Subject Code: 044) — 30 Marks

**Evaluation Scheme:** One major experiment (Part A): **5** · One minor experiment (Part A): **4** · Slide preparation (Part A): **5** · Spotting (Part B, 7 spots): **7** · Practical record + viva: **4** · Investigatory project + viva: **5**.

#### Part A — Experiments & Slide Preparation
1. **Pollen Germination** — Prepare a temporary mount to observe pollen germination.
2. **Quadrat Density** — Study plant population density by quadrat method.
3. **Quadrat Frequency** — Study plant population frequency by quadrat method.
4. **Mitosis in Onion Root Tip** *(Pilot)* — Prepare a temporary mount of onion root tip to study mitosis stages.
5. **DNA Isolation** — Isolate DNA from available plant material (spinach, green peas, papaya, banana).

#### Part B — Spotting (11 Core Topics)
1. Flowers adapted to pollination by different agencies (wind, insect, bird).
2. Pollen germination on stigma (permanent slide / SEM view).
3. Gamete development — T.S. of mammalian testis and T.S. of ovary.
4. Meiosis in onion bud cells or grasshopper testis.
5. T.S. of mammalian blastula.
6. Mendelian inheritance using seeds of different colours/sizes (monohybrid & dihybrid ratios).
7. Pedigree charts of genetic traits (rolling tongue, blood groups, widow's peak, ear lobes, colour blindness).
8. Controlled pollination — emasculation, tagging, and bagging.
9. Disease-causing organisms (*Ascaris*, *Entamoeba*, *Plasmodium*, ringworm fungus) + symptoms.
10. Xeric adaptations — 2 plants (e.g., *Opuntia*, *Acacia*) and 2 animals (e.g., kangaroo rat, camel/desert lizard).
11. Aquatic adaptations — 2 plants (e.g., *Hydrilla*, *Eichhornia*) and 2 animals (e.g., *Rohu* fish, frog/duck).

---

## 3. Universal 5-Part Structure for Every Practical

Every item in the portal — whether a full experiment, an activity, or a biology spot — maps consistently onto 5 tabs:

| Tab | Part | Full Experiment | Activity / Biology Spotting Adaptation |
| :--- | :--- | :--- | :--- |
| **1** | **Aim, Apparatus & Precautions** | Aim, required apparatus with ranges/least counts, materials/reagents, safety notes, precautions (each with *why*). | Aim, specimen/component list, lab handling & microscope/circuit precautions. |
| **2** | **Theory & Formulas** | Principle, labeled SVG diagram/schematic, equations/laws, sign conventions, variable table with SI units, balanced chemical equations (Chem) or cell-cycle/taxonomy notes (Bio). | Identification key, principle behind the activity/adaptation, diagnostic traits, expected visual diagram. |
| **3** | **Interactive Lab** | Full procedural 2D Canvas/SVG bench simulation (with optional procedural 3D), step checklist, realistic instruments, live mistake triggers & feedback. | Interactive identification/assembly bench (e.g., virtual multimeter probing, microscope pan/zoom across spotting slides, pedigree trait tracer, salt-test reagent rack). |
| **4** | **Observations, Calculations & Graphs** | Structured observation table (auto-logged from Lab OR manual practice entry), unit conversions, step-by-step worked & checked calculation evaluator, live plotted graph (V–I, u–v, titration curve, mitotic index bar chart), final result with SI unit & sig figs, print/export record view. | Structured observation/identification log (e.g., spot name, 4–5 salient features, labelled sketch checkpoints, quadrat/Mendelian ratio table, chi-square/percentage check). |
| **5** | **Viva Voce & Common Mistakes** | 8–12 tiered viva questions (quiz mode + study mode with examiner answers) and Common Lab Mistakes table (mistake, symptom/effect, prevention). | 5–8 targeted viva questions + common misidentification/wiring pitfalls. |

---

## 4. Data Schema (`physics.json`, `chemistry.json`, `biology.json`)

Each subject JSON file is a top-level envelope containing `meta` and an array of `practicals`.

### 4.1 Top-Level File Envelope

```json
{
  "schemaVersion": "1.0.0",
  "subject": "physics",
  "subjectCode": "042",
  "syllabusSession": "2025-26",
  "marksTotal": 30,
  "practicals": []
}
```

### 4.2 Shared Practical Schema (`schemas/common.schema.json`)

```ts
interface PracticalBase {
  id: string;                       // kebab-case unique key, e.g. "phy-exp-a1-ohms-law-resistivity"
  subject: 'physics' | 'chemistry' | 'biology';
  category: 'experiment' | 'activity' | 'spotting' | 'volumetric' | 'salt-analysis' | 'content-based';
  section: string;                  // e.g. "Section A", "Part B - Spotting"
  order: number;
  isPilot?: boolean;
  title: string;
  shortTitle: string;
  marksWeight?: number;             // Optional CBSE exam weight hint
  difficulty: 'foundational' | 'standard' | 'advanced';
  estimatedMinutes: number;
  syllabusRef: string;              // e.g. "CBSE 042 (2025-26) Sec A, Exp 1"

  // Part 1: Aim, Apparatus & Precautions
  aim: string;
  apparatus: Array<{
    name: string;
    spec?: string;                  // e.g. "Range 0–0.5 A, LC 0.01 A"
    quantity?: number;
  }>;
  safetyNotes?: string[];
  precautions: Array<{
    text: string;
    reason: string;
  }>;

  // Part 2: Theory & Formulas
  theory: {
    summary: string;                // Concise markdown-safe paragraphs
    keyConcepts: Array<{ term: string; definition: string }>;
    formulas: Array<{
      id: string;
      label: string;
      expression: string;           // Human/display math, e.g. "R = V / I"
      asciiFormula: string;         // Safe plain formula for accessibility/eval
      variables: Array<{
        symbol: string;
        meaning: string;
        unit: string;               // SI unit required
      }>;
    }>;
    diagramId?: string;             // Optional procedural SVG diagram ID
  };

  // Part 3: Interactive Lab binding
  simulation: {
    engineId: string;               // Registered in src/sims/registry.ts
    renderer: 'canvas2d' | 'svg' | 'hybrid-threejs';
    defaultSeed: number;
    guidedSteps: Array<{
      id: string;
      instruction: string;
      hint?: string;
    }>;
    faultIds: string[];             // Links interactive faults to commonMistakes[].id
  };

  // Part 4: Observations, Calculations & Graphs
  observations: {
    tables: Array<{
      id: string;
      title: string;
      minRows: number;
      columns: Array<{
        key: string;
        label: string;
        unit: string;
        sigFigs?: number;
        decimalPlaces?: number;
        computed?: boolean;
        range?: { min: number; max: number };
      }>;
    }>;
    calculations: Array<{
      id: string;
      label: string;
      formulaRef: string;           // Must match theory.formulas[].id
      resultUnit: string;
      expectedTolerancePercent: number;
      decimalPlaces: number;
    }>;
    graph?: {
      id: string;
      type: 'scatter-line' | 'curve' | 'bar' | 'histogram';
      title: string;
      xLabel: string;
      xUnit: string;
      yLabel: string;
      yUnit: string;
      fit?: 'linear-origin' | 'linear-free' | 'smooth' | 'none';
      referenceNote?: string;
    };
    resultTemplate: string;         // e.g. "Resistivity of wire A = {rhoA} Ω·m"
  };

  // Part 5: Viva Voce & Common Mistakes
  viva: Array<{
    id: string;
    type: 'recall' | 'conceptual' | 'instrument-error' | 'application';
    question: string;
    answer: string;
    options?: string[];             // Optional MCQ distractors for quiz mode
    correctIndex?: number;
  }>;
  commonMistakes: Array<{
    id: string;
    mistake: string;
    effect: string;                 // What happens to the reading/result
    fix: string;
    detectableInLab: boolean;
  }>;
}
```

### 4.3 Subject-Specific Extensions

1. **`physics.json` (`physicsExtension`)**
   - `instruments`: list with `name`, `unit`, `range: [min, max]`, `leastCount`, `zeroErrorRange`.
   - `materials`: presets (e.g., Nichrome, Constantan, Manganin) with `resistivityOhmM`, `tempCoeffPerK`, `typicalDiameterMm`, `lengthRangeM`.
   - `signConvention`: explicit string note for optics practicals.
   - `graphTarget`: e.g., expected slope relation (`"slope = R (Ω)"` or `"intercept = 1/f"`).

2. **`chemistry.json` (`chemistryExtension`)**
   - `equations`: `{ molecular: string; ionic?: string; type: string }[]`.
   - `reagents`: `{ name, formula, concentration?, molarMassGPerMol?, role, hazardLevel? }[]`.
   - `titrationConfig?`: `{ titrant, analyte, indicatorType: 'self' | 'external', nFactorTitrant, nFactorAnalyte, targetTempC?: [min, max], endpointColorDesc, overshootColorDesc, buretteLeastCountMl, concordantToleranceMl }`.
   - `saltTestMatrix?`: `{ ion, group, preliminaryTests[], confirmatoryTests[], precipitateOrGasColor }[]`.

3. **`biology.json` (`biologyExtension`)**
   - `specimen`: `{ commonName, scientificName?, tissueOrPart?, magnificationRange?: number[] }`.
   - `preparationSteps?`: stain/fixative/hydrolysis steps with realistic durations.
   - `diagnosticStages`: array of identifiable stages/features (e.g., Interphase, Prophase, Metaphase, Anaphase, Telophase) with `id`, `label`, `keyFeatures[]`, `typicalProportionRange: [min, max]`.
   - `salientComments?`: 4–5 board-exam spotting points required in the practical record.

### 4.4 Schema Validation Strategy (`schemas/` + `scripts/validate-data.ts`)

Every build and PR runs `npm run validate`, combining **structural** and **semantic** checks:

1. **Structural (JSON Schema Draft 2020-12 via `ajv` devDependency):**
   - Required fields, enum checks, non-empty arrays, strict `additionalProperties: false`.
   - Validates `physics.json` against `common.schema.json` + `physics.schema.json` (and likewise for Chemistry & Biology).
2. **Semantic Cross-Checks (TypeScript validator):**
   - All `practical.id`, `formula.id`, `table.id`, `viva.id`, and `mistake.id` values are globally unique (per file / per practical).
   - Every `calculations[].formulaRef` resolves to an existing `theory.formulas[].id`.
   - Every `simulation.faultIds[]` resolves to an existing `commonMistakes[].id`.
   - Every `simulation.engineId` is registered (or flagged `"planned"` for non-pilot catalog stubs).
   - Numeric bounds sanity: `range.min < range.max`, `leastCount > 0`, `decimalPlaces >= 0`, `proportionRange` sums realistically within `[0.8, 1.2]`.
   - SI unit check: warns if any formula variable or graph axis has an empty unit (except explicitly `"dimensionless"`).
   - Viva coverage check: full experiments must have ≥ 8 viva questions; activities/spotting must have ≥ 5.
   - Output summary table showing counts per subject/category and failing with non-zero exit code on any error.

---

## 5. 5-Tab Practical View & `localStorage` Progress Tracking

### 5.1 5-Tab Layout & UX

```text
+-----------------------------------------------------------------------+
| <- Physics (042)   Ohm's Law & Resistivity        [Status] [Print]    |
+-----------------------------------------------------------------------+
| [1. Aim & Safety] [2. Theory] [3. Interactive Lab] [4. Data & Graph] [5. Viva] |
+-----------------------------------------------------------------------+
|                                                                       |
|  Active Tab Content (URL synced: #/physics/phy-exp-a1.../lab)         |
|  - Tab 3 auto-saves recorded rows directly into Tab 4                 |
|  - Interactive lab faults show a link straight to Tab 5 mistakes      |
|  - Tab 4 supports manual entry mode (for classroom record checks)     |
|  - Sticky footer: Previous Tab  |  Mark Section Done  |  Next Tab     |
+-----------------------------------------------------------------------+
```

- **Keyboard navigation:** `1`–`5` (when not typing in an input) switch tabs; arrow keys move across tabs via ARIA `tablist` pattern.
- **Persistent state:** Refreshing the browser keeps the active tab, current observations, and viva score intact.
- **Print-ready record:** `print.css` formats Tabs 1, 2, and 4 into a neat CBSE-style practical record sheet.

### 5.2 `localStorage` Schema (`cbse-lab:v1:progress`)

Single versioned key per origin (plus a lightweight settings key `cbse-lab:v1:prefs` for theme/reduced-motion/unit-hint preferences).

```ts
interface ProgressStoreV1 {
  schemaVersion: 1;
  updatedAt: string;                      // ISO-8601 timestamp
  practicals: Record<string, PracticalProgress>;
}

interface PracticalProgress {
  status: 'not-started' | 'in-progress' | 'completed';
  lastTab: 'aim' | 'theory' | 'lab' | 'observations' | 'viva';
  tabsCompleted: {
    aim: boolean;
    theory: boolean;
    lab: boolean;
    observations: boolean;
    viva: boolean;
  };
  labState?: {
    seed: number;
    completedStepIds: string[];
    triggeredMistakeIds: string[];
    bestRunSummary?: Record<string, string | number>;
    completedAt?: string;
  };
  observations?: {
    tables: Record<string, Array<Record<string, number | string | null>>>;
    submittedResult?: string;
    withinTolerance?: boolean;
  };
  viva?: {
    attempts: number;
    bestScore: number;                    // 0..total
    totalQuestions: number;
    answeredIds: string[];
    missedIds: string[];
    lastAttemptAt?: string;
  };
  notes?: string;                         // Personal student notes
  timeSpentSeconds: number;
}
```

**Safety & Resilience:**
- Wrap all `localStorage.getItem` / `setItem` calls in `try/catch` (private mode / quota errors fall back to in-memory state with a subtle banner).
- Debounce writes (300 ms) during rapid lab dragging/typing.
- Provide **Export Progress (JSON)**, **Import Progress (JSON)**, and **Reset Current Practical / Reset All** controls.
- Bump `schemaVersion` with explicit migration functions whenever breaking changes occur.

---

## 6. Three Pilot Practicals (Procedural Rendering, Zero `.glb` Files)

All three pilots use crisp **HTML5 2D Canvas + SVG** (HiDPI scaled, pointer + keyboard accessible), deterministic seeded noise, and zero external 3D models or bitmaps.

### Pilot 1 — Physics (042): Ohm's Law & Resistivity of a Wire
- **ID:** `phy-exp-a1-ohms-law-resistivity` (`Section A, Exp 1`)
- **Renderer:** Procedural 2D Canvas benchtop + SVG schematic overlay (`canvas2d`)
- **Interactive Apparatus:**
  - Wire selector: **Nichrome** ($\rho \approx 1.00 \times 10^{-6}\ \Omega\cdot\text{m}$), **Constantan** ($\approx 4.9 \times 10^{-7}\ \Omega\cdot\text{m}$), **Manganin** ($\approx 4.4 \times 10^{-7}\ \Omega\cdot\text{m}$).
  - Battery eliminator (0–3 V / 0–6 V selector), plug key (toggle open/close), sliding rheostat (smooth drag + keyboard arrow keys), analog ammeter ($0\text{–}0.5\text{ A}$, LC $0.01\text{ A}$) and voltmeter ($0\text{–}3\text{ V}$, LC $0.05\text{ V}$) with parallax needle rendering and optional zero error.
  - Sub-tools modal: **Meter scale** (measure wire length $l$ in `cm`) and **Screw gauge** (measure wire diameter $d$ in 2 perpendicular directions with pitch $1\text{ mm}$, LC $0.01\text{ mm}$, zero error adjustment).
- **Physics Model:**
  - Nominal resistance $R_0 = \frac{4\rho l}{\pi d^2}$ (e.g., Nichrome $l = 0.50\text{ m}, d = 0.28\text{ mm} \Rightarrow R_0 \approx 8.1\ \Omega$; at $2.0\text{ V}$, $I \approx 0.25\text{ A}$).
  - Realistic Joule heating drift if plug key stays closed continuously or current exceeds safe limit (causes slight upward curvature in $V\text{–}I$ graph, teaching why key should only be closed while reading).
  - Polarity/connection checker: optional "Wire Circuit" guided mode (wrong series/parallel ammeter/voltmeter placement triggers realistic fault warning).
- **Observations, Calculations & Graph:**
  - Auto-log or manually enter $V$ (`V`), $I$ (`A`), screw gauge MSR/CSR (`mm`), corrected $d$ (`mm`), and length $l$ (`m`).
  - Live **$V\text{–}I$ scatter plot** with least-squares best-fit line, slope ($R = \Delta V / \Delta I$), mean resistance, and resistivity $\rho = \frac{R \pi d^2}{4l}$ ($\Omega\cdot\text{m}$).
- **Built-in Detectable Mistakes:** Left plug key closed (wire heating), reversed ammeter/voltmeter polarity, forgetting screw gauge zero error, connecting voltmeter in series, wrong range causing off-scale deflection.

### Pilot 2 — Chemistry (043): $\text{KMnO}_4$ vs. Standard Oxalic Acid Titration
- **ID:** `chem-vol-kmno4-oxalic` (`Volumetric Analysis, Exp 1`)
- **Renderer:** Procedural 2D Canvas titration bench with glass refraction gradients, animated meniscus zoom loupe, liquid waves, and pouring droplets (`canvas2d`)
- **Interactive Apparatus:**
  - **Stage A (Standard Solution Prep):** Digital weighing balance (target $1.576\text{ g}$ hydrated oxalic acid for $250\text{ mL}$ of $M/20$ [$0.050\text{ M}$] solution), funnel, wash bottle, and volumetric flask with calibration mark meniscus.
  - **Stage B (Titration Bench):** $50.0\text{ mL}$ burette (LC $0.1\text{ mL}$) with interactive stopcock (dropwise vs. stream flow + keyboard step), magnifying **meniscus zoom** (with simulated parallax toggle: eye level vs. high/low), $20.0\text{ mL}$ pipette, dilute $\text{H}_2\text{SO}_4$ dispenser (~20 mL / 1 test tube), conical flask with swirl action, and hot-plate / water bath ($25\text{–}90\ ^\circ\text{C}$, target $60\text{–}70\ ^\circ\text{C}$).
- **Chemistry Model:**
  - Balanced equation: $2\text{KMnO}_4 + 3\text{H}_2\text{SO}_4 + 5\text{H}_2\text{C}_2\text{O}_4 \to \text{K}_2\text{SO}_4 + 2\text{MnSO}_4 + 8\text{H}_2\text{O} + 10\text{CO}_2\uparrow$.
  - Stoichiometry: $\frac{M_1 V_1}{2} = \frac{M_2 V_2}{5}$ where $M_1 = M_{\text{KMnO}_4}$ (hidden seeded value $\approx 0.018\text{–}0.024\text{ M}$, giving $\approx 16\text{–}23\text{ mL}$ titre against $20.0\text{ mL}$ of $0.050\text{ M}$ oxalic acid).
  - Kinetic/temperature color model:
    - Below $55\ ^\circ\text{C}$: decolorization is sluggish and persistent pink appears prematurely.
    - Missing $\text{dil. H}_2\text{SO}_4$: brown $\text{MnO}_2$ precipitate / brownish turbidity forms!
    - At $60\text{–}70\ ^\circ\text{C}$ with acid: smooth fade from purple → colourless until equivalence point, then **permanent pale pink** persisting for $\ge 30\text{ s}$.
    - Overshoot ($> +0.2\text{ mL}$ past equivalence): deep magenta/purple colour with warning.
  - Strength calculation: $M_{\text{KMnO}_4} \times 158.04\text{ g L}^{-1}$.
- **Observations, Calculations & Graph:**
  - Concordant readings table (Rough + Trial 1–3: initial, final, volume used in `mL`; highlights concordant pair within $\pm 0.1\text{ mL}$).
  - Live progress/endpoint tracker curve (colour intensity / transmittance proxy vs. volume of $\text{KMnO}_4$ added).
  - Step-by-step molarity & strength calculator checking sig figs and units.
- **Built-in Detectable Mistakes:** Air bubble in burette tip, parallax error while reading upper meniscus of $\text{KMnO}_4$, forgetting $\text{H}_2\text{SO}_4$ (brown $\text{MnO}_2$), titrating cold/boiling solution, overshooting endpoint, not rinsing burette with $\text{KMnO}_4$.

### Pilot 3 — Biology (044): Mitosis in Onion Root Tip (*Allium cepa*)
- **ID:** `bio-exp-mitosis-onion-root` (`Part A, Slide Preparation`)
- **Renderer:** Procedural 2D Canvas compound microscope & meristematic cell field generator (`canvas2d`) — zero raster photos or `.glb` files required.
- **Interactive Apparatus:**
  - **Stage A (Slide Prep Sequence):** Quick interactive steps — cut root tip meristem (1–2 mm) → warm in $1\text{ M HCl}$ (hydrolysis/softening) → rinse → stain with **acetocarmine** → cover slip + gentle squash (with blotting paper) → remove excess stain. Skipping hydrolysis causes overlapping clumped cells; skipping stain leaves cells faint and low-contrast.
  - **Stage B (Virtual Compound Microscope):**
    - Objective turret: **10x** (low), **45x** (high), **100x** (oil immersion toggle).
    - **Coarse** and **Fine** focus knobs (real Gaussian/layer blur simulation with crisp optical sweet spot).
    - **Stage X/Y pan** (drag + arrow keys) across a wide seeded meristematic zone.
    - **Iris diaphragm / illumination** slider (brightness & contrast).
    - **Click-to-label / Tally tool:** Clicking a cell under 45x/100x lets the student classify its phase (Interphase / Prophase / Metaphase / Anaphase / Telophase) with instant hint/feedback in Practice Mode or blind scoring in Quiz Mode.
- **Procedural Cell Field Generator:**
  - Uses seeded Voronoi/jittered rectangular plant-cell grid (rigid cellulose cell walls, pink-red stained chromatin via acetocarmine palette).
  - Draws authentic stage morphologies:
    - **Interphase:** Intact nuclear membrane, diffuse chromatin + 1–2 nucleoli.
    - **Prophase:** Condensing beaded/thread-like chromosomes, fading nuclear envelope.
    - **Metaphase:** Thick X-shaped chromosomes aligned sharply at the equatorial plate + faint spindle fibers.
    - **Anaphase:** Sister chromatids separating and migrating to opposite poles (V/J/L shapes).
    - **Telophase:** Two daughter nuclear clusters + forming cell plate across equator.
  - Realistic mitotic distribution in active meristem: Interphase ~75–85%, Prophase ~8–14%, Metaphase ~2–4%, Anaphase ~1–3%, Telophase ~1–3% (mitotic index ~15–25%).
- **Observations, Calculations & Graph:**
  - Stage tally table (counts per field across 2–3 fields, total cells, percentage per stage).
  - Automatic / student-verified **Mitotic Index** calculator:
    $$\text{Mitotic Index (\%)} = \frac{P + M + A + T}{I + P + M + A + T} \times 100$$
  - Clean **bar chart** of stage distribution compared against typical textbook meristem ranges.
- **Built-in Detectable Mistakes:** Taking root cap/maturation zone instead of meristematic tip, forgetting HCl hydrolysis (clumped tissue), forgetting/over-staining acetocarmine, air bubble trapped under coverslip, viewing only at 10x without switching to 45x, confusing late anaphase with telophase.

---

## 7. Implementation Roadmap (After Blueprint Approval)

1. **Phase 0 — Scaffold & Validation:** Init Vite + Vanilla TS, `vite.config.ts` (`base: './'`), `schemas/*.schema.json`, `scripts/validate-data.ts`, `core/router.ts`, `core/storage.ts`, design tokens, and GitHub Pages workflow.
2. **Phase 1 — Shell & 5-Tab UI:** Home dashboard, filterable catalog, responsive 5-tab practical view, reusable observation table, graphing component, viva quiz card, and print stylesheet.
3. **Phase 2 — Three Pilot Practicals:** Build full JSON entries + procedural Canvas simulations for Ohm's Law, $\text{KMnO}_4$ vs. Oxalic Acid, and Onion Root Tip Mitosis; verify accuracy, sig figs, fault states, and mobile layout.
4. **Phase 3 — Catalog Expansion:** Populate remaining CBSE Class 12 experiments, activities, salt analysis matrix, and spotting modules iteratively while keeping `npm run validate && npm run typecheck && npm run build` green.
