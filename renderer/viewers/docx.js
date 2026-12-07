// Word(.docx) 뷰어 - docx-preview
import { renderAsync } from 'docx-preview';
import { officeNotice, scrollPaneTo, domThumbs } from './common.js';

export async function render({ root, file, app }) {
  const host = document.createElement('div');
  host.className = 'docx-host';
  root.append(officeNotice(app, 'Word 문서는 간이 렌더링입니다. 레이아웃이 다르게 보이면'));
  root.append(host);
  await renderAsync(file.data, host, host, {
    className: 'docx',
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    breakPages: true,
    ignoreLastRenderedPageBreak: false,
    experimental: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    renderComments: false,
    renderChanges: false,
    useBase64URL: true,
  });
  // 문서 안 하이퍼링크는 기본 브라우저로
  host.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    e.preventDefault();
    if (/^https?:|^mailto:/i.test(href)) app.openExternal(href);
    else if (href.startsWith('#')) {
      const t = host.querySelector(`[id="${CSS.escape(href.slice(1))}"], a[name="${CSS.escape(href.slice(1))}"]`);
      if (t) scrollPaneTo(root.parentElement, t);
    }
  });
  const sections = () => [...host.querySelectorAll('.docx-wrapper > section.docx')];
  const first = sections()[0];
  const pageSize = first && first.style.width && first.style.minHeight ? `${first.style.width} ${first.style.minHeight}` : null;
  const pane = root.parentElement;
  return {
    zoomTarget: host,
    thumbs: domThumbs(sections, 'docx-wrapper'),
    printMargin: '0',
    printPageSize: pageSize,
    pageInfo: () => {
      const s = sections();
      if (s.length < 2) return null;
      const mid = pane.scrollTop + pane.clientHeight * 0.3;
      let cur = 0;
      s.forEach((el, i) => { if (el.offsetTop * (parseFloat(host.style.zoom) || 1) <= mid) cur = i; });
      return { current: cur + 1, total: s.length };
    },
    goToPage: (n) => scrollPaneTo(pane, sections()[n - 1]),
    info: () => [['쪽 수(추정)', sections().length]],
  };
}
