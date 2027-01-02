// 화면에는 이 함수들만 열어 준다. 파일 경로를 직접 다루는 API는 주지 않는다.
// 인자는 바꾸지 않고 그대로 넘긴다. 형식 검사는 메인이 한다 (undefined가 "undefined" 글자로 저장되는 일을 막으려고).
// (샌드박스 preload는 electron 말고 다른 모듈을 불러올 수 없어서 채널 이름을 문자열로 적는다. main.ts와 맞출 것)
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { InkBreadApi } from './api.js';

const call = (channel: string) => (...args: unknown[]) => ipcRenderer.invoke(channel, ...args);

const api: InkBreadApi = {
  settings: {
    get: call('settings:get'),
    updateView: call('settings:update-view'),
    updateExports: call('settings:update-exports'),
    saveFormat: call('settings:save-format'),
    removeFormat: call('settings:remove-format'),
  },
  project: {
    recent: call('project:recent'),
    forgetRecent: call('project:forget-recent'),
    create: call('project:create'),
    open: call('project:open'),
    openRecent: call('project:open-recent'),
    close: call('project:close'),
    savePlace: call('project:save-place'),
    reveal: call('project:reveal'),
  },
  binder: {
    create: call('binder:create'),
    update: call('binder:update'),
    move: call('binder:move'),
    trash: call('binder:trash'),
    restore: call('binder:restore'),
    emptyTrash: call('binder:empty-trash'),
    purge: call('binder:purge'),
    duplicate: call('binder:duplicate'),
    setList: call('binder:set-list'),
    setCollections: call('binder:set-collections'),
    toggleBookmark: call('binder:toggle-bookmark'),
    addWritten: call('binder:add-written'),
    setSessionTarget: call('binder:set-session-target'),
    setTarget: call('binder:set-target'),
    setTemplate: call('binder:set-template'),
    setTitle: call('binder:set-title'),
  },
  doc: {
    read: call('doc:read'),
    peek: call('doc:peek'),
    write: call('doc:write'),
    counts: call('doc:counts'),
  },
  search: {
    find: call('search:find'),
    replace: call('search:replace'),
  },
  proof: {
    check: call('proof:check'),
    setProofing: call('proof:set-proofing'),
    misspelled: call('proof:misspelled'),
    suggest: call('proof:suggest'),
  },
  refs: {
    setCiting: call('refs:set-citing'),
    save: call('refs:save'),
    remove: call('refs:remove'),
    importRis: call('refs:import-ris'),
    searchZotero: call('refs:zotero'),
  },
  import: {
    pick: call('import:pick'),
    dropped: call('import:dropped'),
    run: call('import:run'),
    drop: call('import:drop'),
  },
  export: {
    setBook: call('export:set-book'),
    pickCover: call('export:pick-cover'),
    removeCover: call('export:remove-cover'),
    coverInfo: call('export:cover-info'),
    openLink: call('export:open-link'),
    run: call('export:run'),
    reveal: call('export:reveal'),
    open: call('export:open'),
  },
  snapshot: {
    read: call('snapshot:read'),
    list: call('snapshot:list'),
    create: call('snapshot:create'),
    restore: call('snapshot:restore'),
    remove: call('snapshot:remove'),
  },
  menu: {
    setFormat: call('menu:set-format'),
    popup: call('menu:popup'),
  },
  update: {
    state: call('update:state'),
    download: call('update:download'),
    install: call('update:install'),
    openNotes: call('update:open-notes'),
  },
  events: {
    onMenu(fn) {
      const listener = (_e: IpcRendererEvent, ...args: Parameters<typeof fn>) => fn(...args);
      ipcRenderer.on('event:menu', listener);
      return () => ipcRenderer.removeListener('event:menu', listener);
    },
    onUpdate(fn) {
      const listener = (_e: IpcRendererEvent, state: Parameters<typeof fn>[0]) => fn(state);
      ipcRenderer.on('event:update', listener);
      return () => ipcRenderer.removeListener('event:update', listener);
    },
    onExternalChange(fn) {
      const listener = (_e: IpcRendererEvent, change: Parameters<typeof fn>[0]) => fn(change);
      ipcRenderer.on('event:external-change', listener);
      return () => ipcRenderer.removeListener('event:external-change', listener);
    },
    onStay(fn) {
      const listener = () => fn();
      ipcRenderer.on('event:stay', listener);
      return () => ipcRenderer.removeListener('event:stay', listener);
    },
    onFlushRequest(fn) {
      const listener = (_e: IpcRendererEvent, token: string) => {
        fn().then(
          (saved) => ipcRenderer.send('event:flushed', token, saved === true),
          () => ipcRenderer.send('event:flushed', token, false),
        );
      };
      ipcRenderer.on('event:flush', listener);
      return () => ipcRenderer.removeListener('event:flush', listener);
    },
  },
} as InkBreadApi;

contextBridge.exposeInMainWorld('inkbread', api);
