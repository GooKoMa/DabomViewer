// 한글(.hwp, HWP 5.x) 뷰어 - hwp.js, 실패하면 문서에 들어 있는 미리보기(텍스트/이미지)로 대체
import { Viewer } from 'hwp.js';
import * as CFB from 'cfb';
import { officeNotice, scrollPaneTo, domThumbs } from './common.js';

function readStream(cfb, name) {
  const e = CFB.find(cfb, name);
  return e && e.content ? Uint8Array.from(e.content) : null;
}

function headerFlags(cfb) {
  const fh = readStream(cfb, 'FileHeader');
  if (!fh || fh.length < 40) return { ok: false };
  const sig = new TextDecoder('ascii').decode(fh.subarray(0, 17));
  const flags = fh[36] | (fh[37] << 8) | (fh[38] << 16) | (fh[39] << 24);
  return {
    ok: sig.startsWith('HWP Document File'),
    version: `${fh[35]}.${fh[34]}.${fh[33]}.${fh[32]}`,
    compressed: !!(flags & 1), password: !!(flags & 2), distribution: !!(flags & 4),
  };
}

function imageMime(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return 'application/octet-stream';
}

function fallback(root, cfb, reason, app) {
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.textContent = `${reason} 문서에 함께 저장된 미리보기(첫 쪽 이미지와 앞부분 텍스트)만 보여줍니다. 전체 내용은 한컴오피스 한글 또는 한컴 무료 뷰어로 확인하세요.`;
  const b = document.createElement('button');
  b.className = 'btn';
  b.textContent = '다른 프로그램으로 열기';
  b.onclick = () => app.openDefault();
  notice.append(b);
  root.append(notice);

  const img = cfb && readStream(cfb, 'PrvImage');
  if (img && img.length) {
    const el = document.createElement('img');
    el.className = 'hwp-fallback-img';
    el.src = URL.createObjectURL(new Blob([img], { type: imageMime(img) }));
    root.append(el);
  }
  const txt = cfb && readStream(cfb, 'PrvText');
  if (txt && txt.length) {
    const page = document.createElement('div');
    page.className = 'sheet-page hwpx-page';
    page.style.maxWidth = '794px';
    const text = new TextDecoder('utf-16le').decode(txt).replace(/\u0000+$/, '');
    for (const line of text.split(/\r?\n/)) {
      const p = document.createElement('p');
      p.className = 'hwpx-p';
      p.textContent = line.replace(/<|>/g, '');
      page.append(p);
    }
    root.append(page);
  }
  if (!img && !txt) {
    const p = document.createElement('div');
    p.className = 'state';
    p.textContent = '미리보기 정보도 들어 있지 않은 문서입니다.';
    root.append(p);
  }
}

export async function render({ root, file, app }) {
  const data = file.data;
  let cfb = null;
  try { cfb = CFB.read(data, { type: 'array' }); } catch { /* HWP 3.0 등 */ }
  const head = cfb ? headerFlags(cfb) : { ok: false };

  if (!head.ok) {
    // HWP 3.x 이하 등 오래된 형식
    if (app.officeAvailable()) { app.convertWithOffice(); return {}; }
    throw new Error('HWP 5.0 이전 형식(한글 97 등)이거나 손상된 파일입니다. LibreOffice가 설치되어 있으면 변환해서 볼 수 있습니다.');
  }
  if (head.password || head.distribution) {
    fallback(root, cfb, head.password ? '암호가 걸린 한글 문서입니다.' : '배포용(보안) 한글 문서입니다.', app);
    return { exportNote: '배포용/암호 문서라 미리보기만 변환됨', info: () => [['HWP 버전', head.version], ['상태', head.password ? '암호 설정' : '배포용 문서']] };
  }

  const host = document.createElement('div');
  host.className = 'hwp-host';
  try {
    const v = new Viewer(host, data, { type: 'array' });
    // hwp.js 자체 머리글·내부 스크롤을 걷어내고 우리 창의 스크롤을 쓴다
    const viewer = host.firstElementChild;
    if (viewer) {
      Object.assign(viewer.style, { height: 'auto', overflow: 'visible', background: 'transparent', width: 'auto' });
      const content = [...viewer.children].find((c) => c.style.overflow === 'auto');
      for (const c of [...viewer.children]) if (c !== content) c.remove();
      if (content) Object.assign(content.style, { height: 'auto', overflow: 'visible', padding: '0' });
    }
    v.pages.forEach((p) => {
      p.classList.add('hwp-Page');
      p.style.marginBottom = '18px';
      p.style.overflow = 'hidden';
    });
    root.append(officeNotice(app, '한글 문서는 오픈소스 엔진(hwp.js)으로 그려서 표·그림·글꼴이 원본과 다를 수 있습니다.', { allowOffice: false }));
    root.append(host);
    const pages = v.pages;
    const pane = root.parentElement;
    const first = pages[0];
    return {
      zoomTarget: host,
      thumbs: domThumbs(() => pages),
      printMargin: '0',
      printPageSize: first ? `${first.style.width} ${first.style.height}` : null,
      pageInfo: () => {
        if (!pages.length) return null;
        const z = parseFloat(host.style.zoom) || 1;
        const mid = pane.scrollTop + pane.clientHeight * 0.3;
        let cur = 0;
        pages.forEach((el, i) => { if (el.offsetTop * z <= mid) cur = i; });
        return { current: cur + 1, total: pages.length };
      },
      goToPage: (n) => scrollPaneTo(pane, pages[n - 1]),
      info: () => [['HWP 버전', head.version], ['쪽 수', pages.length]],
      destroy: () => { try { v.distory(); } catch { /* 무시 */ } },
    };
  } catch (e) {
    console.warn('hwp.js 렌더 실패', e);
    host.remove();
    fallback(root, cfb, '이 한글 문서는 내장 엔진으로 완전히 그리지 못했습니다.', app);
    return { exportNote: '내장 엔진으로 그리지 못해 미리보기만 변환됨', info: () => [['HWP 버전', head.version], ['오류', String(e.message || e)]] };
  }
}
