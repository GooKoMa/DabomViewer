// 뷰어 공용 도우미
export function officeNotice(app, text, { allowOffice = true } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'notice';
  const span = document.createElement('span');
  span.className = 'grow';
  wrap.append(span);
  if (!allowOffice) {
    span.textContent = `${text} 정확한 모양은 [다른 프로그램으로 열기]로 확인하세요.`;
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = '다른 프로그램으로 열기';
    b.onclick = () => app.openDefault();
    wrap.append(b);
  } else if (app.officeAvailable()) {
    span.textContent = `${text} LibreOffice로 변환해서 정확하게 볼 수 있습니다.`;
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = '정확하게 보기';
    b.onclick = () => app.convertWithOffice();
    wrap.append(b);
  } else {
    span.textContent = `${text} [다른 프로그램으로 열기]를 쓰거나, LibreOffice를 설치하면 이 창에서 정확하게 볼 수 있습니다.`;
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = '다른 프로그램으로 열기';
    b.onclick = () => app.openDefault();
    wrap.append(b);
  }
  const x = document.createElement('button');
  x.className = 'linkbtn';
  x.textContent = '✕';
  x.title = '닫기';
  x.onclick = () => wrap.remove();
  wrap.append(x);
  return wrap;
}

// 텍스트 인코딩 추정: BOM → UTF-8(엄격) → EUC-KR(CP949)
export function decodeText(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'UTF-8 (BOM)' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16 LE' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16 BE' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' };
  } catch {
    return { text: new TextDecoder('euc-kr').decode(bytes), encoding: 'EUC-KR (CP949)' };
  }
}

export function looksBinary(bytes) {
  const n = Math.min(bytes.length, 8000);
  let zeros = 0;
  for (let i = 0; i < n; i++) if (bytes[i] === 0) zeros++;
  return zeros > 0 && zeros / n > 0.01;
}

// 창(.pane) 안에서만 스크롤한다 (scrollIntoView는 바깥 요소까지 움직여서 쓰지 않음)
export function scrollPaneTo(pane, el, block = 'start') {
  if (!pane || !el) return;
  const pr = pane.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  let dy = er.top - pr.top;
  if (block === 'center') dy -= (pane.clientHeight - er.height) / 2;
  else dy -= 12;
  pane.scrollTop += dy;
  if (er.left < pr.left || er.right > pr.right) pane.scrollLeft += er.left - pr.left - pane.clientWidth / 3;
}
