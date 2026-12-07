// PDF 뷰어 (pdf.js) - 보이는 쪽만 그리고, 텍스트 레이어로 선택·검색 지원
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs';

const BASE = new URL('./pdfjs/', location.href).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs';

const CSS_UNITS = 96 / 72;
const MAX_CANVAS_PIXELS = 2 ** 25;
const PRINT_DPR = 2;

export async function render({ root, pane, file, app }) {
  const task = pdfjsLib.getDocument({
    data: file.data,
    cMapUrl: BASE + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: BASE + 'standard_fonts/',
    wasmUrl: BASE + 'wasm/',
    iccUrl: BASE + 'iccs/',
    isEvalSupported: false,
    enableXfa: true,
  });
  task.onPassword = async (update, reason) => {
    const pw = await app.askPassword(file.name, reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
    if (pw === null) task.destroy();
    else update(pw);
  };
  let pdf;
  try {
    pdf = await task.promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') throw new Error('암호 입력이 취소되었습니다.');
    if (task.destroyed) throw new Error('암호 입력이 취소되었습니다.');
    throw e;
  }

  const n = pdf.numPages;
  const pageCache = new Map();
  const getPage = (i) => {
    if (!pageCache.has(i)) pageCache.set(i, pdf.getPage(i + 1));
    return pageCache.get(i);
  };
  const first = await getPage(0);
  const vp1 = first.getViewport({ scale: 1 });
  const sizes = Array.from({ length: n }, () => ({ w: vp1.width, h: vp1.height }));

  const container = document.createElement('div');
  container.className = 'pdf-root';
  root.append(container);

  const avail = () => Math.max(200, pane.clientWidth - 56);
  const fitZoom = () => avail() / (sizes[0].w * CSS_UNITS);
  // 목차
  let outline = [];
  try {
    const raw = await pdf.getOutline();
    const map = (items) => (items || []).map((it) => ({ title: it.title || '(제목 없음)', dest: it.dest, url: it.url, items: map(it.items) }));
    outline = map(raw);
  } catch { /* 무시 */ }
  let zoom = Math.max(0.5, Math.min(1.25, fitZoom()));
  let destroyed = false;

  const pages = [];
  const states = [];
  for (let i = 0; i < n; i++) {
    const el = document.createElement('div');
    el.className = 'pdf-page';
    el.dataset.index = i;
    const num = document.createElement('span');
    num.className = 'pnum';
    num.textContent = i + 1;
    el.append(num);
    container.append(el);
    pages.push(el);
    states.push({ zoom: 0, task: null, text: null, links: null, canvas: null });
  }

  function layout() {
    const s = zoom * CSS_UNITS;
    for (let i = 0; i < n; i++) {
      const el = pages[i];
      el.style.width = `${Math.floor(sizes[i].w * s)}px`;
      el.style.height = `${Math.floor(sizes[i].h * s)}px`;
      el.style.setProperty('--scale-factor', String(s));
    }
  }
  layout();

  // 실제 쪽 크기를 뒤에서 천천히 읽어 와 자리표시자를 바로잡는다
  (async () => {
    for (let i = 1; i < n && !destroyed; i++) {
      const p = await getPage(i);
      const v = p.getViewport({ scale: 1 });
      if (v.width !== sizes[i].w || v.height !== sizes[i].h) {
        sizes[i] = { w: v.width, h: v.height };
        const s = zoom * CSS_UNITS;
        pages[i].style.width = `${Math.floor(v.width * s)}px`;
        pages[i].style.height = `${Math.floor(v.height * s)}px`;
      }
      if (i % 20 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  })().catch(() => {});

  async function drawCanvas(i, z, dprOverride) {
    const page = await getPage(i);
    const vp = page.getViewport({ scale: z * CSS_UNITS });
    let dpr = dprOverride || window.devicePixelRatio || 1;
    const px = vp.width * vp.height * dpr * dpr;
    if (px > MAX_CANVAS_PIXELS) dpr = Math.sqrt(MAX_CANVAS_PIXELS / (vp.width * vp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width * dpr);
    canvas.height = Math.floor(vp.height * dpr);
    const ctx = canvas.getContext('2d', { alpha: false });
    const rt = page.render({
      canvas, canvasContext: ctx, viewport: vp,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
      annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS,
    });
    return { canvas, rt };
  }

  async function renderPage(i) {
    const st = states[i];
    if (st.zoom === zoom || st.task) return;
    const z = zoom;
    let job;
    try {
      job = await drawCanvas(i, z);
      st.task = job.rt;
      await job.rt.promise;
    } catch (e) {
      st.task = null;
      if (e && e.name !== 'RenderingCancelledException') console.warn('PDF 쪽 렌더 실패', i + 1, e);
      return;
    }
    st.task = null;
    if (destroyed) return;
    if (z !== zoom) { renderPage(i); return; }
    if (st.canvas) st.canvas.remove();
    pages[i].prepend(job.canvas);
    st.canvas = job.canvas;
    st.zoom = z;
    renderText(i);
    renderLinks(i);
  }

  function dropPage(i) {
    const st = states[i];
    if (st.task) { st.task.cancel(); st.task = null; }
    if (st.canvas) {
      st.canvas.width = 0; st.canvas.height = 0;
      st.canvas.remove();
      st.canvas = null;
    }
    st.zoom = 0;
  }

  function renderText(i) {
    const st = states[i];
    if (!st.text) {
      st.text = (async () => {
        const page = await getPage(i);
        const div = document.createElement('div');
        div.className = 'textLayer';
        const tl = new pdfjsLib.TextLayer({
          textContentSource: page.streamTextContent({ includeMarkedContent: true, disableNormalization: true }),
          container: div,
          viewport: page.getViewport({ scale: zoom * CSS_UNITS }),
        });
        await tl.render();
        const end = document.createElement('div');
        end.className = 'endOfContent';
        div.append(end);
        pages[i].append(div);
      })().catch((e) => console.warn('텍스트 레이어 실패', e));
    }
    return st.text;
  }

  function renderLinks(i) {
    const st = states[i];
    if (st.links) return;
    st.links = (async () => {
      const page = await getPage(i);
      const annots = await page.getAnnotations({ intent: 'display' });
      const vp = page.getViewport({ scale: 1 });
      for (const a of annots) {
        if (a.subtype !== 'Link' || !a.rect) continue;
        const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect);
        const link = document.createElement('a');
        Object.assign(link.style, {
          position: 'absolute', zIndex: 3, cursor: 'pointer',
          left: `${(Math.min(x1, x2) / vp.width) * 100}%`, top: `${(Math.min(y1, y2) / vp.height) * 100}%`,
          width: `${(Math.abs(x2 - x1) / vp.width) * 100}%`, height: `${(Math.abs(y2 - y1) / vp.height) * 100}%`,
        });
        if (a.url) {
          link.title = a.url;
          link.addEventListener('click', (e) => { e.preventDefault(); app.openExternal(a.url); });
        } else if (a.dest) {
          link.addEventListener('click', (e) => { e.preventDefault(); goToDest(a.dest); });
        } else continue;
        pages[i].append(link);
      }
    })().catch(() => {});
  }

  // 보이는 쪽 추적
  const visible = new Set();
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const i = +en.target.dataset.index;
      if (en.isIntersecting) { visible.add(i); renderPage(i); } else { visible.delete(i); }
    }
  }, { root: pane, rootMargin: '600px 0px' });
  const far = new IntersectionObserver((entries) => {
    for (const en of entries) if (!en.isIntersecting) dropPage(+en.target.dataset.index);
  }, { root: pane, rootMargin: '3000px 0px' });
  pages.forEach((p) => { io.observe(p); far.observe(p); });

  function currentPage() {
    const mid = pane.scrollTop + pane.clientHeight * 0.3;
    let lo = 0; let hi = n - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (pages[m].offsetTop <= mid) lo = m; else hi = m - 1;
    }
    return lo;
  }

  function setZoom(z) {
    const cur = currentPage();
    const el = pages[cur];
    const frac = el.offsetHeight ? (pane.scrollTop - el.offsetTop) / el.offsetHeight : 0;
    zoom = z;
    layout();
    pane.scrollTop = pages[cur].offsetTop + frac * pages[cur].offsetHeight;
    for (const i of visible) renderPage(i);
    app.statusChanged();
  }

  function goToPage(num, yPts) {
    const i = Math.max(0, Math.min(n - 1, num - 1));
    let off = 0;
    if (typeof yPts === 'number') off = Math.max(0, (sizes[i].h - yPts) * zoom * CSS_UNITS - 20);
    pane.scrollTop = pages[i].offsetTop - 12 + off;
  }

  async function goToDest(dest) {
    try {
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      if (!explicit) return;
      const ref = explicit[0];
      const idx = typeof ref === 'object' && ref !== null ? await pdf.getPageIndex(ref) : Number(ref);
      const kind = explicit[1] && explicit[1].name;
      const y = kind === 'XYZ' || kind === 'FitH' || kind === 'FitBH' ? (kind === 'XYZ' ? explicit[3] : explicit[2]) : null;
      goToPage(idx + 1, typeof y === 'number' ? y : undefined);
    } catch (e) { console.warn(e); }
  }


  let meta = null;
  pdf.getMetadata().then((m) => { meta = m; }).catch(() => {});

  // 인쇄: 모든 쪽을 100% 크기 이미지로 만들어 넣었다가 끝나면 치운다
  let printZoom = null;
  const printImgs = [];
  async function preparePrint() {
    printZoom = zoom;
    setZoom(1);
    for (let i = 0; i < n; i++) {
      const { canvas, rt } = await drawCanvas(i, 1, PRINT_DPR);
      await rt.promise;
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
      canvas.width = 0; canvas.height = 0;
      const img = new Image();
      img.className = 'print-img';
      img.src = URL.createObjectURL(blob);
      Object.assign(img.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
      await img.decode().catch(() => {});
      pages[i].append(img);
      printImgs.push(img);
      if (i % 5 === 0) app.toast(`인쇄 준비 중… ${i + 1} / ${n}`, 60000);
    }
  }
  function afterPrint() {
    for (const img of printImgs) { URL.revokeObjectURL(img.src); img.remove(); }
    printImgs.length = 0;
    if (printZoom) setZoom(printZoom);
    printZoom = null;
  }

  async function prepareSearch() {
    const jobs = [];
    for (let i = 0; i < n; i++) jobs.push(renderText(i));
    await Promise.all(jobs);
  }

  async function renderThumb(i, width) {
    const page = await getPage(i);
    const base = page.getViewport({ scale: 1 });
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const vp = page.getViewport({ scale: (width / base.width) * dpr });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d', { alpha: false }), viewport: vp }).promise;
    return canvas;
  }

  return {
    outline,
    thumbs: { count: () => n, size: (i) => sizes[i], render: renderThumb },
    getZoom: () => zoom,
    setZoom,
    fitWidth: () => setZoom(fitZoom()),
    pageInfo: () => ({ current: currentPage() + 1, total: n }),
    goToPage,
    goToOutline: (it) => { if (it.dest) goToDest(it.dest); else if (it.url) app.openExternal(it.url); },
    prepareSearch,
    searchRoot: container,
    preparePrint,
    afterPrint,
    printMargin: '0',
    get printPageSize() { return `${sizes[0].w}pt ${sizes[0].h}pt`; },
    statusText: () => '',
    info: () => {
      const i = meta?.info || {};
      return [['쪽 수', n], ['제목', i.Title], ['작성자', i.Author], ['만든 프로그램', i.Creator], ['PDF 생성기', i.Producer], ['PDF 버전', i.PDFFormatVersion]]
        .filter(([, v]) => v);
    },
    onKey(e) {
      if (e.key === 'ArrowRight' && !e.altKey) { goToPage(currentPage() + 2); return true; }
      if (e.key === 'ArrowLeft' && !e.altKey) { goToPage(currentPage()); return true; }
      return false;
    },
    destroy() {
      destroyed = true;
      io.disconnect(); far.disconnect();
      for (let i = 0; i < n; i++) dropPage(i);
      pdf.destroy();
    },
  };
}
