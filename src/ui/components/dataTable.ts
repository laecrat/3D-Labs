import type { ObservationTableDef } from '../../types/practical';
import type { ObservationRow } from '../../types/progress';
import { escapeHtml, parseFiniteNumber } from '../../core/validation';

export interface DataTableOptions {
  def: ObservationTableDef;
  rows: ObservationRow[];
  onChange: (nextRows: ObservationRow[]) => void;
}

function createEmptyRow(def: ObservationTableDef): ObservationRow {
  const row: ObservationRow = {};
  for (const col of def.columns) {
    row[col.key] = null;
  }
  return row;
}

export function createDataTable(options: DataTableOptions): HTMLElement {
  const { def, onChange } = options;
  const rows: ObservationRow[] =
    options.rows.length >= def.minRows
      ? options.rows.map((r) => ({ ...r }))
      : [
          ...options.rows.map((r) => ({ ...r })),
          ...Array.from({ length: def.minRows - options.rows.length }, () => createEmptyRow(def)),
        ];

  const card = document.createElement('section');
  card.className = 'card';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.flexWrap = 'wrap';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.style.gap = '10px';
  header.style.marginBottom = '12px';

  const title = document.createElement('h3');
  title.style.margin = '0';
  title.style.fontSize = '1rem';
  title.textContent = def.title;

  const actions = document.createElement('div');
  actions.className = 'no-print';
  actions.style.display = 'flex';
  actions.style.gap = '8px';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-sm';
  addBtn.textContent = '+ Add row';

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'btn btn-sm btn-ghost';
  clearBtn.textContent = 'Clear';

  actions.append(addBtn, clearBtn);
  header.append(title, actions);
  card.append(header);

  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  const table = document.createElement('table');
  table.className = 'data-table';
  wrap.append(table);
  card.append(wrap);

  const emitChange = () => {
    onChange(rows.map((r) => ({ ...r })));
  };

  const renderTable = () => {
    const headCells = [
      '<th>#</th>',
      ...def.columns.map(
        (c) =>
          `<th>${escapeHtml(c.label)} <span style="color:var(--text-soft);font-weight:500;">(${escapeHtml(c.unit)})</span></th>`
      ),
      '<th class="no-print"></th>',
    ].join('');

    table.innerHTML = `<thead><tr>${headCells}</tr></thead><tbody></tbody>`;
    const tbody = table.querySelector('tbody');
    if (!tbody) return;

    rows.forEach((row, rIdx) => {
      const tr = document.createElement('tr');
      const idxTd = document.createElement('td');
      idxTd.className = 'mono';
      idxTd.style.color = 'var(--text-soft)';
      idxTd.textContent = String(rIdx + 1);
      tr.append(idxTd);

      for (const col of def.columns) {
        const td = document.createElement('td');
        const input = document.createElement('input');
        input.type = col.unit === 'label' || col.unit === 'text' ? 'text' : 'number';
        input.step = col.decimalPlaces !== undefined ? String(10 ** -col.decimalPlaces) : 'any';
        input.className = 'cell-input';
        input.setAttribute('aria-label', `${def.title} row ${rIdx + 1} ${col.label}`);
        const val = row[col.key];
        input.value = val === null || val === undefined ? '' : String(val);

        if (col.range) {
          input.placeholder = `${col.range.min}–${col.range.max}`;
        }

        input.addEventListener('input', () => {
          if (input.type === 'text') {
            row[col.key] = input.value.trim() || null;
          } else {
            row[col.key] = parseFiniteNumber(input.value);
          }
          emitChange();
        });

        td.append(input);
        tr.append(td);
      }

      const delTd = document.createElement('td');
      delTd.className = 'no-print';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm btn-ghost';
      delBtn.textContent = '×';
      delBtn.title = 'Remove row';
      delBtn.disabled = rows.length <= def.minRows;
      delBtn.addEventListener('click', () => {
        if (rows.length > def.minRows) {
          rows.splice(rIdx, 1);
          renderTable();
          emitChange();
        }
      });
      delTd.append(delBtn);
      tr.append(delTd);

      tbody.append(tr);
    });
  };

  addBtn.addEventListener('click', () => {
    rows.push(createEmptyRow(def));
    renderTable();
    emitChange();
  });

  clearBtn.addEventListener('click', () => {
    rows.length = 0;
    for (let i = 0; i < def.minRows; i += 1) {
      rows.push(createEmptyRow(def));
    }
    renderTable();
    emitChange();
  });

  renderTable();
  return card;
}
