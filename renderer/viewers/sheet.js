// 스프레드시트(.xlsx .xls .ods .csv ...) 뷰어 - SheetJS
import * as XLSX from 'xlsx';
import { decodeText } from './common.js';

const MAX_ROWS = 5000;
const MAX_COLS = 200;

export async function render({ root, file, app }) {
  let wb;
  let encoding = null;
  if (file.ext === 'csv' || file.ext === 'tsv') {
    const d = decodeText(file.data);
    encoding = d.encoding;
    wb = XLSX.read(d.text, { type: 'string', raw: false, FS: file.ext === 'tsv' ? '\t' : undefined, cellDates: true });
  } else {
    wb = XLSX.read(file.data, { type: 'array', cellDates: true, cellNF: true, cellStyles: false, dense: false });
  }
  const names = wb.SheetNames.filter((n) => !(wb.Workbook?.Sheets?.find((s) => s.name === n)?.Hidden));
  if (!names.length) throw new Error('표시할 시트가 없습니다.');

  root.classList.add('sheet-root');
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  const scroll = document.createElement('div');
  scroll.className = 'sheet-scroll';
  const tabs = document.createElement('div');
  tabs.className = 'sheet-tabs';
  wrap.append(scroll, tabs);
  root.append(wrap);
  // 시트는 자체 스크롤을 쓰므로 바깥 창은 스크롤하지 않음
  root.parentElement.style.overflow = 'hidden';

  let current = 0;
  let truncated = false;
  let dims = '';

  function show(i) {
    current = i;
    [...tabs.children].forEach((b, k) => b.classList.toggle('active', k === i));
    const ws = wb.Sheets[names[i]];
    scroll.replaceChildren();
    scroll.scrollTop = 0;
    if (!ws || !ws['!ref']) {
      scroll.append(Object.assign(document.createElement('div'), { className: 'state', textContent: '빈 시트입니다.' }));
      dims = '';
      app.statusChanged();
      return;
    }
    const full = XLSX.utils.decode_range(ws['!ref']);
    const range = { s: { r: 0, c: 0 }, e: { r: Math.min(full.e.r, MAX_ROWS - 1), c: Math.min(full.e.c, MAX_COLS - 1) } };
    truncated = full.e.r >= MAX_ROWS || full.e.c >= MAX_COLS;
    dims = `${full.e.r + 1}행 × ${full.e.c + 1}열${truncated ? ` (앞 ${range.e.r + 1}행 × ${range.e.c + 1}열만 표시)` : ''}`;

    // 병합 셀
    const covered = new Set();
    const spanAt = new Map();
    for (const m of ws['!merges'] || []) {
      if (m.s.r > range.e.r || m.s.c > range.e.c) continue;
      spanAt.set(`${m.s.r},${m.s.c}`, { rs: Math.min(m.e.r, range.e.r) - m.s.r + 1, cs: Math.min(m.e.c, range.e.c) - m.s.c + 1 });
      for (let r = m.s.r; r <= Math.min(m.e.r, range.e.r); r++) {
        for (let c = m.s.c; c <= Math.min(m.e.c, range.e.c); c++) if (r !== m.s.r || c !== m.s.c) covered.add(`${r},${c}`);
      }
    }
    const colW = ws['!cols'] || [];

    const table = document.createElement('table');
    table.className = 'grid';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    const corner = document.createElement('th');
    corner.className = 'rh corner';
    hr.append(corner);
    for (let c = 0; c <= range.e.c; c++) {
      const th = document.createElement('th');
      th.textContent = XLSX.utils.encode_col(c);
      const w = colW[c] && (colW[c].wpx || (colW[c].wch ? colW[c].wch * 7.5 : 0));
      if (w) th.style.minWidth = `${Math.min(420, Math.max(30, w))}px`;
      if (colW[c] && colW[c].hidden) th.style.display = 'none';
      hr.append(th);
    }
    thead.append(hr);
    table.append(thead);

    const tbody = document.createElement('tbody');
    const frag = document.createDocumentFragment();
    for (let r = 0; r <= range.e.r; r++) {
      const tr = document.createElement('tr');
      const rh = document.createElement('th');
      rh.className = 'rh';
      rh.textContent = r + 1;
      tr.append(rh);
      for (let c = 0; c <= range.e.c; c++) {
        const key = `${r},${c}`;
        if (covered.has(key)) continue;
        const td = document.createElement('td');
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell) {
          let v = cell.w;
          if (v === undefined) v = cell.v instanceof Date ? cell.v.toLocaleDateString('ko-KR') : (cell.v ?? '');
          td.textContent = String(v);
          if (cell.t === 'n' || cell.t === 'd') td.className = 'num';
          if (cell.f) td.title = `=${cell.f}`;
          if (cell.l && cell.l.Target && /^https?:/i.test(cell.l.Target)) {
            td.style.color = '#1155cc';
            td.style.textDecoration = 'underline';
            td.style.cursor = 'pointer';
            td.onclick = () => app.openExternal(cell.l.Target);
          }
        }
        const sp = spanAt.get(key);
        if (sp) { td.rowSpan = sp.rs; td.colSpan = sp.cs; }
        if (colW[c] && colW[c].hidden) td.style.display = 'none';
        tr.append(td);
      }
      frag.append(tr);
    }
    tbody.append(frag);
    table.append(tbody);
    scroll.append(table);
    app.statusChanged();
  }

  names.forEach((n, i) => {
    const b = document.createElement('button');
    b.className = 'sheet-tab';
    b.textContent = n;
    b.onclick = () => show(i);
    tabs.append(b);
  });
  show(0);

  return {
    zoomTarget: scroll,
    searchRoot: scroll,
    statusText: () => [names.length > 1 ? `시트 ${current + 1}/${names.length}` : '', dims, encoding || ''].filter(Boolean).join(' · '),
    info: () => [['시트', names.join(', ')], ...(encoding ? [['인코딩', encoding]] : [])],
    getViewState: () => ({ sheet: current, top: scroll.scrollTop, left: scroll.scrollLeft }),
    setViewState: (v) => { if (v.sheet !== current && v.sheet < names.length) show(v.sheet); scroll.scrollTop = v.top; scroll.scrollLeft = v.left; },
    printMargin: '10mm',
    printPageSize: 'A4 landscape',
    onKey(e) {
      if (e.ctrlKey && e.key === 'PageDown') { show((current + 1) % names.length); return true; }
      return false;
    },
    destroy: () => { root.parentElement.style.overflow = ''; },
  };
}
