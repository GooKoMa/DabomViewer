// PowerPoint(.pptx) 뷰어 - pptx-preview
import { init } from 'pptx-preview';
import JSZip from 'jszip';
import { officeNotice, scrollPaneTo, domThumbs } from './common.js';

export async function render({ root, pane, file, app }) {
  // 슬라이드 비율을 presentation.xml에서 읽는다
  let ratio = 9 / 16;
  let slideCount = 0;
  const buf = file.data.buffer.slice(file.data.byteOffset, file.data.byteOffset + file.data.byteLength);
  try {
    const zip = await JSZip.loadAsync(buf);
    const pres = await zip.file('ppt/presentation.xml')?.async('string');
    const m = pres && pres.match(/<p:sldSz[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/);
    if (m) ratio = Number(m[2]) / Number(m[1]);
    slideCount = Object.keys(zip.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
  } catch { /* 무시 */ }

  root.append(officeNotice(app, '프레젠테이션은 간이 렌더링입니다. 글꼴·도형·애니메이션이 원본과 다를 수 있습니다.'));
  const width = 960;
  const host = document.createElement('div');
  host.className = 'pptx-host';
  host.style.width = `${width}px`;
  root.append(host);
  const previewer = init(host, { width, height: Math.round(width * ratio), mode: 'list' });
  await previewer.preview(buf);

  // 화면 폭에 맞춰 처음 배율 결정
  const fit = Math.min(1.5, Math.max(0.4, (pane.clientWidth - 56) / width));
  const slides = () => [...host.querySelectorAll('.pptx-preview-slide-wrapper')];

  return {
    zoomTarget: host,
    thumbs: domThumbs(slides, 'pptx-preview-wrapper'),
    initialZoom: fit,
    printMargin: '0',
    printPageSize: `${width}px ${Math.round(width * ratio)}px`,
    pageInfo: () => {
      const s = slides();
      if (!s.length) return null;
      const z = parseFloat(host.style.zoom) || 1;
      const mid = pane.scrollTop + pane.clientHeight * 0.3;
      let cur = 0;
      s.forEach((el, i) => { if ((el.offsetTop) * z <= mid) cur = i; });
      return { current: cur + 1, total: s.length };
    },
    goToPage: (n) => scrollPaneTo(pane, slides()[n - 1]),
    info: () => [['슬라이드 수', slideCount || slides().length], ['비율', ratio > 0.7 ? '4:3' : '16:9']],
    destroy: () => { try { previewer.destroy(); } catch { /* 무시 */ } },
  };
}
