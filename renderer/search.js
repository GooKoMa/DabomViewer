import { scrollPaneTo } from './viewers/common.js';

// 활성 탭 안에서 텍스트를 찾아 <mark>로 강조한다 (PDF 텍스트 레이어 포함)
const MAX_HITS = 20000;

export function createSearch({ getTab, input, count, caseBox }) {
  let marks = [];
  let index = -1;
  let lastRoot = null;
  let lastKey = '';
  let timer = null;
  let runId = 0;

  function clear() {
    for (const m of marks) {
      const parent = m.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(m.textContent), m);
      parent.normalize();
    }
    marks = [];
    index = -1;
    lastKey = '';
  }

  function setCount() {
    if (!input.value) count.textContent = '';
    else if (!marks.length) count.textContent = '결과 없음';
    else count.textContent = `${index + 1} / ${marks.length}${marks.length >= MAX_HITS ? '+' : ''}`;
  }

  let paneRef = null;
  function focusHit() {
    marks.forEach((m) => m.classList.remove('active'));
    const m = marks[index];
    if (!m) return;
    m.classList.add('active');
    const scroller = m.closest('.sheet-scroll') || paneRef;
    scrollPaneTo(scroller, m, 'center');
  }

  async function run() {
    const my = ++runId;
    clear();
    const tab = getTab();
    const q = input.value;
    if (!tab || !q) { setCount(); return; }
    if (tab.viewer?.prepareSearch) {
      count.textContent = '준비 중…';
      await tab.viewer.prepareSearch();
      if (my !== runId) return;
    }
    const root = tab.viewer?.searchRoot || tab.root;
    if (!root) { setCount(); return; }
    lastRoot = root;
    paneRef = tab.pane;
    const cs = caseBox.checked;
    const needle = cs ? q : q.toLocaleLowerCase();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || p.closest('script, style, .notice, .sheet-tabs')) return NodeFilter.FILTER_REJECT;
        return n.nodeValue && n.nodeValue.length >= needle.length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    let total = 0;
    for (const node of nodes) {
      if (total >= MAX_HITS) break;
      const text = node.nodeValue;
      const hay = cs ? text : text.toLocaleLowerCase();
      let from = 0;
      const positions = [];
      for (;;) {
        const i = hay.indexOf(needle, from);
        if (i < 0) break;
        positions.push(i);
        from = i + needle.length;
        if (++total >= MAX_HITS) break;
      }
      if (!positions.length) continue;
      const frag = document.createDocumentFragment();
      let last = 0;
      for (const i of positions) {
        if (i > last) frag.append(text.slice(last, i));
        const m = document.createElement('mark');
        m.className = 'find-hit';
        m.textContent = text.slice(i, i + needle.length);
        frag.append(m);
        marks.push(m);
        last = i + needle.length;
      }
      if (last < text.length) frag.append(text.slice(last));
      node.parentNode.replaceChild(frag, node);
    }
    lastKey = `${q}\u0000${cs}`;
    // 현재 화면에 가장 가까운 결과부터
    const pane = tab.pane;
    const top = pane.getBoundingClientRect().top;
    index = marks.length ? Math.max(0, marks.findIndex((m) => m.getBoundingClientRect().top >= top)) : -1;
    focusHit();
    setCount();
  }

  return {
    run,
    debounced() { clearTimeout(timer); timer = setTimeout(run, 220); },
    async step(dir) {
      const key = `${input.value}\u0000${caseBox.checked}`;
      if (key !== lastKey || !marks.length || !marks[0].isConnected) { await run(); return; }
      index = (index + dir + marks.length) % marks.length;
      focusHit();
      setCount();
    },
    reset() { runId++; clear(); setCount(); lastRoot = null; },
  };
}
