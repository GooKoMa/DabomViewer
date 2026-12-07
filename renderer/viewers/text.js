// 텍스트 · 코드 · Markdown 뷰어
import hljs from 'highlight.js/lib/common';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { decodeText, looksBinary, scrollPaneTo } from './common.js';

const LANG_ALIAS = {
  launch: 'xml', urdf: 'xml', xacro: 'xml', sdf: 'xml', world: 'xml', csproj: 'xml', xhtml: 'xml', htm: 'xml', html: 'xml', svg: 'xml',
  toml: 'ini', cfg: 'ini', conf: 'ini', properties: 'ini', env: 'bash', cmd: 'dos', bat: 'dos', ps1: 'powershell',
  mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', tsx: 'typescript', hh: 'cpp', hpp: 'cpp', cxx: 'cpp', cc: 'cpp', h: 'cpp',
  pyw: 'python', kts: 'kotlin', gradle: 'groovy', mk: 'makefile', make: 'makefile', ipynb: 'json', vue: 'xml', svelte: 'xml',
};
const MAX_HIGHLIGHT = 1.5 * 1024 * 1024;

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// 강조 표시된 HTML을 줄 단위로 나눈다 (줄을 넘는 <span>은 닫았다가 다시 연다)
function splitLines(html) {
  const out = [];
  const stack = [];
  let line = '';
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) { stack.push(m[1]); line += m[1]; }
    else if (m[2]) { stack.pop(); line += m[2]; }
    else if (m[3]) {
      line += '</span>'.repeat(stack.length);
      out.push(line);
      line = stack.join('');
    } else line += m[4];
  }
  out.push(line);
  return out;
}

export async function render({ kind, root, file }) {
  if (kind === 'unknown' && looksBinary(file.data)) {
    throw new Error(`.${file.ext || '(확장자 없음)'} 형식은 아직 지원하지 않습니다.`);
  }
  const { text, encoding } = decodeText(file.data);
  const lines = text.split(/\r\n|\r|\n/).length;

  if (kind === 'markdown') {
    const page = document.createElement('article');
    page.className = 'sheet-page md-page';
    page.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: false }));
    page.querySelectorAll('pre code').forEach((el) => {
      try { hljs.highlightElement(el); } catch { /* 무시 */ }
    });
    page.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      if (/^https?:|^mailto:/i.test(href)) window.api.openExternal(href);
      else if (href.startsWith('#')) scrollPaneTo(root.parentElement, page.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`));
    });
    root.append(page);
    return {
      zoomTarget: page,
      statusText: () => `${encoding} · ${lines.toLocaleString()}줄`,
      info: () => [['인코딩', encoding], ['줄 수', lines.toLocaleString()], ['글자 수', text.length.toLocaleString()]],
    };
  }

  const page = document.createElement('div');
  page.className = 'sheet-page text-page';
  const pre = document.createElement('pre');
  let html;
  const lang = LANG_ALIAS[file.ext] || file.ext;
  if (kind === 'code' && text.length < MAX_HIGHLIGHT && hljs.getLanguage(lang)) {
    try { html = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value; } catch { html = null; }
  }
  if (!html) html = escapeHtml(text);
  const parts = splitLines(html.replace(/\r\n?/g, '\n'));
  pre.innerHTML = parts.map((l) => `<span class="ln">${l}</span>`).join('');
  page.append(pre);
  root.append(page);
  return {
    zoomTarget: page,
    statusText: () => `${encoding} · ${lines.toLocaleString()}줄${hljs.getLanguage(lang) && kind === 'code' ? ' · ' + (hljs.getLanguage(lang).name || lang) : ''}`,
    info: () => [['인코딩', encoding], ['줄 수', lines.toLocaleString()], ['글자 수', text.length.toLocaleString()]],
  };
}
