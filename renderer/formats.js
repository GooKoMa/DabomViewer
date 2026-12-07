// 확장자 → 뷰어 종류
const MAP = {
  pdf: 'pdf',
  hwp: 'hwp', hwt: 'hwp',
  hwpx: 'hwpx', hwtx: 'hwpx',
  docx: 'docx', docm: 'docx', dotx: 'docx', dotm: 'docx',
  doc: 'office', dot: 'office', rtf: 'office', odt: 'office', wpd: 'office', wps: 'office',
  xlsx: 'sheet', xlsm: 'sheet', xlsb: 'sheet', xls: 'sheet', xltx: 'sheet', ods: 'sheet', csv: 'sheet', tsv: 'sheet', numbers: 'sheet',
  pptx: 'pptx', ppsx: 'pptx', potx: 'pptx', pptm: 'pptx',
  ppt: 'office', pps: 'office', odp: 'office', key: 'office',
  png: 'image', jpg: 'image', jpeg: 'image', jfif: 'image', gif: 'image', webp: 'image', bmp: 'image',
  svg: 'image', ico: 'image', avif: 'image',
  md: 'markdown', markdown: 'markdown', mdx: 'markdown',
  txt: 'text', log: 'text', text: 'text', nfo: 'text',
};
const CODE = new Set(['json', 'xml', 'yaml', 'yml', 'ini', 'cfg', 'conf', 'toml', 'env', 'properties',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'pyw', 'ipynb', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'cs', 'java', 'kt', 'kts',
  'go', 'rs', 'swift', 'rb', 'php', 'lua', 'pl', 'r', 'm', 'scala', 'dart', 'sql', 'sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1',
  'html', 'htm', 'xhtml', 'css', 'scss', 'less', 'vue', 'svelte', 'cmake', 'make', 'mk', 'gradle', 'dockerfile',
  'launch', 'urdf', 'xacro', 'sdf', 'world', 'msg', 'srv', 'action', 'srt', 'vtt', 'gitignore', 'diff', 'patch', 'tex', 'bib', 'csproj', 'sln']);

export function kindOf(ext) {
  ext = (ext || '').toLowerCase();
  if (MAP[ext]) return MAP[ext];
  if (CODE.has(ext)) return 'code';
  return 'unknown';
}

export const KIND_LABEL = {
  pdf: 'PDF 문서', hwp: '한글 문서 (HWP)', hwpx: '한글 문서 (HWPX)', docx: 'Word 문서', office: '오피스 문서',
  sheet: '스프레드시트', pptx: 'PowerPoint 프레젠테이션', image: '이미지', text: '텍스트', code: '코드 / 설정 파일',
  markdown: 'Markdown', unknown: '알 수 없는 형식',
};

export const SUPPORTED_BADGES = [
  ['pdf', 'PDF'], ['hwp', 'HWP'], ['hwpx', 'HWPX'], ['docx', 'DOCX'], ['sheet', 'XLSX · XLS · CSV'],
  ['pptx', 'PPTX'], ['image', 'PNG · JPG · GIF · SVG'], ['markdown', 'MD'], ['code', 'TXT · 코드'],
  ['office', 'DOC · PPT · ODT · RTF*'],
];
