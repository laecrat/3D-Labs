import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';

type SubjectKey = 'physics' | 'chemistry' | 'biology';

interface CatalogRecord {
  subject: SubjectKey;
  subjectCode: string;
  syllabusSession: string;
  practicals: Array<Record<string, unknown>>;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const schemasDir = path.join(rootDir, 'schemas');
const dataDir = path.join(rootDir, 'src', 'data');

const subjects: SubjectKey[] = ['physics', 'chemistry', 'biology'];

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function main(): void {
  const ajv = new Ajv2020({ allErrors: true, strict: false });

  const commonSchema = readJson(path.join(schemasDir, 'common.schema.json')) as object;
  ajv.addSchema(commonSchema);

  const validators = new Map<SubjectKey, ReturnType<typeof ajv.compile>>();
  for (const subject of subjects) {
    const schema = readJson(path.join(schemasDir, `${subject}.schema.json`)) as object;
    validators.set(subject, ajv.compile(schema));
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const globalIds = new Set<string>();
  const summaryRows: Array<{ subject: string; count: number; pilots: number; vivaTotal: number }> = [];

  for (const subject of subjects) {
    const filePath = path.join(dataDir, `${subject}.json`);
    if (!fs.existsSync(filePath)) {
      errors.push(`[${subject}] Missing data file: ${filePath}`);
      continue;
    }

    const raw = readJson(filePath);
    const validate = validators.get(subject);
    if (!validate) {
      errors.push(`[${subject}] Missing compiled validator`);
      continue;
    }

    const valid = validate(raw);
    if (!valid) {
      for (const err of validate.errors ?? []) {
        errors.push(`[${subject}.json] ${err.instancePath || '/'} ${err.message ?? 'schema error'}`);
      }
      continue;
    }

    const catalog = raw as CatalogRecord;
    let pilotCount = 0;
    let vivaTotal = 0;

    for (const p of catalog.practicals) {
      const id = String(p['id']);
      if (globalIds.has(id)) {
        errors.push(`[${subject}.json] Duplicate practical id: "${id}"`);
      }
      globalIds.add(id);

      if (p['isPilot'] === true) pilotCount += 1;

      const theory = p['theory'] as { formulas: Array<{ id: string; variables: Array<{ unit: string }> }> };
      const formulaIds = new Set<string>();
      for (const f of theory.formulas) {
        if (formulaIds.has(f.id)) {
          errors.push(`[${id}] Duplicate formula id: "${f.id}"`);
        }
        formulaIds.add(f.id);
        for (const v of f.variables) {
          if (!v.unit.trim()) {
            warnings.push(`[${id}] Empty unit on variable in formula "${f.id}"`);
          }
        }
      }

      const mistakes = p['commonMistakes'] as Array<{ id: string }>;
      const mistakeIds = new Set<string>();
      for (const m of mistakes) {
        if (mistakeIds.has(m.id)) {
          errors.push(`[${id}] Duplicate commonMistake id: "${m.id}"`);
        }
        mistakeIds.add(m.id);
      }

      const sim = p['simulation'] as { faultIds: string[]; status?: string };
      for (const faultId of sim.faultIds) {
        if (!mistakeIds.has(faultId)) {
          errors.push(`[${id}] simulation.faultId "${faultId}" does not match any commonMistakes[].id`);
        }
      }

      const observations = p['observations'] as {
        tables: Array<{
          id: string;
          columns: Array<{ key: string; range?: { min: number; max: number } }>;
        }>;
        calculations: Array<{ id: string; formulaRef: string }>;
      };

      const tableIds = new Set<string>();
      for (const table of observations.tables) {
        if (tableIds.has(table.id)) {
          errors.push(`[${id}] Duplicate observation table id: "${table.id}"`);
        }
        tableIds.add(table.id);
        const colKeys = new Set<string>();
        for (const col of table.columns) {
          if (colKeys.has(col.key)) {
            errors.push(`[${id}] Duplicate column key "${col.key}" in table "${table.id}"`);
          }
          colKeys.add(col.key);
          if (col.range && col.range.min >= col.range.max) {
            errors.push(`[${id}] Invalid range on "${table.id}.${col.key}": min (${col.range.min}) >= max (${col.range.max})`);
          }
        }
      }

      for (const calc of observations.calculations) {
        if (!formulaIds.has(calc.formulaRef)) {
          errors.push(`[${id}] Calculation "${calc.id}" references unknown formulaRef "${calc.formulaRef}"`);
        }
      }

      const viva = p['viva'] as Array<{ id: string; options?: string[]; correctIndex?: number }>;
      vivaTotal += viva.length;
      const vivaIds = new Set<string>();
      for (const q of viva) {
        if (vivaIds.has(q.id)) {
          errors.push(`[${id}] Duplicate viva id: "${q.id}"`);
        }
        vivaIds.add(q.id);
        if (q.options && q.correctIndex !== undefined && q.correctIndex >= q.options.length) {
          errors.push(`[${id}] Viva "${q.id}" correctIndex (${q.correctIndex}) out of range for ${q.options.length} options`);
        }
      }

      const category = String(p['category']);
      const isFull = category === 'experiment' || category === 'volumetric' || category === 'salt-analysis' || category === 'content-based';
      const minViva = isFull ? 8 : 5;
      if (viva.length < minViva) {
        warnings.push(`[${id}] Has ${viva.length} viva questions (target >= ${minViva} for ${category})`);
      }

      if (subject === 'physics') {
        const ext = p['physicsExtension'] as {
          instruments: Array<{ name: string; range: [number, number]; zeroErrorRange?: [number, number] }>;
          materials?: Array<{ name: string; lengthRangeM: [number, number] }>;
        };
        for (const inst of ext.instruments) {
          if (inst.range[0] >= inst.range[1]) {
            errors.push(`[${id}] Instrument "${inst.name}" has range min >= max`);
          }
          if (inst.zeroErrorRange && inst.zeroErrorRange[0] > inst.zeroErrorRange[1]) {
            errors.push(`[${id}] Instrument "${inst.name}" has zeroErrorRange min > max`);
          }
        }
        for (const mat of ext.materials ?? []) {
          if (mat.lengthRangeM[0] >= mat.lengthRangeM[1]) {
            errors.push(`[${id}] Material "${mat.name}" has lengthRangeM min >= max`);
          }
        }
      }

      if (subject === 'chemistry') {
        const ext = p['chemistryExtension'] as {
          titrationConfig?: { targetTempC?: [number, number] };
        };
        if (ext.titrationConfig?.targetTempC) {
          const [minT, maxT] = ext.titrationConfig.targetTempC;
          if (minT >= maxT) {
            errors.push(`[${id}] titrationConfig.targetTempC min (${minT}) >= max (${maxT})`);
          }
        }
      }

      if (subject === 'biology') {
        const ext = p['biologyExtension'] as {
          diagnosticStages: Array<{ label: string; typicalProportionRange?: [number, number] }>;
        };
        let hasProportions = false;
        let minSum = 0;
        let maxSum = 0;
        for (const stage of ext.diagnosticStages) {
          if (stage.typicalProportionRange) {
            hasProportions = true;
            const [lo, hi] = stage.typicalProportionRange;
            if (lo > hi) {
              errors.push(`[${id}] Stage "${stage.label}" typicalProportionRange min (${lo}) > max (${hi})`);
            }
            minSum += lo;
            maxSum += hi;
          }
        }
        if (hasProportions && (minSum > 1.15 || maxSum < 0.85)) {
          warnings.push(`[${id}] diagnosticStages proportion ranges sum to [${minSum.toFixed(2)}, ${maxSum.toFixed(2)}] (expected near 1.0)`);
        }
      }
    }

    summaryRows.push({
      subject: `${subject} (${catalog.subjectCode})`,
      count: catalog.practicals.length,
      pilots: pilotCount,
      vivaTotal,
    });
  }

  console.log('\nCBSE Class 12 Virtual Lab — Data Validation Summary');
  console.log('---------------------------------------------------');
  for (const row of summaryRows) {
    console.log(
      `  ${row.subject.padEnd(18)} | ${String(row.count).padStart(2)} practical(s) | ${row.pilots} pilot | ${row.vivaTotal} viva Q(s)`
    );
  }
  console.log('---------------------------------------------------');

  if (warnings.length > 0) {
    console.warn(`\nWarnings (${warnings.length}):`);
    for (const w of warnings) console.warn(`  ⚠ ${w}`);
  }

  if (errors.length > 0) {
    console.error(`\nValidation FAILED with ${errors.length} error(s):`);
    for (const e of errors) console.error(`  ✖ ${e}`);
    process.exit(1);
  }

  console.log('\n✔ All JSON schemas and semantic checks passed.');
}

main();
