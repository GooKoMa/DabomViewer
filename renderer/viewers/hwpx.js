// 한글(.hwpx, OWPML) 뷰어 - ZIP 안의 XML을 직접 읽어 HTML로 그린다
import JSZip from 'jszip';
import { officeNotice } from './common.js';

const U = (v) => (Number(v) || 0) / 75; // HWPUNIT(1/7200 inch) → CSS px
const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const desc = (el, name) => (el ? el.getElementsByTagNameNS('*', name)[0] || null : null);
const descAll = (el, name) => (el ? [...el.getElementsByTagNameNS('*', name)] : []);
const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml');

function color(c) {
  if (!c || c === 'none') return null;
  return /^#[0-9a-f]{6}$/i.test(c) ? c : null;
}

function readHeader(doc) {
  const fonts = {};
  for (const ff of descAll(doc, 'fontface')) {
    const lang = (ff.getAttribute('lang') || '').toUpperCase();
    fonts[lang] = {};
    for (const f of kids(ff, 'font')) fonts[lang][f.getAttribute('id')] = f.getAttribute('face');
  }
  const charPr = {};
  for (const c of descAll(doc, 'charPr')) {
    const id = c.getAttribute('id');
    const st = {};
    const h = Number(c.getAttribute('height'));
    if (h) st.fontSize = `${h / 100}pt`;
    const tc = color(c.getAttribute('textColor'));
    if (tc && tc !== '#000000') st.color = tc;
    const sc = color(c.getAttribute('shadeColor'));
    if (sc && sc !== '#FFFFFF') st.backgroundColor = sc;
    if (kid(c, 'bold')) st.fontWeight = 'bold';
    if (kid(c, 'italic')) st.fontStyle = 'italic';
    const ul = kid(c, 'underline');
    const so = kid(c, 'strikeout');
    const deco = [];
    if (ul && ul.getAttribute('type') && ul.getAttribute('type') !== 'NONE') deco.push('underline');
    if (so && so.getAttribute('shape') && !['NONE', '3D'].includes(so.getAttribute('shape'))) deco.push('line-through');
    if (deco.length) st.textDecoration = deco.join(' ');
    if (kid(c, 'supscript')) st.verticalAlign = 'super';
    if (kid(c, 'subscript')) st.verticalAlign = 'sub';
    const fr = kid(c, 'fontRef');
    if (fr) {
      const face = fonts.HANGUL?.[fr.getAttribute('hangul')] || fonts.LATIN?.[fr.getAttribute('latin')];
      if (face) st.fontFamily = `"${face}", "함초롬바탕", "맑은 고딕", serif`;
    }
    const sp = kid(c, 'spacing');
    const spv = sp && Number(sp.getAttribute('hangul'));
    if (spv) st.letterSpacing = `${spv / 100}em`;
    charPr[id] = st;
  }
  const paraPr = {};
  for (const p of descAll(doc, 'paraPr')) {
    const id = p.getAttribute('id');
    const st = {};
    const al = desc(p, 'align');
    const a = al && al.getAttribute('horizontal');
    st.textAlign = { LEFT: 'left', RIGHT: 'right', CENTER: 'center', JUSTIFY: 'justify', DISTRIBUTE: 'justify', DISTRIBUTE_SPACE: 'justify' }[a] || 'justify';
    const ls = desc(p, 'lineSpacing');
    if (ls && (ls.getAttribute('type') || 'PERCENT') === 'PERCENT') st.lineHeight = String((Number(ls.getAttribute('value')) || 160) / 100);
    const mg = desc(p, 'margin');
    if (mg) {
      const v = (n) => { const e = kid(mg, n); return e ? U(e.getAttribute('value')) : 0; };
      const left = v('left'); const right = v('right'); const indent = v('intent'); const prev = v('prev'); const next = v('next');
      if (left) st.marginLeft = `${left}px`;
      if (right) st.marginRight = `${right}px`;
      if (indent) st.textIndent = `${indent}px`;
      if (prev) st.marginTop = `${prev}px`;
      if (next) st.marginBottom = `${next}px`;
    }
    paraPr[id] = st;
  }
  const borderFill = {};
  for (const b of descAll(doc, 'borderFill')) {
    const id = b.getAttribute('id');
    const st = {};
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const e = kid(b, `${side}Border`);
      if (!e) continue;
      const type = e.getAttribute('type') || 'NONE';
      const Side = side[0].toUpperCase() + side.slice(1);
      if (type === 'NONE') { st[`border${Side}`] = 'none'; continue; }
      const w = parseFloat(e.getAttribute('width')) || 0.12;
      const px = Math.max(1, Math.round(w * 96 / 25.4 * 10) / 10);
      const style = { DASH: 'dashed', DOT: 'dotted', DOUBLE_SLIM: 'double', DOUBLE: 'double' }[type] || 'solid';
      st[`border${Side}`] = `${style === 'double' ? Math.max(3, px) : px}px ${style} ${color(e.getAttribute('color')) || '#000'}`;
    }
    const wb = desc(b, 'winBrush');
    const fc = wb && color(wb.getAttribute('faceColor'));
    if (fc && fc !== '#FFFFFF') st.backgroundColor = fc;
    borderFill[id] = st;
  }
  return { charPr, paraPr, borderFill };
}

export async function render({ root, file, app }) {
  const zip = await JSZip.loadAsync(file.data);
  const read = async (p) => { const f = zip.file(p); return f ? f.async('string') : null; };

  // 매니페스트 / 섹션 순서
  const manifest = {};
  const sectionPaths = [];
  const hpfPath = Object.keys(zip.files).find((k) => /content\.hpf$/i.test(k));
  if (hpfPath) {
    const hpf = parseXml(await read(hpfPath));
    for (const it of descAll(hpf, 'item')) {
      manifest[it.getAttribute('id')] = { href: it.getAttribute('href'), type: it.getAttribute('media-type') };
    }
    for (const ref of descAll(hpf, 'itemref')) {
      const m = manifest[ref.getAttribute('idref')];
      if (m && /section\d*\.xml$/i.test(m.href)) sectionPaths.push(m.href);
    }
  }
  if (!sectionPaths.length) {
    sectionPaths.push(...Object.keys(zip.files).filter((k) => /Contents\/section\d+\.xml$/i.test(k))
      .sort((a, b) => parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10)));
  }
  if (!sectionPaths.length) throw new Error('HWPX 본문(section)을 찾을 수 없습니다. 손상된 파일일 수 있습니다.');

  const headerXml = await read('Contents/header.xml');
  const head = headerXml ? readHeader(parseXml(headerXml)) : { charPr: {}, paraPr: {}, borderFill: {} };

  const imageCache = new Map();
  async function imageUrl(id) {
    if (imageCache.has(id)) return imageCache.get(id);
    const m = manifest[id];
    let path = m ? m.href : null;
    if (!path) path = Object.keys(zip.files).find((k) => k.startsWith('BinData/') && k.split('/').pop().split('.')[0] === id);
    const f = path && zip.file(path);
    let url = null;
    if (f) {
      const bytes = await f.async('uint8array');
      const ext = path.split('.').pop().toLowerCase();
      const type = (m && m.type) || { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml' }[ext] || 'application/octet-stream';
      url = URL.createObjectURL(new Blob([bytes], { type }));
    }
    imageCache.set(id, url);
    return url;
  }

  const pending = [];

  function textOf(tEl, span) {
    for (const n of tEl.childNodes) {
      if (n.nodeType === 3) span.append(n.nodeValue);
      else if (n.nodeType === 1) {
        switch (n.localName) {
          case 'tab': span.append('\t'); break;
          case 'lineBreak': span.append('\n'); break;
          case 'nbSpace': span.append(' '); break;
          case 'fwSpace': span.append('　'); break;
          case 'hyphen': span.append('-'); break;
          default: if (n.textContent) span.append(n.textContent);
        }
      }
    }
  }

  function renderParas(container, parent) {
    for (const p of kids(parent, 'p')) container.append(renderPara(p));
  }

  function renderPara(p) {
    const div = document.createElement('div');
    div.className = 'hwpx-p';
    Object.assign(div.style, head.paraPr[p.getAttribute('paraPrIDRef')] || {});
    for (const run of kids(p, 'run')) {
      const cs = head.charPr[run.getAttribute('charPrIDRef')] || {};
      for (const c of run.children) {
        switch (c.localName) {
          case 't': {
            const span = document.createElement('span');
            Object.assign(span.style, cs);
            textOf(c, span);
            div.append(span);
            break;
          }
          case 'tbl': div.append(renderTable(c)); break;
          case 'pic': div.append(renderPic(c)); break;
          case 'equation': {
            const s = document.createElement('i');
            s.textContent = desc(c, 'script')?.textContent || '';
            s.style.fontFamily = 'Cambria Math, serif';
            div.append(s);
            break;
          }
          case 'secPr': case 'ctrl': case 'linesegarray': break;
          default: {
            // 글상자 등: 안에 들어 있는 문단만 꺼내 그린다
            const sub = desc(c, 'subList');
            if (sub) {
              const box = document.createElement('div');
              box.style.cssText = 'border:1px solid #999;padding:6px 8px;margin:4px 0;display:inline-block;min-width:40%;vertical-align:top';
              const sz = kid(c, 'sz');
              if (sz && Number(sz.getAttribute('width'))) box.style.width = `${U(sz.getAttribute('width'))}px`;
              renderParas(box, sub);
              div.append(box);
            }
            for (const img of kids(c, 'img')) div.append(renderPic(c, img));
          }
        }
      }
    }
    return div;
  }

  function renderPic(pic, imgEl) {
    const img = document.createElement('img');
    img.className = 'hwpx-img';
    const ref = (imgEl || desc(pic, 'img'))?.getAttribute('binaryItemIDRef');
    const sz = kid(pic, 'curSz') || kid(pic, 'sz');
    const w = sz && U(sz.getAttribute('width'));
    const h = sz && U(sz.getAttribute('height'));
    if (w) img.style.width = `${w}px`;
    if (h) img.style.height = `${h}px`;
    img.style.objectFit = 'contain';
    if (ref) pending.push(imageUrl(ref).then((u) => { if (u) img.src = u; else img.alt = '[그림]'; }));
    return img;
  }

  function renderTable(tbl) {
    const table = document.createElement('table');
    table.className = 'hwpx-tbl';
    const sz = kid(tbl, 'sz');
    if (sz && Number(sz.getAttribute('width'))) table.style.width = `${U(sz.getAttribute('width'))}px`;
    const bf = head.borderFill[tbl.getAttribute('borderFillIDRef')];
    if (bf && bf.backgroundColor) table.style.backgroundColor = bf.backgroundColor;
    for (const tr of kids(tbl, 'tr')) {
      const row = document.createElement('tr');
      for (const tc of kids(tr, 'tc')) {
        const td = document.createElement('td');
        const span = kid(tc, 'cellSpan');
        if (span) {
          const cs = Number(span.getAttribute('colSpan')) || 1;
          const rs = Number(span.getAttribute('rowSpan')) || 1;
          if (cs > 1) td.colSpan = cs;
          if (rs > 1) td.rowSpan = rs;
        }
        const csz = kid(tc, 'cellSz');
        if (csz) {
          if (Number(csz.getAttribute('width'))) td.style.width = `${U(csz.getAttribute('width'))}px`;
          if (Number(csz.getAttribute('height'))) td.style.height = `${U(csz.getAttribute('height'))}px`;
        }
        const cm = kid(tc, 'cellMargin');
        if (cm) td.style.padding = `${U(cm.getAttribute('top'))}px ${U(cm.getAttribute('right'))}px ${U(cm.getAttribute('bottom'))}px ${U(cm.getAttribute('left'))}px`;
        Object.assign(td.style, head.borderFill[tc.getAttribute('borderFillIDRef')] || {});
        const sub = kid(tc, 'subList');
        if (sub) {
          const va = sub.getAttribute('vertAlign');
          if (va) td.style.verticalAlign = { TOP: 'top', CENTER: 'middle', BOTTOM: 'bottom' }[va] || 'middle';
          renderParas(td, sub);
        }
        row.append(td);
      }
      table.append(row);
    }
    return table;
  }

  root.append(officeNotice(app, 'HWPX 문서는 내용 위주로 간단히 그립니다. 쪽 나눔과 개체 위치는 원본과 다를 수 있습니다.', { allowOffice: false }));
  const host = document.createElement('div');
  root.append(host);
  let paraCount = 0;
  let firstSize = null;
  for (const sp of sectionPaths) {
    const xml = await read(sp);
    if (!xml) continue;
    const doc = parseXml(xml);
    const sec = doc.documentElement;
    const page = document.createElement('div');
    page.className = 'sheet-page hwpx-page hwpx-sec';
    const pp = desc(sec, 'pagePr');
    let w = 794;
    if (pp) {
      let pw = U(pp.getAttribute('width'));
      let ph = U(pp.getAttribute('height'));
      if (pp.getAttribute('landscape') === 'NARROWLY' && pw < ph) [pw, ph] = [ph, pw];
      if (pw) w = pw;
      const mg = kid(pp, 'margin');
      if (mg) {
        page.style.padding = `${U(mg.getAttribute('top')) + U(mg.getAttribute('header'))}px ${U(mg.getAttribute('right'))}px ${U(mg.getAttribute('bottom')) + U(mg.getAttribute('footer'))}px ${U(mg.getAttribute('left'))}px`;
      }
      if (ph) page.style.minHeight = `${ph}px`;
      if (!firstSize && pw && ph) firstSize = `${Math.round(pw)}px ${Math.round(ph)}px`;
    }
    page.style.width = `${w}px`;
    renderParas(page, sec);
    paraCount += kids(sec, 'p').length;
    host.append(page);
  }
  await Promise.all(pending);

  return {
    zoomTarget: host,
    printMargin: '0',
    printPageSize: firstSize || 'A4',
    info: () => [['구역 수', sectionPaths.length], ['문단 수', paraCount], ['그림 수', imageCache.size]],
    destroy: () => { for (const u of imageCache.values()) if (u) URL.revokeObjectURL(u); },
  };
}
