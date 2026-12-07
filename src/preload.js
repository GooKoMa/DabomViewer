'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('api', {
  ready: () => invoke('renderer-ready'),
  openDialog: () => invoke('open-dialog'),
  readFile: (p) => invoke('read-file', p),
  fileExists: (p) => invoke('file-exists', p),
  recent: {
    get: () => invoke('recent:get'),
    remove: (p) => invoke('recent:remove', p),
    clear: () => invoke('recent:clear'),
  },
  settings: {
    get: () => invoke('settings:get'),
    set: (patch) => invoke('settings:set', patch),
  },
  setTitle: (t) => invoke('set-title', t),
  print: () => invoke('print'),
  exportPdf: (name) => invoke('export-pdf', name),
  saveCopy: (p) => invoke('save-copy', p),
  showInFolder: (p) => invoke('show-in-folder', p),
  openDefault: (p) => invoke('open-default', p),
  openExternal: (u) => invoke('open-external', u),
  toggleFullscreen: () => invoke('fullscreen'),
  office: {
    available: () => invoke('office:available'),
    pick: () => invoke('office:pick'),
    convert: (p) => invoke('office:convert', p),
  },
  appInfo: () => invoke('app-info'),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  onOpenFiles: (cb) => ipcRenderer.on('open-files', (_e, files) => cb(files)),
  modeReady: () => invoke('mode-ready'),
  watch: { set: (paths) => invoke('watch:set', paths) },
  onFileChanged: (cb) => ipcRenderer.on('file-changed', (_e, info) => cb(info)),
  batch: {
    pickFiles: () => invoke('batch:pick-files'),
    pickFolder: () => invoke('batch:pick-folder'),
    run: (files, outDir) => invoke('batch:run', files, outDir),
    cancel: () => invoke('batch:cancel'),
    onProgress: (cb) => ipcRenderer.on('batch:progress', (_e, p) => cb(p)),
    onStart: (cb) => ipcRenderer.on('batch:start', (_e, files) => cb(files)),
  },
});
