// 이미지 뷰어
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', avif: 'image/avif',
};

export async function render({ root, pane, file }) {
  const url = URL.createObjectURL(new Blob([file.data], { type: MIME[file.ext] || 'application/octet-stream' }));
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => { throw new Error('이미지를 해석할 수 없습니다.'); });
  root.classList.add('image-root');
  root.append(img);
  const nw = img.naturalWidth || 800;
  const nh = img.naturalHeight || 600;
  let zoom = 1;
  const apply = () => {
    img.style.width = `${Math.round(nw * zoom)}px`;
    img.style.height = `${Math.round(nh * zoom)}px`;
  };
  const fit = () => Math.min(1, (pane.clientWidth - 48) / nw, (pane.clientHeight - 48) / nh);
  zoom = fit();
  apply();
  return {
    getZoom: () => zoom,
    setZoom: (z) => { zoom = z; apply(); },
    fitWidth: () => { zoom = fit(); apply(); },
    statusText: () => `${nw} × ${nh} px`,
    info: () => [['해상도', `${nw} × ${nh} px`]],
    destroy: () => URL.revokeObjectURL(url),
  };
}
