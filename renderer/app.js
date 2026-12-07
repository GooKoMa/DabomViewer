// 다봄 뷰어 - 렌더러 (탭, 툴바, 찾기, 확대/축소, 인쇄, 최근 파일)
import './styles.css';
import { kindOf, KIND_LABEL, SUPPORTED_BADGES } from './formats.js';
import { createSearch } from './search.js';

const api = window.api;
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
};

const viewers = {
  pdf: () => import('./viewers/pdf.js'),
  docx: () => import('./viewers/docx.js'),
  hwp: () => import('./viewers/hwp.js'),
  hwpx: () => import('./viewers/hwpx.js'),
  sheet: () => import('./viewers/sheet.js'),
  pptx: () => import('./viewers/pptx.js'),
  image: () => import('./viewers/image.js'),
  text: () => import('./viewers/text.js'),
  code: () => import('./viewers/text.js'),
  markdown: () => import('./viewers/text.js'),
  office: () => import('./viewers/office.js'),
  unknown: () => import('./viewers/text.js'),
};

const state = {
  tabs: [],
  active: null,
  settings: { theme: 'system', invertDocs: false },
  officeAvailable: null,
  seq: 0,
};
const MODE = new URLSearchParams(location.search).get('mode') || 'main'; // main | export | preview

// ---------------------------------------------------------------- 유틸
export function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
let toastTimer = null;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
function modal(build) {
  const m = $('#modal');
  const box = $('.modal-box', m);
  box.replaceChildren();
  return new Promise((resolve) => {
    const close = (v) => { m.classList.add('hidden'); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
    document.addEventListener('keydown', onKey, true);
    build(box, close);
    m.classList.remove('hidden');
    const f = box.querySelector('input, .btn.primary');
    if (f) f.focus();
  });
}
function askPassword(fileName, retry) {
  return modal((box, close) => {
    const input = h('input', { type: 'password', placeholder: '암호' });
    const ok = () => close(input.value);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
    box.append(
      h('h3', {}, '암호가 걸린 문서'),
      h('p', {}, retry ? '암호가 올바르지 않습니다. 다시 입력하세요.' : `"${fileName}" 문서를 열려면 암호가 필요합니다.`),
      input,
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => close(null) }, '취소'),
        h('button', { class: 'btn primary', onclick: ok }, '열기')),
    );
  });
}

// ---------------------------------------------------------------- 테마
function applyTheme() {
  if (MODE !== 'main') { document.body.classList.remove('dark', 'invert-docs'); return; }
  const t = state.settings.theme;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('dark', dark);
  document.body.classList.toggle('invert-docs', !!state.settings.invertDocs);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
async function setSetting(patch) {
  state.settings = await api.settings.set(patch);
  applyTheme();
}
function toggleDark() {
  const dark = document.body.classList.contains('dark');
  setSetting({ theme: dark ? 'light' : 'dark' });
}

// ---------------------------------------------------------------- 탭
function tabById(id) { return state.tabs.find((t) => t.id === id); }

function renderTabs() {
  const box = $('#tabs');
  box.replaceChildren();
  for (const t of state.tabs) {
    const kind = t.kind || 'unknown';
    const el = h('div', {
      class: 'tab' + (state.active === t.id ? ' active' : ''), role: 'tab', title: t.path,
      onmousedown: (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } },
      onclick: () => activate(t.id),
    },
    h('span', { class: `badge k-${kind}` }, (t.ext || '?').toUpperCase().slice(0, 4)),
    h('span', { class: 'name' }, t.name),
    h('button', {
      class: 'close', title: '닫기 (Ctrl+W)',
      onclick: (e) => { e.stopPropagation(); closeTab(t.id); },
    }, svgX()));
    box.append(el);
  }
  const act = box.querySelector('.tab.active');
  if (act) {
    if (act.offsetLeft < box.scrollLeft) box.scrollLeft = act.offsetLeft;
    else if (act.offsetLeft + act.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = act.offsetLeft + act.offsetWidth - box.clientWidth;
  }
}
function svgX() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.innerHTML = '<path d="M6 6l12 12M18 6 6 18"/>';
  return s;
}

function activate(id) {
  state.active = id;
  for (const p of document.querySelectorAll('.pane')) p.classList.toggle('active', p.dataset.id === id);
  const t = tabById(id);
  document.body.classList.toggle('no-doc', !t);
  if (!t) showWelcome();
  else {
    const w = document.querySelector('.pane[data-id="welcome"]');
    if (w) w.remove();
    t.pane.focus({ preventScroll: true });
    if (t.stale && state.settings.autoReload) { t.stale = false; reloadTab(t, { silent: true }); }
  }
  renderTabs();
  updateChrome();
  search.reset();
  api.setTitle(t ? t.name : '');
}

function updateChrome() {
  const t = tabById(state.active);
  $('#zoom-label').textContent = t ? `${Math.round((t.viewer?.getZoom?.() ?? t.zoom) * 100)}%` : '';
  $('#st-format').textContent = t ? (KIND_LABEL[t.kind] || '파일') + (t.convertedFrom ? ' (LibreOffice 변환)' : '') : '';
  $('#st-size').textContent = t && t.size != null ? fmtSize(t.size) : '';
  $('#st-extra').textContent = t?.viewer?.statusText?.() || '';
  updatePageIndicator();
  updateSidebar();
}

function updatePageIndicator() {
  const t = tabById(state.active);
  const el = $('#st-page');
  if (el.querySelector('input')) return;
  const info = t?.viewer?.pageInfo?.();
  el.textContent = info && info.total ? `${info.current} / ${info.total} 쪽` : '';
  el.title = info && info.total ? '클릭해서 쪽 이동 (Ctrl+G)' : '';
  if (info && t.thumbs) markThumb(t, info.current - 1);
}

function goToPagePrompt() {
  const t = tabById(state.active);
  const info = t?.viewer?.pageInfo?.();
  if (!info || !info.total || !t.viewer.goToPage) return;
  const el = $('#st-page');
  const input = h('input', { type: 'number', min: 1, max: info.total, value: info.current });
  el.replaceChildren(input, ` / ${info.total} 쪽`);
  input.focus();
  input.select();
  const done = (go) => {
    if (go) {
      const n = Math.max(1, Math.min(info.total, parseInt(input.value, 10) || 1));
      t.viewer.goToPage(n);
    }
    el.replaceChildren();
    updatePageIndicator();
    t.pane.focus({ preventScroll: true });
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') done(true);
    if (e.key === 'Escape') { e.stopPropagation(); done(false); }
  });
  input.addEventListener('blur', () => done(false));
}

// ---------------------------------------------------------------- 사이드바 (쪽 썸네일 / 목차)
const PAGED_KINDS = new Set(['pdf', 'hwp', 'docx', 'pptx']);
const THUMB_W = 148;

function hasThumbs(t) { return !!(t && t.viewer && t.viewer.thumbs && t.viewer.thumbs.count() > 0); }
function hasOutline(t) { return !!(t && t.viewer && t.viewer.outline && t.viewer.outline.length); }
function sidebarWanted() { return MODE === 'main' && state.settings.showSidebar !== false; }

function updateSidebar() {
  const t = tabById(state.active);
  const side = $('#sidebar');
  const can = hasThumbs(t) || hasOutline(t);
  $('#btn-sidebar').disabled = !can;
  $('#btn-sidebar').classList.toggle('on', can && sidebarWanted());
  if (!can || !sidebarWanted()) { side.classList.add('hidden'); side.dataset.tab = ''; return; }
  if (!t.sideTab || (t.sideTab === 'thumbs' && !hasThumbs(t)) || (t.sideTab === 'outline' && !hasOutline(t))) {
    t.sideTab = hasThumbs(t) ? 'thumbs' : 'outline';
  }
  side.classList.remove('hidden');
  const tabs = $('#side-tabs');
  tabs.replaceChildren(
    ...(hasThumbs(t) ? [h('button', { class: 'side-tab' + (t.sideTab === 'thumbs' ? ' active' : ''), onclick: () => { t.sideTab = 'thumbs'; updateSidebar(); } }, '썸네일')] : []),
    ...(hasOutline(t) ? [h('button', { class: 'side-tab' + (t.sideTab === 'outline' ? ' active' : ''), onclick: () => { t.sideTab = 'outline'; updateSidebar(); } }, '목차')] : []),
  );
  // 같은 탭·같은 내용이면 다시 그리지 않는다 (썸네일은 탭마다 한 번만 만든다)
  const key = `${t.id}:${t.sideTab}:${t.renderSeq || 0}`;
  if (side.dataset.tab === key) return;
  side.dataset.tab = key;
  const body = $('#side-body');
  if (t.sideTab === 'thumbs') {
    body.replaceChildren(thumbList(t));
    const info = t.viewer.pageInfo?.();
    if (info) markThumb(t, info.current - 1, true);
  } else {
    body.replaceChildren(outlineList(t));
  }
}

function outlineList(t) {
  const box = h('div', { class: 'outline' });
  const walk = (items, depth) => {
    for (const it of items) {
      box.append(h('div', {
        class: 'outline-item', style: `padding-left:${10 + depth * 14}px`, title: it.title,
        onclick: () => t.viewer.goToOutline(it),
      }, it.title));
      if (it.items && it.items.length) walk(it.items, depth + 1);
    }
  };
  walk(t.viewer.outline, 0);
  return box;
}

function thumbList(t) {
  if (t.thumbs && t.thumbs.seq === t.renderSeq) return t.thumbs.list;
  if (t.thumbs) t.thumbs.io.disconnect();
  const th = t.viewer.thumbs;
  const n = th.count();
  const list = h('div', { class: 'thumbs' });
  const items = [];
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const i = +en.target.dataset.index;
      io.unobserve(en.target);
      const frame = en.target.querySelector('.thumb-frame');
      Promise.resolve(th.render(i, THUMB_W)).then((el) => {
        if (el) { frame.replaceChildren(el); frame.classList.add('ready'); }
      }).catch((e) => console.warn('썸네일 실패', i + 1, e));
    }
  }, { root: $('#side-body'), rootMargin: '400px 0px' });
  for (let i = 0; i < n; i++) {
    const sz = th.size(i) || { w: 210, h: 297 };
    const hgt = Math.max(20, Math.round((THUMB_W * sz.h) / (sz.w || 1)));
    const item = h('div', {
      class: 'thumb-item', 'data-index': i, title: `${i + 1}쪽`,
      onclick: () => { t.viewer.goToPage(i + 1); markThumb(t, i); },
    },
    h('div', { class: 'thumb-frame', style: `width:${THUMB_W}px;height:${hgt}px` }),
    h('div', { class: 'thumb-num' }, String(i + 1)));
    items.push(item);
    list.append(item);
    io.observe(item);
  }
  t.thumbs = { list, items, io, seq: t.renderSeq, active: -1 };
  return list;
}

function markThumb(t, i, force) {
  const th = t.thumbs;
  if (!th || (!force && th.active === i)) return;
  if (th.items[th.active]) th.items[th.active].classList.remove('active');
  th.active = i;
  const el = th.items[i];
  if (!el) return;
  el.classList.add('active');
  // 사이드바 안에서만 스크롤
  const body = $('#side-body');
  if (!body.contains(el)) return;
  const top = el.offsetTop - body.offsetTop;
  if (top < body.scrollTop || top + el.offsetHeight > body.scrollTop + body.clientHeight) {
    body.scrollTop = top - body.clientHeight / 2 + el.offsetHeight / 2;
  }
}

function toggleSidebar() {
  setSetting({ showSidebar: !sidebarWanted() }).then(() => {
    const t = tabById(state.active);
    // PDF·이미지처럼 창 폭에 맞춰 그리는 문서는 폭이 바뀌었으니 다시 맞춘다
    if (t?.viewer?.fitWidth && t.fitMode) t.viewer.fitWidth();
    updateChrome();
  });
}

async function closeTab(id) {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [t] = state.tabs.splice(i, 1);
  try { t.viewer?.destroy?.(); } catch (e) { console.warn(e); }
  t.pane.remove();
  syncWatch();
  if (state.active === id) {
    const next = state.tabs[i] || state.tabs[i - 1];
    activate(next ? next.id : null);
  } else renderTabs();
}

function cycleTab(dir) {
  if (state.tabs.length < 2) return;
  const i = state.tabs.findIndex((t) => t.id === state.active);
  const n = state.tabs[(i + dir + state.tabs.length) % state.tabs.length];
  activate(n.id);
}

// ---------------------------------------------------------------- 파일 열기
async function openPaths(paths) {
  for (const p of paths) await openPath(p);
}

async function openPath(p, reuseTab, opts = {}) {
  const existing = !reuseTab && state.tabs.find((t) => t.path && t.path.toLowerCase() === p.toLowerCase());
  if (existing) { activate(existing.id); return existing; }

  const name = p.split(/[\\/]/).pop();
  const ext = (name.includes('.') ? name.split('.').pop() : '').toLowerCase();
  let t = reuseTab;
  if (!t) {
    t = { id: `t${++state.seq}`, path: p, name, ext, kind: kindOf(ext), zoom: 1, size: null };
    const pane = h('div', { class: 'pane', 'data-id': t.id, tabindex: '-1' });
    t.pane = pane;
    $('#panes').append(pane);
    state.tabs.push(t);
  }
  t.error = null;
  t.stale = false;
  // 조용한 다시 불러오기(파일 변경 감지)는 새 내용이 준비될 때까지 기존 화면을 유지한다
  if (!opts.silent) {
    if (reuseTab) { try { t.viewer?.destroy?.(); } catch { /* 무시 */ } t.viewer = null; }
    t.pane.replaceChildren(stateBox('loading', '여는 중…', name));
    activate(t.id);
  }
  syncWatch();

  let file;
  try {
    file = await api.readFile(p);
  } catch (e) {
    t.error = cleanErr(e);
    if (opts.silent) return t;
    t.pane.replaceChildren(stateBox('error', '파일을 읽을 수 없습니다', t.error, t));
    return t;
  }
  if (opts.silent && reuseTab) { try { t.viewer?.destroy?.(); } catch { /* 무시 */ } t.viewer = null; }
  t.size = file.size;
  t.mtime = file.mtime;
  await renderInto(t, file, opts);
  return t;
}

async function renderInto(t, file, opts = {}) {
  const root = h('div', { class: `doc-root ${t.kind}-root` });
  const kind = opts.kind || t.kind;
  t.renderSeq = (t.renderSeq || 0) + 1;
  if (!opts.keepZoom) t.fitMode = true;
  if (t.thumbs) { t.thumbs.io.disconnect(); t.thumbs = null; }
  if (t.id === state.active && sidebarWanted() && PAGED_KINDS.has(kind)) $('#sidebar').classList.remove('hidden');
  try {
    const mod = await viewers[kind]();
    t.pane.replaceChildren(root);
    t.root = root;
    t.viewer = await mod.render({
      kind, root, pane: t.pane, file, tab: t,
      app: {
        toast, askPassword, h, fmtSize,
        pageChanged: () => { if (t.id === state.active) updatePageIndicator(); },
        statusChanged: () => { if (t.id === state.active) updateChrome(); },
        officeAvailable: () => state.officeAvailable,
        convertWithOffice: () => convertWithOffice(t),
        openDefault: () => api.openDefault(t.path),
        openExternal: (u) => api.openExternal(u),
        pickOffice: pickOffice,
      },
    }) || {};
    if (!t.viewer.setZoom) {
      if (t.viewer.initialZoom && !opts.keepZoom) t.zoom = t.viewer.initialZoom;
      applyCssZoom(t);
    }
  } catch (e) {
    console.error(e);
    t.error = cleanErr(e);
    t.pane.replaceChildren(stateBox('error', '문서를 표시하지 못했습니다', t.error, t));
  }
  if (t.id === state.active) updateChrome();
}

async function convertWithOffice(t) {
  if (!state.officeAvailable) {
    toast('LibreOffice가 설치되어 있지 않습니다.');
    return;
  }
  t.pane.replaceChildren(stateBox('loading', 'LibreOffice로 변환하는 중…', '처음 변환할 때는 10~30초 정도 걸릴 수 있습니다.'));
  t.converting = (async () => {
    try {
      const data = await api.office.convert(t.path);
      t.convertedFrom = t.kind;
      await renderInto(t, { name: t.name, ext: 'pdf', data, size: t.size, path: t.path }, { kind: 'pdf' });
      t.kind = 'pdf';
      renderTabs();
    } catch (e) {
      t.error = cleanErr(e);
      t.pane.replaceChildren(stateBox('error', 'LibreOffice 변환에 실패했습니다', t.error, t));
    } finally {
      t.converting = null;
    }
  })();
  return t.converting;
}

async function pickOffice() {
  const p = await api.office.pick();
  if (p) {
    state.officeAvailable = await api.office.available();
    toast(state.officeAvailable ? 'LibreOffice 경로를 저장했습니다.' : '올바른 soffice 실행 파일이 아닙니다.');
  }
  return state.officeAvailable;
}

function canOffice(t) {
  return ['docx', 'office', 'sheet', 'pptx', 'text', 'markdown'].includes(t.convertedFrom || t.kind) && !t.convertedFrom;
}

function cleanErr(e) {
  const m = String(e && e.message ? e.message : e);
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function stateBox(type, title, detail, t) {
  const box = h('div', { class: 'box' });
  if (type === 'loading') box.append(h('div', { class: 'spinner' }));
  box.append(h('h3', {}, title));
  if (detail) box.append(h('div', {}, detail));
  if (type === 'error' && t) {
    const actions = h('div', { class: 'actions' });
    if (state.officeAvailable && canOffice(t)) {
      actions.append(h('button', { class: 'btn primary', onclick: () => convertWithOffice(t) }, 'LibreOffice로 변환해서 보기'));
    }
    actions.append(h('button', { class: 'btn', onclick: () => api.openDefault(t.path) }, '다른 프로그램으로 열기'));
    actions.append(h('button', { class: 'btn', onclick: () => api.showInFolder(t.path) }, '폴더에서 보기'));
    box.append(actions);
  }
  return h('div', { class: 'state' }, box);
}

async function reloadActive() {
  const t = tabById(state.active);
  if (!t || !t.path) return;
  await reloadTab(t);
  toast('다시 불러왔습니다.');
}

// 확대 배율과 스크롤 위치를 지키면서 다시 그린다
async function reloadTab(t, { silent = false } = {}) {
  const view = {
    top: t.pane.scrollTop, left: t.pane.scrollLeft, zoom: currentZoom(t),
    inner: t.viewer?.getViewState?.(),
  };
  const wasConverted = !!t.convertedFrom;
  t.kind = t.convertedFrom || t.kind;
  t.convertedFrom = null;
  await openPath(t.path, t, { silent, keepZoom: true });
  if (t.error && silent) {
    // 저장 도중(예: LaTeX가 PDF를 쓰는 중)에 읽었을 수 있으니 한 번 더
    await new Promise((r) => setTimeout(r, 1500));
    await openPath(t.path, t, { silent: false, keepZoom: true });
  }
  if (wasConverted && !t.error && canOffice(t)) await convertWithOffice(t);
  if (t.error) return;
  if (Math.abs(currentZoom(t) - view.zoom) > 0.001) setZoom(t, view.zoom);
  if (view.inner && t.viewer?.setViewState) t.viewer.setViewState(view.inner);
  t.pane.scrollTop = view.top;
  t.pane.scrollLeft = view.left;
  updateChrome();
}

// ---------------------------------------------------------------- 파일 변경 감지
function syncWatch() {
  if (MODE !== 'main') return;
  api.watch.set(state.tabs.map((t) => t.path).filter(Boolean));
}

function onFileChanged({ path: p, exists }) {
  const t = state.tabs.find((x) => x.path && x.path.toLowerCase() === p.toLowerCase());
  if (!t) return;
  if (!exists) {
    toast(`"${t.name}" 파일이 삭제되었거나 다른 곳으로 옮겨졌습니다.`, 4000);
    return;
  }
  if (!state.settings.autoReload) {
    showChangedNotice(t);
    return;
  }
  if (t.id === state.active) {
    reloadTab(t, { silent: true }).then(() => toast(`"${t.name}" 파일이 바뀌어 다시 불러왔습니다.`));
  } else {
    t.stale = true; // 탭을 열 때 다시 불러온다
  }
}

function showChangedNotice(t) {
  if (t.pane.querySelector('.changed-notice')) return;
  const bar = h('div', { class: 'notice changed-notice' },
    h('span', { class: 'grow' }, '이 파일이 다른 프로그램에서 바뀌었습니다.'),
    h('button', { class: 'btn primary', onclick: () => reloadTab(t) }, '다시 불러오기'),
    h('button', { class: 'linkbtn', onclick: () => bar.remove() }, '✕'));
  bar.style.position = 'sticky';
  bar.style.top = '8px';
  bar.style.zIndex = '5';
  t.pane.prepend(bar);
}

// ---------------------------------------------------------------- 시작 화면
async function showWelcome() {
  if (MODE !== 'main') return;
  let pane = document.querySelector('.pane[data-id="welcome"]');
  if (!pane) {
    pane = h('div', { class: 'pane active', 'data-id': 'welcome', tabindex: '-1' });
    $('#panes').append(pane);
  }
  pane.classList.add('active');
  const recent = await api.recent.get();
  const list = h('ul', { class: 'recent' });
  for (const r of recent) {
    const li = h('li', { title: r.path, onclick: () => openPath(r.path) },
      h('span', { class: `badge k-${kindOf(r.name.split('.').pop().toLowerCase())}` }, (r.name.split('.').pop() || '?').toUpperCase().slice(0, 4)),
      h('span', { class: 'r-name' }, r.name),
      h('span', { class: 'r-path' }, '‎' + r.path),
      h('button', {
        class: 'r-del', title: '목록에서 제거',
        onclick: async (e) => { e.stopPropagation(); await api.recent.remove(r.path); showWelcome(); },
      }, '✕'));
    list.append(li);
    api.fileExists(r.path).then((ok) => { if (!ok) li.classList.add('missing'); });
  }
  pane.replaceChildren(h('div', { class: 'welcome' },
    h('div', { class: 'hero' },
      h('img', { src: 'icon.png', alt: '' }),
      h('div', {}, h('h1', {}, '다봄 뷰어'), h('p', { class: 'sub' }, 'PDF · 한글 · 워드 · 엑셀 · 파워포인트 · 이미지 · 텍스트를 한 곳에서'))),
    h('div', { class: 'dropzone' },
      h('button', { class: 'btn primary', onclick: openDialog }, '파일 열기…'),
      ' ',
      h('button', { class: 'btn', onclick: () => startBatch() }, '여러 문서를 PDF로 변환…'),
      h('p', {}, '또는 파일을 이 창으로 끌어다 놓으세요'),
      h('div', { class: 'formats' }, SUPPORTED_BADGES.map(([k, label]) => h('span', { class: `badge k-${k}` }, label)))),
    h('div', { class: 'section-head' }, h('h2', {}, '최근 문서'),
      recent.length ? h('button', { class: 'linkbtn', onclick: async () => { await api.recent.clear(); showWelcome(); } }, '모두 지우기') : null),
    recent.length ? list : h('div', { class: 'empty-note' }, '아직 연 문서가 없습니다.'),
    h('div', { class: 'shortcuts' },
      ...[['Ctrl+O', '열기'], ['Ctrl+W', '탭 닫기'], ['Ctrl+Tab', '다음 탭'], ['Ctrl+F', '찾기'],
        ['Ctrl+P', '인쇄'], ['Ctrl+Shift+S', 'PDF로 내보내기'], ['Ctrl + 휠', '확대/축소'], ['Ctrl+G', '쪽 이동'],
        ['F5', '다시 불러오기'], ['F11', '전체 화면'], ['Ctrl+B', '목차'], ['Ctrl+Shift+D', '다크 모드']]
        .map(([k, d]) => h('div', {}, h('kbd', {}, k), ' ', d))),
  ));
  if (state.officeAvailable === false) {
    pane.querySelector('.welcome').append(h('p', { class: 'sub', style: 'margin-top:18px;font-size:12px' },
      '.doc · .ppt · .odt 같은 옛 형식은 무료 프로그램 LibreOffice가 설치되어 있으면 자동으로 변환해서 보여줍니다. ',
      h('button', { class: 'linkbtn', onclick: () => api.openExternal('https://ko.libreoffice.org/download/download/') }, 'LibreOffice 받기')));
  }
}

async function openDialog() {
  const paths = await api.openDialog();
  await openPaths(paths);
}

// ---------------------------------------------------------------- 확대/축소
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
function currentZoom(t) { return t.viewer?.getZoom ? t.viewer.getZoom() : t.zoom; }
function setZoom(t, z) {
  z = Math.max(0.1, Math.min(6, z));
  t.fitMode = false;
  if (t.viewer?.setZoom) t.viewer.setZoom(z);
  else { t.zoom = z; applyCssZoom(t); }
  updateChrome();
}
function applyCssZoom(t) {
  const target = t.viewer?.zoomTarget || t.root;
  if (target) target.style.zoom = t.zoom === 1 ? '' : String(t.zoom);
}
function zoomStep(dir) {
  const t = tabById(state.active);
  if (!t) return;
  const z = currentZoom(t);
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 0.001) : [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001);
  if (next) setZoom(t, next);
}
function zoomReset() {
  const t = tabById(state.active);
  if (!t) return;
  if (t.viewer?.fitWidth && Math.abs(currentZoom(t) - 1) < 0.01) { t.viewer.fitWidth(); t.fitMode = true; }
  else setZoom(t, 1);
  updateChrome();
}

// ---------------------------------------------------------------- 찾기
const search = createSearch({
  getTab: () => tabById(state.active),
  input: $('#find-input'),
  count: $('#find-count'),
  caseBox: $('#find-case'),
});
function openFind() {
  if (!tabById(state.active)) return;
  $('#findbar').classList.remove('hidden');
  const i = $('#find-input');
  i.focus();
  i.select();
  if (i.value) search.run();
}
function closeFind() {
  $('#findbar').classList.add('hidden');
  search.reset();
  const t = tabById(state.active);
  if (t) t.pane.focus({ preventScroll: true });
}
$('#find-input').addEventListener('input', () => search.debounced());
$('#find-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); search.step(e.shiftKey ? -1 : 1); }
  if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
});
$('#find-case').addEventListener('change', () => search.run());
$('#find-next').addEventListener('click', () => search.step(1));
$('#find-prev').addEventListener('click', () => search.step(-1));
$('#find-close').addEventListener('click', closeFind);

// ---------------------------------------------------------------- 인쇄 / 내보내기
// 인쇄/PDF 직전 준비. 되돌리는 함수를 돌려준다.
async function preparePrint(t, { quiet = false } = {}) {
  search.reset();
  const style = h('style', {}, `@page { margin: ${t.viewer?.printMargin ?? '12mm'}; size: ${t.viewer?.printPageSize || 'A4'}; }`);
  document.head.append(style);
  const prevZoom = t.root && t.root.style.zoom;
  if (t.viewer?.preparePrint) {
    if (!quiet) toast('인쇄 준비 중…', 60000);
    await t.viewer.preparePrint();
    $('#toast').classList.add('hidden');
  }
  return () => {
    style.remove();
    if (t.viewer?.afterPrint) t.viewer.afterPrint();
    if (t.root) t.root.style.zoom = prevZoom;
  };
}

async function withPrintPrep(fn) {
  const t = tabById(state.active);
  if (!t) return;
  const undo = await preparePrint(t);
  try { await fn(t); } finally { undo(); }
}
function doPrint() { return withPrintPrep(() => api.print()); }
async function doExport() {
  const t = tabById(state.active);
  if (!t) return;
  const base = t.name.replace(/\.[^.]+$/, '');
  if (t.kind === 'pdf' && !t.convertedFrom) {
    const out = await api.saveCopy(t.path);
    if (out) toast('저장했습니다: ' + out);
    return;
  }
  await withPrintPrep(async () => {
    const out = await api.exportPdf(base + '.pdf');
    if (out) toast('PDF로 저장했습니다: ' + out, 4000);
  });
}

// ---------------------------------------------------------------- PDF 일괄 변환
const batch = { running: false, items: [], outDir: null, queue: [], box: null };
const BATCH_LABEL = { wait: '대기', running: '변환 중…', done: '완료', skipped: '건너뜀', error: '실패', cancelled: '취소됨' };

async function startBatch(files, { auto = false } = {}) {
  if (!files || !files.length) {
    files = await api.batch.pickFiles();
    if (!files.length) return;
  }
  if (batch.running) {
    batch.queue.push(...files);
    addBatchItems(files);
    toast(`${files.length}개 문서를 변환 대기열에 추가했습니다.`);
    return;
  }
  if (batch.box) { addBatchItems(files); if (auto) runBatch(); return; } // 창이 열려 있으면 이어서
  batch.items = [];
  batch.done = false;
  batch.outDir = null;
  openBatchModal();
  addBatchItems(files);
  if (auto) runBatch();
}

function addBatchItems(files) {
  const known = new Set(batch.items.map((it) => it.path.toLowerCase()));
  for (const p of files) {
    if (known.has(p.toLowerCase())) continue;
    const name = p.split(/[\\/]/).pop();
    const ext = (name.includes('.') ? name.split('.').pop() : '').toLowerCase();
    const status = h('span', { class: 'b-status' }, BATCH_LABEL.wait);
    const row = h('li', {}, h('span', { class: `badge k-${kindOf(ext)}` }, (ext || '?').toUpperCase().slice(0, 4)),
      h('span', { class: 'b-name', title: p }, name), status);
    batch.items.push({ path: p, row, status, state: 'wait' });
    batch.box?.querySelector('.batch-list').append(row);
  }
  updateBatchButtons();
}

function openBatchModal() {
  const m = $('#modal');
  const box = $('.modal-box', m);
  box.replaceChildren();
  box.classList.add('batch-box');
  const outLabel = h('span', { class: 'b-out' }, '원본 문서와 같은 폴더');
  const pickBtn = h('button', { class: 'btn', onclick: async () => {
    const d = await api.batch.pickFolder();
    if (d) { batch.outDir = d; outLabel.textContent = d; }
  } }, '저장 폴더 바꾸기…');
  box.append(
    h('h3', {}, 'PDF로 일괄 변환'),
    h('p', { class: 'b-help' }, '한글·워드·엑셀·파워포인트·Markdown 문서를 PDF로 만듭니다. 이름이 같은 PDF가 있으면 덮어쓰지 않고 "(1)"을 붙입니다. DOC·PPT·RTF·ODT는 LibreOffice가 있어야 합니다.'),
    h('ul', { class: 'batch-list' }),
    h('div', { class: 'b-outrow' }, h('span', {}, '저장 위치: '), outLabel, pickBtn),
    h('div', { class: 'actions' },
      h('button', { class: 'btn b-add', onclick: async () => addBatchItems(await api.batch.pickFiles()) }, '문서 추가…'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn b-close', onclick: closeBatchModal }, '닫기'),
      h('button', { class: 'btn b-cancel hidden', onclick: () => api.batch.cancel() }, '취소'),
      h('button', { class: 'btn b-folder hidden', onclick: () => { const d = batch.items.find((i) => i.out); if (d) api.showInFolder(d.out); } }, '결과 폴더 열기'),
      h('button', { class: 'btn primary b-start', onclick: runBatch }, '변환 시작')),
  );
  batch.box = box;
  m.classList.remove('hidden');
}

function closeBatchModal() {
  if (batch.running) return;
  $('#modal').classList.add('hidden');
  batch.box?.classList.remove('batch-box');
  batch.box = null;
}

function updateBatchButtons() {
  const b = batch.box;
  if (!b) return;
  const pending = batch.items.some((i) => i.state === 'wait');
  b.querySelector('.b-start').classList.toggle('hidden', batch.running || !pending);
  b.querySelector('.b-cancel').classList.toggle('hidden', !batch.running);
  b.querySelector('.b-close').disabled = batch.running;
  b.querySelector('.b-add').disabled = batch.running;
  b.querySelector('.b-folder').classList.toggle('hidden', batch.running || !batch.items.some((i) => i.out));
}

async function runBatch() {
  if (batch.running) return;
  const todo = batch.items.filter((i) => i.state === 'wait');
  if (!todo.length) return;
  batch.running = true;
  batch.current = todo;
  updateBatchButtons();
  try {
    await api.batch.run(todo.map((i) => i.path), batch.outDir);
  } catch (e) {
    toast('변환 중 오류: ' + cleanErr(e), 5000);
  }
  batch.running = false;
  const ok = todo.filter((i) => i.state === 'done').length;
  toast(`PDF 변환 완료: ${ok} / ${todo.length}개`, 4000);
  if (batch.queue.length) { batch.queue = []; updateBatchButtons(); runBatch(); return; }
  batch.done = !batch.items.some((i) => i.state === 'wait');
  updateBatchButtons();
}

api.batch?.onProgress(({ index, status, out, note, error }) => {
  const it = batch.current && batch.current[index];
  if (!it) return;
  it.state = status;
  it.status.className = `b-status s-${status}`;
  it.status.replaceChildren(BATCH_LABEL[status] || status);
  if (status === 'error' && error) it.status.append(`: ${error}`);
  if (status === 'skipped' && note) it.status.append(` (${note})`);
  if (status === 'done' && out) {
    it.out = out;
    if (note) it.status.append(` (${note})`);
    it.status.append(' ', h('button', { class: 'linkbtn', onclick: () => { closeBatchModal(); openPath(out); } }, '열기'));
  }
  if (status === 'running') it.row.scrollIntoView({ block: 'nearest' });
});

// ---------------------------------------------------------------- 더보기 메뉴
function showMenu(anchor, items) {
  const m = $('#menu');
  m.replaceChildren();
  for (const it of items) {
    if (it === '-') { m.append(h('div', { class: 'msep' })); continue; }
    m.append(h('button', {
      class: 'mi', disabled: it.disabled,
      onclick: () => { hideMenu(); it.run(); },
    }, it.label, it.key ? h('span', { class: 'key' }, it.key) : null));
  }
  m.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + 4}px`;
  m.style.left = `${Math.max(8, r.right - m.offsetWidth)}px`;
}
function hideMenu() { $('#menu').classList.add('hidden'); }
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu') && !e.target.closest('#btn-more')) hideMenu(); });

function moreMenu() {
  const t = tabById(state.active);
  showMenu($('#btn-more'), [
    { label: '파일 열기…', key: 'Ctrl+O', run: openDialog },
    { label: '다시 불러오기', key: 'F5', disabled: !t, run: reloadActive },
    { label: '다른 이름으로 저장…', key: 'Ctrl+S', disabled: !t, run: async () => { const o = await api.saveCopy(t.path); if (o) toast('저장했습니다.'); } },
    { label: '폴더에서 보기', disabled: !t, run: () => api.showInFolder(t.path) },
    { label: '다른 프로그램으로 열기', disabled: !t, run: () => api.openDefault(t.path) },
    { label: 'PDF로 일괄 변환…', key: 'Ctrl+Shift+P', run: () => startBatch() },
    { label: 'LibreOffice로 변환해서 보기', disabled: !t || !state.officeAvailable || !canOffice(t), run: () => convertWithOffice(t) },
    '-',
    { label: document.body.classList.contains('dark') ? '밝은 테마' : '어두운 테마', key: 'Ctrl+Shift+D', run: toggleDark },
    { label: '시스템 테마 따르기', run: () => setSetting({ theme: 'system' }) },
    { label: state.settings.invertDocs ? '문서 색 반전 끄기' : '문서 색 반전 (야간 읽기)', key: 'Ctrl+Shift+I', run: () => setSetting({ invertDocs: !state.settings.invertDocs }) },
    { label: '전체 화면', key: 'F11', run: () => api.toggleFullscreen() },
    { label: (state.settings.autoReload ? '✓ ' : '') + '파일이 바뀌면 자동으로 다시 불러오기', run: () => setSetting({ autoReload: !state.settings.autoReload }) },
    '-',
    { label: 'LibreOffice 위치 지정…', run: pickOffice },
    { label: '문서 정보', disabled: !t, run: () => showInfo(t) },
    { label: '다봄 뷰어 정보', run: showAbout },
  ]);
}

function showInfo(t) {
  modal((box, close) => {
    const dl = h('dl', {});
    const rows = [['이름', t.name], ['경로', t.path], ['형식', KIND_LABEL[t.kind] || t.ext],
      ['크기', t.size != null ? `${fmtSize(t.size)} (${t.size.toLocaleString()} 바이트)` : '-'],
      ['수정한 날짜', t.mtime ? new Date(t.mtime).toLocaleString('ko-KR') : '-'],
      ...(t.viewer?.info?.() || [])];
    for (const [k, v] of rows) dl.append(h('dt', {}, k), h('dd', {}, String(v ?? '-')));
    box.append(h('h3', {}, '문서 정보'), dl,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => close() }, '닫기')));
  });
}
async function showAbout() {
  const info = await api.appInfo();
  modal((box, close) => {
    box.append(h('h3', {}, `다봄 뷰어 ${info.version}`),
      h('p', {}, 'PDF, 한글(HWP/HWPX), Word, Excel, PowerPoint, 이미지, 텍스트 문서를 여는 뷰어입니다.'),
      h('dl', {},
        h('dt', {}, 'Electron'), h('dd', {}, info.electron),
        h('dt', {}, 'Chromium'), h('dd', {}, info.chrome),
        h('dt', {}, 'LibreOffice'), h('dd', {}, state.officeAvailable ? '사용 가능' : '설치되지 않음'),
        h('dt', {}, '설정 폴더'), h('dd', {}, info.userData)),
      h('p', { style: 'color:var(--muted);font-size:12px' }, '오픈소스: pdf.js, docx-preview, hwp.js, SheetJS, pptx-preview, marked, highlight.js, DOMPurify'),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => close() }, '닫기')));
  });
}

// ---------------------------------------------------------------- 이벤트 연결
$('#btn-open').addEventListener('click', openDialog);
$('#btn-zoom-in').addEventListener('click', () => zoomStep(1));
$('#btn-zoom-out').addEventListener('click', () => zoomStep(-1));
$('#zoom-label').addEventListener('click', zoomReset);
$('#btn-find').addEventListener('click', openFind);
$('#btn-print').addEventListener('click', doPrint);
$('#btn-export').addEventListener('click', doExport);
$('#btn-theme').addEventListener('click', toggleDark);
$('#btn-more').addEventListener('click', moreMenu);
$('#btn-sidebar').addEventListener('click', toggleSidebar);
$('#st-page').addEventListener('click', goToPagePrompt);

document.addEventListener('keydown', (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key;
  const inInput = e.target.closest && e.target.closest('input, textarea');
  if (ctrl && !e.shiftKey && (k === 'o' || k === 'O')) { e.preventDefault(); openDialog(); }
  else if (ctrl && (k === 'w' || k === 'W' || k === 'F4')) { e.preventDefault(); if (state.active) closeTab(state.active); }
  else if (ctrl && k === 'Tab') { e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); }
  else if (ctrl && k === 'PageDown') { e.preventDefault(); cycleTab(1); }
  else if (ctrl && k === 'PageUp') { e.preventDefault(); cycleTab(-1); }
  else if (ctrl && (k === 'f' || k === 'F')) { e.preventDefault(); openFind(); }
  else if (k === 'F3') { e.preventDefault(); if ($('#findbar').classList.contains('hidden')) openFind(); else search.step(e.shiftKey ? -1 : 1); }
  else if (ctrl && e.shiftKey && (k === 'p' || k === 'P')) { e.preventDefault(); startBatch(); }
  else if (ctrl && (k === 'p' || k === 'P')) { e.preventDefault(); doPrint(); }
  else if (ctrl && e.shiftKey && (k === 's' || k === 'S')) { e.preventDefault(); doExport(); }
  else if (ctrl && (k === 's' || k === 'S')) { e.preventDefault(); const t = tabById(state.active); if (t) api.saveCopy(t.path); }
  else if (ctrl && (k === '=' || k === '+')) { e.preventDefault(); zoomStep(1); }
  else if (ctrl && (k === '-' || k === '_')) { e.preventDefault(); zoomStep(-1); }
  else if (ctrl && k === '0') { e.preventDefault(); zoomReset(); }
  else if (ctrl && (k === 'g' || k === 'G')) { e.preventDefault(); goToPagePrompt(); }
  else if (ctrl && (k === 'b' || k === 'B')) { e.preventDefault(); toggleSidebar(); }
  else if (ctrl && e.shiftKey && (k === 'd' || k === 'D')) { e.preventDefault(); toggleDark(); }
  else if (ctrl && e.shiftKey && (k === 'i' || k === 'I')) { e.preventDefault(); setSetting({ invertDocs: !state.settings.invertDocs }); }
  else if (k === 'F5' || (ctrl && (k === 'r' || k === 'R'))) { e.preventDefault(); reloadActive(); }
  else if (k === 'F11') { e.preventDefault(); api.toggleFullscreen(); }
  else if (k === 'Escape' && !$('#findbar').classList.contains('hidden')) closeFind();
  else if (!inInput && !ctrl) {
    const t = tabById(state.active);
    if (t?.viewer?.onKey && t.viewer.onKey(e)) e.preventDefault();
  }
});

document.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  zoomStep(e.deltaY < 0 ? 1 : -1);
}, { passive: false });

// 드래그 앤 드롭
let dragDepth = 0;
document.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; $('#drop').classList.remove('hidden'); } });
document.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop').classList.add('hidden'); });
document.addEventListener('dragover', (e) => { e.preventDefault(); });
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#drop').classList.add('hidden');
  const paths = [...(e.dataTransfer?.files || [])].map((f) => api.pathForFile(f)).filter(Boolean);
  openPaths(paths);
});

// 스크롤 시 쪽 번호 갱신
$('#panes').addEventListener('scroll', () => updatePageIndicator(), true);

// ---------------------------------------------------------------- 숨은 창 모드 (PDF 변환 / 탐색기 미리 보기)
async function closeAllTabs() {
  for (const t of [...state.tabs]) await closeTab(t.id);
}
async function settle() {
  const imgs = [...document.querySelectorAll('.pane.active img')];
  await Promise.all(imgs.map((i) => (i.complete ? null : i.decode().catch(() => {}))));
  await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await new Promise((r) => setTimeout(r, 250));
}
let modeUndo = null;
window.__dabomMode = {
  async prepare(p) {
    await closeAllTabs();
    const t = await openPath(p);
    if (t && t.converting) await t.converting;
    if (!t || t.error) return { ok: false, error: t ? t.error : '열 수 없습니다' };
    await settle();
    modeUndo = await preparePrint(t, { quiet: true });
    return { ok: true, note: t.viewer?.exportNote || null };
  },
  async cleanup() {
    if (modeUndo) modeUndo();
    modeUndo = null;
    await closeAllTabs();
    return true;
  },
  async preview(p) {
    const t = await openPath(p);
    if (t && t.converting) await t.converting;
    if (!t || t.error) return { ok: false, error: t ? t.error : '열 수 없습니다' };
    await settle();
    return { ok: true };
  },
  scrollStep(i) {
    const t = tabById(state.active);
    if (!t) return false;
    const el = t.pane.querySelector('.sheet-scroll') || t.pane;
    const y = i * el.clientHeight;
    if (i > 0 && y >= el.scrollHeight - 4) return false;
    el.scrollTop = y;
    return true;
  },
};

// ---------------------------------------------------------------- 시작
(async function init() {
  state.settings = await api.settings.get();
  applyTheme();
  document.body.classList.add('no-doc');
  if (MODE !== 'main') {
    document.body.classList.add('worker-mode', `mode-${MODE}`);
    state.officeAvailable = await api.office.available();
    await api.modeReady();
    return;
  }
  api.onFileChanged(onFileChanged);
  api.batch.onStart((files) => startBatch(files, { auto: true }));
  api.office.available().then((ok) => { state.officeAvailable = ok; if (!state.tabs.length) showWelcome(); });
  api.onOpenFiles((files) => openPaths(files));
  const initial = await api.ready();
  if (initial.length) await openPaths(initial);
  else activate(null);
  window.__dabom = { state, openPath, activate, setZoom, search, doExport };
})();
