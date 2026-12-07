// 옛 오피스 형식(.doc .ppt .rtf .odt .odp ...) - 설치된 LibreOffice로 PDF 변환 후 표시
export async function render({ root, file, app }) {
  if (app.officeAvailable()) {
    app.convertWithOffice();
    return {};
  }
  const h = app.h;
  root.append(h('div', { class: 'state' }, h('div', { class: 'box' },
    h('h3', {}, `.${file.ext} 형식은 LibreOffice가 있어야 볼 수 있습니다`),
    h('div', {}, '옛 Word(.doc)·PowerPoint(.ppt)·OpenDocument·RTF 문서는 구조가 복잡해서, 무료 오피스 프로그램인 LibreOffice를 설치해 두면 다봄 뷰어가 자동으로 PDF로 바꿔 보여줍니다. 설치 후 이 탭에서 F5를 누르세요.'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: () => app.openExternal('https://ko.libreoffice.org/download/download/') }, 'LibreOffice 내려받기'),
      h('button', { class: 'btn', onclick: async () => { if (await app.pickOffice()) app.convertWithOffice(); } }, '이미 설치함 (위치 지정)'),
      h('button', { class: 'btn', onclick: () => app.openDefault() }, '다른 프로그램으로 열기')))));
  return {};
}
