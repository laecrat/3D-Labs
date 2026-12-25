# AGENTS.md — CBSE Class 12 PCB Virtual Practical Portal

Project instructions and accuracy guardrails for all agents and contributors working on this repository.

## 1. Project Overview

- **Goal:** A static, offline-friendly web application for practicing **Class 12 CBSE Physics (042), Chemistry (043), and Biology (044)** practicals, activities, and spotting exercises.
- **Hosting:** Runs both locally and on **GitHub Pages** as a purely static build. No backend server, no database, no runtime API keys, and no external `.glb` 3D model dependencies.
- **Core Stack:** **Vite + Vanilla TypeScript** with HTML5 **2D Canvas / SVG** as the primary interactive lab renderer. Procedural **Three.js** 3D is optional and strictly reserved for practicals where spatial depth materially helps (geometry built procedurally in code — never requiring external `.glb`/`.gltf` files).
- **Persistence:** Client-side `localStorage` only (versioned schema, graceful fallback if storage is disabled/full, JSON export/import for backups).

## 2. Folder Structure

```text
Practical-Protal/
├── AGENTS.md                       # Project rules (this file)
├── docs/
│   └── blueprint.md                # Full architecture, syllabus map, schemas, and pilot specs
├── index.html                      # App shell (relative asset links)
├── package.json
├── tsconfig.json
├── vite.config.ts                  # Sets `base: './'` for GitHub Pages subpath safety
├── public/
│   └── favicon.svg                 # Static assets only (no large binary models)
├── schemas/
│   ├── common.schema.json          # Shared 5-part practical envelope (Draft 2020-12)
│   ├── physics.schema.json         # Physics-specific lab/instrument extensions
│   ├── chemistry.schema.json       # Chemistry-specific reagent/titration/salt extensions
│   └── biology.schema.json         # Biology-specific slide/microscope/spotting extensions
├── scripts/
│   └── validate-data.ts            # Schema + semantic sanity validator (runs in CI & pre-build)
├── src/
│   ├── main.ts                     # Bootstraps router, theme, storage, and shell
│   ├── styles/
│   │   ├── tokens.css              # Design tokens (colors, typography, spacing, dark/light)
│   │   ├── layout.css              # Responsive shell, sidebar/catalog, 5-tab layout
│   │   └── print.css               # Print-friendly practical record output
│   ├── data/
│   │   ├── physics.json            # All Physics 042 practicals & activities
│   │   ├── chemistry.json          # All Chemistry 043 practicals, titrations & salt tests
│   │   └── biology.json            # All Biology 044 experiments & spotting items
│   ├── types/
│   │   ├── practical.ts            # TypeScript interfaces matching schemas/
│   │   └── progress.ts             # localStorage progress & attempt record types
│   ├── core/
│   │   ├── router.ts               # Hash-based router (#/physics/<id>/lab) for GH Pages safety
│   │   ├── storage.ts              # Versioned localStorage wrapper + migrations + export/import
│   │   ├── validation.ts           # Runtime guards and numeric/sig-fig helpers
│   │   ├── math.ts                 # Linear regression, slope/intercept, error propagation, PRNG
│   │   └── renderer.ts             # HiDPI (DPR) canvas helper, pointer/touch utilities
│   ├── ui/
│   │   ├── home.ts                 # Subject dashboard & progress overview
│   │   ├── catalog.ts              # Filterable list (subject, type, completion status)
│   │   ├── practicalView.ts        # 5-tab practical container
│   │   ├── tabs/
│   │   │   ├── aimTab.ts           # Tab 1: Aim, Apparatus & Precautions
│   │   │   ├── theoryTab.ts        # Tab 2: Theory & Formulas
│   │   │   ├── labTab.ts           # Tab 3: Interactive Lab host
│   │   │   ├── observationsTab.ts  # Tab 4: Observations, Calculations & Graphs
│   │   │   └── vivaTab.ts          # Tab 5: Viva Voce & Common Mistakes
│   │   └── components/
│   │       ├── dataTable.ts        # Editable/auto-logged observation tables
│   │       ├── graphCanvas.ts      # Crisp SVG/Canvas plotting (V-I, u-v, titration, bar chart)
│   │       ├── quizCard.ts         # Viva quiz with instant examiner-style feedback
│   │       └── progressBadge.ts
│   └── sims/
│       ├── registry.ts             # Maps simulation `engineId` -> lazy module loader
│       ├── physics/                # Procedural Physics engines (e.g. ohmsLaw.ts)
│       ├── chemistry/              # Procedural Chemistry engines (e.g. kmno4Titration.ts)
│       └── biology/                # Procedural Biology engines (e.g. onionMitosis.ts)
└── .github/
    └── workflows/
        └── deploy.yml              # Build, validate, and deploy `dist/` to GitHub Pages
```

### Architectural Boundaries
- **Data vs. Engine Separation:** Syllabus text, formulas, viva questions, precautions, constants, and realistic ranges belong strictly in `src/data/*.json`. Interactive physics/chemistry/biology simulation logic lives in `src/sims/`.
- **Lazy Simulation Loading:** Register every simulation module in `src/sims/registry.ts` using dynamic `import()` so initial page load stays fast even as the catalog grows.
- **No Unnecessary Dependencies:** Prefer native browser APIs (Canvas 2D, SVG, Web Crypto / seeded PRNG, Pointer Events). Only add runtime libraries when clearly justified (e.g., `three` only if a specific 3D lab needs it, lazy-loaded in its own chunk).

## 3. Static GitHub Pages Compatibility Rules

1. **Relative Paths Only:** Configure `vite.config.ts` with `base: './'`. Never use leading-slash absolute asset paths like `/assets/foo.svg` or `/data/physics.json`.
2. **Hash Routing Only:** Use hash routes (`#/`, `#/physics`, `#/physics/<id>/<tab>`). Do not use History API root-relative paths (`/physics/...`), which return 404 on GitHub Pages refresh without server rewrites.
3. **JSON Bundling / Importing:** Import or dynamically import `src/data/*.json` through Vite (or fetch relative to `import.meta.env.BASE_URL`). Never fetch from an external domain or hardcode `localhost`.
4. **Offline-Safe Fonts & Assets:** Prefer system/local fonts and procedural SVG/Canvas graphics. Do not depend on third-party CDNs for core simulation visuals, icons, or math rendering that would break offline.
5. **No Server-Side Features:** Zero API routes, zero server-side rendering, zero environment secrets in client code.
6. **Build Output:** `npm run build` must output a completely self-contained `dist/` folder deployable directly via `actions/deploy-pages`.

## 4. Local Preview & Verification Commands

Run these from the repository root once scaffolding is in place:

| Purpose | Command |
| :--- | :--- |
| Install dependencies | `npm install` |
| Start local dev server (HMR) | `npm run dev` |
| Validate JSON data & schemas | `npm run validate` |
| Type-check TypeScript | `npm run typecheck` |
| Production static build | `npm run build` |
| Preview built `dist/` locally | `npm run preview` |
| Quick static fallback (no Vite) | `python -m http.server 4173 --directory dist` |

Before claiming any task complete that touches data, schemas, UI, or simulations, run:
```bash
npm run validate && npm run typecheck && npm run build
```

## 5. CBSE Class 12 Accuracy Rules

Accuracy matters more than visual flair. Every practical must be defensible in front of a CBSE external examiner.

### 5.1 Official Syllabus Alignment
- Align strictly with the current **CBSE Class 12 Practical Syllabus** for:
  - **Physics (042)** — Section A experiments, Section B experiments, Section A & B activities
  - **Chemistry (043)** — Volumetric analysis, qualitative salt analysis, content-based experiments
  - **Biology (044)** — Part A experiments (major, minor, slide prep) and Part B spotting
- Record the verified syllabus session (e.g., `"2025-26"` or `"2026-27"`) in each practical's metadata.
- **Exclude deleted legacy topics** (e.g., Physics potentiometer and Zener diode experiments) unless explicitly marked as optional/legacy archive — never mix them into the active syllabus count.
- **Do not invent** syllabus experiments, apparatus steps, or salt-analysis tests. Verify against official `cbseacademic.nic.in` documents or NCERT Lab Manuals.

### 5.2 Standard Formulas, Sign Conventions & Constants
- Match NCERT / CBSE textbook notation and sign conventions exactly (e.g., Cartesian sign convention for mirrors/lenses: $u < 0$, convex lens $f > 0$, concave mirror $f < 0$; $n$-factor stoichiometry for redox titrations).
- Store physical/chemical constants with stated values and units inside data definitions or shared typed constants:
  - e.g., $M(\text{H}_2\text{C}_2\text{O}_4 \cdot 2\text{H}_2\text{O}) = 126.07\text{ g mol}^{-1}$ (note CBSE rounding $126\text{ g mol}^{-1}$ where appropriate)
  - $M(\text{KMnO}_4) = 158.04\text{ g mol}^{-1}$ (CBSE $158\text{ g mol}^{-1}$)
  - $M(\text{Mohr's salt}) = 392.14\text{ g mol}^{-1}$ (CBSE $392\text{ g mol}^{-1}$)
  - Standard resistivity at $\approx 25\ ^\circ\text{C}$: Nichrome $\approx 1.0\text{–}1.1 \times 10^{-6}\ \Omega\cdot\text{m}$, Constantan $\approx 4.9 \times 10^{-7}\ \Omega\cdot\text{m}$, Manganin $\approx 4.4 \times 10^{-7}\ \Omega\cdot\text{m}$.
- Cross-check balanced ionic and molecular equations for every Chemistry practical.

### 5.3 Realistic Observation Ranges & Experimental Error
- Simulated readings must snap to the **real instrument's least count** (e.g., screw gauge $0.01\text{ mm}$, meter scale $0.1\text{ cm}$, burette $0.1\text{ mL}$, ammeter $0.01\text{ A}$ or $0.02\text{ A}$, voltmeter $0.05\text{ V}$ or $0.1\text{ V}$).
- Model **realistic experimental imperfections** (small Gaussian measurement noise, optional zero error, parallax offset, slight temperature drift) using a **seeded PRNG** so runs feel authentic while remaining reproducible for testing.
- Never produce mathematically "too perfect" zero-variance rows across all trials. Every simulated reading must stay within CBSE-plausible lab tolerances (e.g., concordant titration readings within $\pm 0.1\text{ mL}$; calculated wire resistivity within $\pm 5\%$–$10\%$ of nominal value under good technique).
- Include explicit **valid parameter bounds** (`min`, `max`, `typical`, `tolerancePercent`) in JSON so the validator can catch bad data.

### 5.4 SI Units & Significant Figures
- Display SI units on **every** input control, live instrument readout, table column header, calculation step, graph axis label, and final result statement.
- Use practical lab sub-units consistently during measurement (e.g., `cm`, `mm`, `mL`, `g`), then explicitly show the **conversion to SI units** (`m`, `L` / `m³`, `kg`) before final formulas (e.g., $\rho$ in $\Omega\cdot\text{m}$, strength in $\text{g L}^{-1}$ or $\text{kg m}^{-3}$).
- Format numbers to match instrument precision and **significant-figure rules**:
  - Preserve trailing zeros in readings (e.g., `20.0 mL`, `0.50 m`, `1.20 A`, never `20 mL` or `1.2 A`).
  - Keep intermediate calculations to 1–2 extra guard digits and round final results to match the least precise measurement (typically 2–3 significant figures for Class 12 lab calculations).
  - Never expose raw floating-point artifacts like `19.999999999999996` or `0.30000000000000004`.

### 5.5 Viva Voce Questions
- Every practical requires a balanced set of viva questions (target **8–12** for full experiments, **5–8** for activities/spotting) covering:
  - **Recall:** Definitions, units, formulas, reagents, staining dyes
  - **Conceptual:** *Why* a step is performed (e.g., why dilute $\text{H}_2\text{SO}_4$ instead of $\text{HCl}$ in $\text{KMnO}_4$ titration; why heating to $60\text{–}70\ ^\circ\text{C}$; why oil immersion/acetocarmine)
  - **Instrument / Error:** Least count, zero error, parallax, effect of common mistakes on final result (increases/decreases/no effect)
  - **Application:** Real-world relevance or CBSE exam follow-ups
- Keep answers concise (1–3 sentences), accurate, and phrased the way a CBSE examiner expects to hear them.

### 5.6 Common Lab Mistakes & Precautions
- Every precaution must state *what* to do **and briefly *why***.
- Every common mistake must specify:
  - What went wrong
  - Observable symptom / effect on reading or result
  - How to avoid or recover from it
- Whenever feasible, wire common mistakes directly into the Interactive Lab (e.g., leaving the plug key closed heats the wire and bends the V–I curve; titrating cold oxalic acid slows decolorization; overshooting adds excess $\text{KMnO}_4$; forgetting to remove air bubbles from the burette nozzle skews the reading; viewing a slide out of focus or misidentifying chromosome phases).

## 6. Rendering, UX & Accessibility Standards

- **HiDPI Rendering:** Always scale HTML5 `<canvas>` backing stores by `window.devicePixelRatio` and handle `ResizeObserver` cleanly.
- **Pointer & Keyboard:** Support mouse, touch, and keyboard controls (with ARIA labels and focus outlines) for interactive knobs, sliders, switches, stopcocks, and stage pans.
- **No External `.glb` Files:** All visual instruments, glassware, optical benches, circuit boards, cells, and specimens must be rendered procedurally in 2D Canvas/SVG (or procedural Three.js geometry when explicitly warranted).
- **Colorblind-Safe & Clear Visuals:** Pair color cues (e.g., pink titration endpoint, wire polarity, chromosome staining) with labels, tooltips, or numeric readouts.
- **Responsive Layout:** Usable on desktop laptops, tablets, and mobile phones (minimum 360px viewport width for reading/viva/tables; clean scroll/zoom affordance for lab benches).

## 7. Data Integrity & Agent Workflow Rules

1. **Always Validate JSON:** Any edit to `src/data/*.json` or `schemas/*.json` must pass `npm run validate` (both JSON Schema Draft 2020-12 checks and semantic checks like unique IDs, valid formula variable references, finite numeric bounds, and non-empty viva/mistake arrays).
2. **Never Hardcode Duplicate Content:** Do not duplicate practical text/formulas inside simulation TypeScript files; read labels, tolerances, and constants from the practical JSON entry.
3. **Scoped Edits:** Keep changes focused on the requested practical or module. Avoid refactoring unrelated simulations.
4. **Update Documentation:** When changing schema fields, folder layout, or pilot selections, update `docs/blueprint.md` and `schemas/` in the same change.
5. **Respect `localStorage` Versioning:** Never break existing saved student progress silently — bump `schemaVersion` and write a migration function in `src/core/storage.ts`.
