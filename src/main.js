'use strict';
// 다봄 뷰어 - 메인 프로세스
const {
  app, BrowserWindow, ipcMain, dialog, Menu, shell, protocol, nativeTheme, clipboard,
} = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

const APP_TITLE = '다봄 뷰어';
const OUT_DIR = path.join(__dirname, '..', 'out');
const MAX_FILE_BYTES = 1024 * 1024 * 1024; // 1GB
const MAX_RECENT = 20;

app.setName('DabomViewer');
if (process.platform === 'win32') app.setAppUserModelId('kr.dabom.viewer');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

// ---------------------------------------------------------------- 실행 모드
// --render-preview <파일> <출력폴더> : 탐색기 미리 보기 창용 PNG를 만들고 종료 (단일 인스턴스 잠금 없이 따로 실행)
// --to-pdf <파일...>                 : 탐색기 오른쪽 클릭 'PDF로 변환'
const PREVIEW_IDX = process.argv.indexOf('--render-preview');
const PREVIEW_MODE = PREVIEW_IDX >= 0;

let win = null;
let rendererReady = false;
const pendingFiles = [];
const pendingConvert = [];
let convertFlushTimer = null;

function filesFromArgv(argv, cwd) {
  const args = argv.slice(app.isPackaged ? 1 : 2);
  const out = [];
  for (const a of args) {
    if (!a || a.startsWith('-')) continue;
    const p = path.resolve(cwd || process.cwd(), a);
    try {
      if (fs.statSync(p).isFile()) out.push(p);
    } catch { /* 무시 */ }
  }
  return out;
}

function handleArgv(argv, cwd) {
  const files = filesFromArgv(argv, cwd);
  if (argv.includes('--to-pdf')) queueConvert(files);
  else sendOpenFiles(files);
}

function sendOpenFiles(files) {
  if (!files.length) return;
  if (win && rendererReady) win.webContents.send('open-files', files);
  else pendingFiles.push(...files);
}

// 여러 파일을 한꺼번에 오른쪽 클릭하면 파일마다 프로세스가 따로 뜨므로 잠깐 모았다가 한 번에 넘긴다
function queueConvert(files) {
  if (!files.length) return;
  pendingConvert.push(...files);
  clearTimeout(convertFlushTimer);
  convertFlushTimer = setTimeout(flushConvert, 500);
}
function flushConvert() {
  if (!win || !rendererReady || !pendingConvert.length) return;
  win.webContents.send('batch:start', pendingConvert.splice(0));
}

if (!PREVIEW_MODE) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }
  app.on('second-instance', (_e, argv, cwd) => {
    handleArgv(argv, cwd);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}

// macOS 대비 (윈도우에서는 쓰이지 않음)
app.on('open-file', (e, p) => { e.preventDefault(); sendOpenFiles([p]); });

// ---------------------------------------------------------------- 설정 / 최근 파일
const userDir = () => app.getPath('userData');
const settingsPath = () => path.join(userDir(), 'settings.json');
const recentPath = () => path.join(userDir(), 'recent.json');

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJson(p, v) {
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(v, null, 2));
  } catch (e) { console.error(e); }
}

let settings = null;
function getSettings() {
  if (!settings) {
    settings = Object.assign(
      { theme: 'system', invertDocs: false, autoReload: true, showSidebar: true, bounds: null, maximized: false, sofficePath: '' },
      readJson(settingsPath(), {}),
    );
  }
  return settings;
}
function saveSettings() { writeJson(settingsPath(), settings); }

function getRecent() {
  const list = readJson(recentPath(), []);
  return Array.isArray(list) ? list.filter((r) => r && typeof r.path === 'string') : [];
}
function addRecent(p) {
  let list = getRecent().filter((r) => r.path.toLowerCase() !== p.toLowerCase());
  list.unshift({ path: p, name: path.basename(p), time: Date.now() });
  list = list.slice(0, MAX_RECENT);
  writeJson(recentPath(), list);
  try { app.addRecentDocument(p); } catch { /* 무시 */ }
  return list;
}

// ---------------------------------------------------------------- LibreOffice (선택)
function findSoffice() {
  const s = getSettings();
  const cands = [];
  if (s.sofficePath) cands.push(s.sofficePath);
  if (process.platform === 'win32') {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432]) {
      if (base) cands.push(path.join(base, 'LibreOffice', 'program', 'soffice.exe'));
    }
  } else {
    cands.push('/usr/bin/soffice', '/usr/bin/libreoffice', '/usr/local/bin/soffice',
      '/Applications/LibreOffice.app/Contents/MacOS/soffice');
  }
  return cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
}

let convertQueue = Promise.resolve();
function convertToPdf(src) {
  const run = async () => {
    const soffice = findSoffice();
    if (!soffice) throw new Error('LibreOffice를 찾을 수 없습니다.');
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'dabom-'));
    const profile = path.join(userDir(), 'lo-profile');
    // 원본 파일 이름에 특수문자가 있어도 안전하도록 임시 복사본을 변환
    const ext = path.extname(src);
    const tmpSrc = path.join(work, 'input' + ext);
    await fsp.copyFile(src, tmpSrc);
    await new Promise((resolve, reject) => {
      execFile(soffice, [
        `-env:UserInstallation=${pathToFileURL(profile).href}`,
        '--headless', '--norestore', '--nologo', '--nodefault',
        '--convert-to', 'pdf', '--outdir', work, tmpSrc,
      ], { timeout: 180000, windowsHide: true }, (err) => (err ? reject(err) : resolve()));
    });
    const out = path.join(work, 'input.pdf');
    const data = await fsp.readFile(out);
    fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    return data;
  };
  const p = convertQueue.then(run, run);
  convertQueue = p.catch(() => {});
  return p;
}

// ---------------------------------------------------------------- 정적 파일 서빙 (app://bundle/...)
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.map': 'application/json',
};
function registerAppProtocol() {
  protocol.handle('app', async (req) => {
    try {
      const u = new URL(req.url);
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
      const full = path.normalize(path.join(OUT_DIR, rel));
      if (!full.startsWith(OUT_DIR)) return new Response('forbidden', { status: 403 });
      const data = await fsp.readFile(full);
      return new Response(data, {
        headers: { 'content-type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' },
      });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

// ---------------------------------------------------------------- 창
function createWindow() {
  const s = getSettings();
  const b = s.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1280,
    height: b.height || 860,
    x: b.x, y: b.y,
    minWidth: 640, minHeight: 420,
    title: APP_TITLE,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f22' : '#f3f4f6',
    icon: path.join(OUT_DIR, 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (s.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  win.on('close', () => {
    s.maximized = win.isMaximized();
    if (!s.maximized && !win.isMinimized()) s.bounds = win.getBounds();
    saveSettings();
  });
  win.on('closed', () => { win = null; rendererReady = false; });

  // 문서 안의 링크로 앱이 다른 페이지로 이동하지 않도록 막고, 외부 링크는 기본 브라우저로 연다
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) {
      e.preventDefault();
      openExternalSafe(url);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { openExternalSafe(url); return { action: 'deny' }; });

  win.webContents.on('context-menu', (_e, params) => {
    const items = [];
    if (params.selectionText) items.push({ label: '복사', role: 'copy' });
    if (params.isEditable) items.push({ label: '붙여넣기', role: 'paste' });
    if (params.linkURL && /^https?:/i.test(params.linkURL)) {
      items.push({ label: '링크 열기', click: () => openExternalSafe(params.linkURL) });
      items.push({ label: '링크 주소 복사', click: () => clipboard.writeText(params.linkURL) });
    }
    items.push({ label: '모두 선택', role: 'selectAll' });
    if (params.selectionText) {
      items.push({ type: 'separator' });
      const q = params.selectionText.trim().slice(0, 100);
      items.push({ label: `웹에서 "${q.length > 20 ? q.slice(0, 20) + '…' : q}" 검색`,
        click: () => openExternalSafe('https://www.google.com/search?q=' + encodeURIComponent(q)) });
    }
    Menu.buildFromTemplate(items).popup({ window: win });
  });

  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && input.control && input.shift) {
      win.webContents.toggleDevTools();
    }
  });

  win.loadURL('app://bundle/index.html');
}

function openExternalSafe(url) {
  if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
}

// ---------------------------------------------------------------- IPC
const OPEN_FILTERS = [
  { name: '지원하는 모든 문서', extensions: ['pdf', 'hwp', 'hwpx', 'docx', 'doc', 'rtf', 'odt', 'xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv', 'pptx', 'ppsx', 'ppt', 'odp', 'txt', 'md', 'markdown', 'json', 'xml', 'yaml', 'yml', 'log', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif'] },
  { name: 'PDF', extensions: ['pdf'] },
  { name: '한글 문서', extensions: ['hwp', 'hwpx'] },
  { name: 'Word 문서', extensions: ['docx', 'doc', 'rtf', 'odt'] },
  { name: 'Excel 통합 문서', extensions: ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv'] },
  { name: 'PowerPoint', extensions: ['pptx', 'ppsx', 'ppt', 'odp'] },
  { name: '이미지', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif'] },
  { name: '모든 파일', extensions: ['*'] },
];

function registerIpc() {
  ipcMain.handle('renderer-ready', () => {
    rendererReady = true;
    const initial = pendingFiles.splice(0);
    setTimeout(flushConvert, 300);
    return initial;
  });
  ipcMain.handle('mode-ready', (e) => {
    const r = modeWaiters.get(e.sender.id);
    if (r) { modeWaiters.delete(e.sender.id); r(); }
  });

  // 파일 변경 감시
  ipcMain.handle('watch:set', (_e, paths) => setWatched(Array.isArray(paths) ? paths : []));

  // PDF 일괄 변환
  ipcMain.handle('batch:pick-files', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'PDF로 변환할 문서 선택', properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '변환할 수 있는 문서', extensions: ['hwp', 'hwpx', 'docx', 'doc', 'rtf', 'odt', 'xlsx', 'xls', 'xlsm', 'ods', 'csv', 'pptx', 'ppt', 'odp', 'md', 'txt', 'png', 'jpg', 'jpeg'] },
        { name: '한글 문서', extensions: ['hwp', 'hwpx'] },
        { name: '모든 파일', extensions: ['*'] },
      ],
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('batch:pick-folder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'PDF를 저장할 폴더', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('batch:run', async (e, files, outDir) => {
    batchCancel = false;
    const results = [];
    for (let i = 0; i < files.length; i++) {
      if (batchCancel) { e.sender.send('batch:progress', { index: i, status: 'cancelled' }); results.push({ status: 'cancelled' }); continue; }
      e.sender.send('batch:progress', { index: i, status: 'running' });
      try {
        const r = await exportOne(files[i], outDir);
        e.sender.send('batch:progress', { index: i, status: r.skipped ? 'skipped' : 'done', out: r.out, note: r.note });
        results.push({ status: 'done', ...r });
      } catch (err) {
        const msg = String(err && err.message ? err.message : err);
        e.sender.send('batch:progress', { index: i, status: 'error', error: msg });
        results.push({ status: 'error', error: msg });
      }
    }
    closeExportWin();
    return results;
  });
  ipcMain.handle('batch:cancel', () => { batchCancel = true; });

  ipcMain.handle('open-dialog', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '문서 열기', properties: ['openFile', 'multiSelections'], filters: OPEN_FILTERS,
    });
    return r.canceled ? [] : r.filePaths;
  });

  ipcMain.handle('read-file', async (_e, p) => {
    const st = await fsp.stat(p);
    if (!st.isFile()) throw new Error('파일이 아닙니다.');
    if (st.size > MAX_FILE_BYTES) throw new Error('파일이 너무 큽니다 (1GB 초과).');
    const data = await fsp.readFile(p);
    if (BrowserWindow.fromWebContents(_e.sender) === win) addRecent(p);
    return {
      path: p, name: path.basename(p), ext: path.extname(p).slice(1).toLowerCase(),
      size: st.size, mtime: st.mtimeMs, data,
    };
  });

  ipcMain.handle('file-exists', async (_e, p) => {
    try { return (await fsp.stat(p)).isFile(); } catch { return false; }
  });

  ipcMain.handle('recent:get', () => getRecent());
  ipcMain.handle('recent:remove', (_e, p) => {
    const list = getRecent().filter((r) => r.path !== p);
    writeJson(recentPath(), list);
    return list;
  });
  ipcMain.handle('recent:clear', () => {
    writeJson(recentPath(), []);
    try { app.clearRecentDocuments(); } catch { /* 무시 */ }
    return [];
  });

  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('settings:set', (_e, patch) => {
    const s = getSettings();
    for (const k of ['theme', 'invertDocs', 'autoReload', 'showSidebar', 'sofficePath']) if (k in patch) s[k] = patch[k];
    if ('theme' in patch) nativeTheme.themeSource = s.theme;
    saveSettings();
    return s;
  });

  ipcMain.handle('set-title', (_e, t) => { if (win) win.setTitle(t ? `${t} - ${APP_TITLE}` : APP_TITLE); });

  ipcMain.handle('print', () => new Promise((resolve) => {
    win.webContents.print({ printBackground: true }, (ok, reason) => resolve({ ok, reason }));
  }));

  ipcMain.handle('export-pdf', async (_e, defaultName) => {
    const r = await dialog.showSaveDialog(win, {
      title: 'PDF로 내보내기',
      defaultPath: path.join(app.getPath('documents'), defaultName || '문서.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePath) return null;
    const data = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    await fsp.writeFile(r.filePath, data);
    return r.filePath;
  });

  ipcMain.handle('save-copy', async (_e, src) => {
    const ext = path.extname(src).slice(1);
    const r = await dialog.showSaveDialog(win, {
      title: '다른 이름으로 저장',
      defaultPath: path.join(app.getPath('documents'), path.basename(src)),
      filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [],
    });
    if (r.canceled || !r.filePath) return null;
    await fsp.copyFile(src, r.filePath);
    return r.filePath;
  });

  ipcMain.handle('show-in-folder', (_e, p) => shell.showItemInFolder(p));
  ipcMain.handle('open-default', (_e, p) => shell.openPath(p));
  ipcMain.handle('open-external', (_e, url) => openExternalSafe(url));
  ipcMain.handle('fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); return win && win.isFullScreen(); });

  ipcMain.handle('office:available', () => !!findSoffice());
  ipcMain.handle('office:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'soffice.exe 위치 선택', properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'soffice.exe', extensions: ['exe'] }] : [],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    getSettings().sofficePath = r.filePaths[0];
    saveSettings();
    return r.filePaths[0];
  });
  ipcMain.handle('office:convert', (_e, p) => convertToPdf(p));

  ipcMain.handle('app-info', () => ({
    version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome,
    platform: process.platform, userData: userDir(),
  }));
}

// ---------------------------------------------------------------- 파일 변경 감시
// 편집기는 저장할 때 파일을 지우고 새로 만드는 경우가 많아서, 파일이 아니라 폴더를 감시한다
const dirWatchers = new Map(); // 폴더(소문자) → { watcher, files: Map(이름소문자 → 전체경로) }
const lastSig = new Map();
const changeTimers = new Map();

function sigOf(p) {
  try { const st = fs.statSync(p); return `${st.mtimeMs}:${st.size}`; } catch { return 'missing'; }
}

function setWatched(paths) {
  const want = new Map();
  for (const p of paths) {
    const dir = path.dirname(p);
    const key = dir.toLowerCase();
    if (!want.has(key)) want.set(key, { dir, files: new Map() });
    want.get(key).files.set(path.basename(p).toLowerCase(), p);
  }
  for (const [key, ent] of dirWatchers) {
    if (!want.has(key)) { try { ent.watcher.close(); } catch { /* 무시 */ } dirWatchers.delete(key); }
  }
  for (const [key, w] of want) {
    for (const p of w.files.values()) if (!lastSig.has(p)) lastSig.set(p, sigOf(p));
    const ent = dirWatchers.get(key);
    if (ent) { ent.files = w.files; continue; }
    try {
      const entry = { files: w.files, watcher: null };
      entry.watcher = fs.watch(w.dir, { persistent: false }, (_type, name) => {
        const targets = name ? [entry.files.get(String(name).toLowerCase())].filter(Boolean) : [...entry.files.values()];
        for (const t of targets) scheduleCheck(t);
      });
      entry.watcher.on('error', () => { try { entry.watcher.close(); } catch { /* 무시 */ } dirWatchers.delete(key); });
      dirWatchers.set(key, entry);
    } catch { /* 감시할 수 없는 위치(일부 네트워크 드라이브 등) */ }
  }
}

function scheduleCheck(p) {
  clearTimeout(changeTimers.get(p));
  changeTimers.set(p, setTimeout(() => {
    changeTimers.delete(p);
    const sig = sigOf(p);
    if (sig === lastSig.get(p)) return;
    lastSig.set(p, sig);
    if (win && rendererReady) win.webContents.send('file-changed', { path: p, exists: sig !== 'missing' });
  }, 700));
}

// ---------------------------------------------------------------- PDF 변환 엔진 (숨은 창에서 그린 뒤 printToPDF)
const OFFICE_EXTS = new Set(['doc', 'dot', 'rtf', 'odt', 'wpd', 'wps', 'ppt', 'pps', 'odp', 'key']);
const modeWaiters = new Map();
let exportWin = null;
let batchCancel = false;

function workerWindow(mode, opts = {}) {
  const w = new BrowserWindow({
    show: false, width: opts.width || 1100, height: opts.height || 1400,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, offscreen: !!opts.offscreen, spellcheck: false,
    },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  const ready = new Promise((resolve) => modeWaiters.set(w.webContents.id, resolve));
  w.loadURL(`app://bundle/index.html?mode=${mode}`);
  return ready.then(() => w);
}

async function getExportWin() {
  if (exportWin && !exportWin.isDestroyed()) return exportWin;
  exportWin = await workerWindow('export');
  return exportWin;
}
function closeExportWin() {
  if (exportWin && !exportWin.isDestroyed()) exportWin.destroy();
  exportWin = null;
}

async function uniquePath(p) {
  const dir = path.dirname(p);
  const ext = path.extname(p);
  const base = path.basename(p, ext);
  let cand = p;
  for (let i = 1; ; i++) {
    try { await fsp.access(cand); } catch { return cand; }
    cand = path.join(dir, `${base} (${i})${ext}`);
  }
}

async function exportOne(src, outDir) {
  const ext = path.extname(src).slice(1).toLowerCase();
  if (ext === 'pdf') return { skipped: true, note: '이미 PDF입니다' };
  const base = path.basename(src, path.extname(src));
  const out = await uniquePath(path.join(outDir || path.dirname(src), base + '.pdf'));
  let data;
  let note;
  if (OFFICE_EXTS.has(ext)) {
    if (!findSoffice()) throw new Error(`.${ext} 형식은 LibreOffice가 있어야 변환할 수 있습니다`);
    data = await convertToPdf(src);
  } else {
    const w = await getExportWin();
    const r = await w.webContents.executeJavaScript(`window.__dabomMode.prepare(${JSON.stringify(src)})`, true);
    if (!r || !r.ok) throw new Error((r && r.error) || '문서를 그리지 못했습니다');
    note = r.note;
    try {
      data = await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    } finally {
      await w.webContents.executeJavaScript('window.__dabomMode.cleanup()', true).catch(() => {});
    }
  }
  await fsp.writeFile(out, data);
  return { out, note };
}

// ---------------------------------------------------------------- 탐색기 미리 보기용 PNG 만들기
async function runPreview() {
  const file = process.argv[PREVIEW_IDX + 1];
  const outDir = process.argv[PREVIEW_IDX + 2];
  const fail = (msg) => {
    try { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, 'error.txt'), msg, 'utf8'); } catch { /* 무시 */ }
    app.exit(1);
  };
  if (!file || !outDir) { app.exit(2); return; }
  setTimeout(() => fail('시간 초과'), 45000);
  await app.whenReady();
  registerAppProtocol();
  registerIpc();
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const w = await workerWindow('preview', { width: 860, height: 1200, offscreen: true });
    const info = await w.webContents.executeJavaScript(`window.__dabomMode.preview(${JSON.stringify(file)})`, true);
    if (!info || !info.ok) { fail((info && info.error) || '미리 보기를 만들 수 없습니다'); return; }
    const MAX_SHOTS = 4;
    let n = 0;
    for (let i = 0; i < MAX_SHOTS; i++) {
      const more = await w.webContents.executeJavaScript(`window.__dabomMode.scrollStep(${i})`, true);
      if (!more) break;
      await new Promise((r) => setTimeout(r, i === 0 ? 400 : 700));
      const img = await w.webContents.capturePage();
      if (img.isEmpty()) break;
      fs.writeFileSync(path.join(outDir, `page-${i}.png`), img.toPNG());
      n++;
    }
    fs.writeFileSync(path.join(outDir, 'done.txt'), String(n), 'utf8');
    app.exit(0);
  } catch (e) {
    fail(String(e && e.message ? e.message : e));
  }
}

// ---------------------------------------------------------------- 시작
Menu.setApplicationMenu(null);

if (PREVIEW_MODE) {
  app.setPath('userData', path.join(app.getPath('appData'), 'DabomViewer', 'PreviewProfile'));
  app.disableHardwareAcceleration();
  runPreview();
} else {
  app.whenReady().then(() => {
    nativeTheme.themeSource = getSettings().theme || 'system';
    registerAppProtocol();
    registerIpc();
    handleArgv(process.argv, process.cwd());
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
