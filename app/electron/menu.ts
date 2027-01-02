// 앱 메뉴 막대. 화면이 할 일은 명령 이름만 보내고(event:menu), 할 수 있는지는 화면이 다시 본다.
import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { RecentEntry } from '../core/recent.js';
import type { MenuCommand } from './api.js';

export const HOME = 'https://doitlab.dev/products/inkbread/';
const SUPPORT = 'mailto:swahn@doitlab.dev?subject=' + encodeURIComponent('[InkBread] 문제 알리기');

export interface MenuState {
  /** 프로젝트가 열려 있다 */
  project: boolean;
  /** 원고를 고치는 화면이다 (서식을 쓸 수 있다) */
  format: boolean;
  recent: RecentEntry[];
}

/** 글을 쓰는 칸이나 고른 글에서 우클릭하면 뜨는 메뉴. 바인더의 메뉴는 화면이 popupMenu로 띄운다 */
export function setupEditMenu(win: BrowserWindow, canFormat: () => boolean, command: (command: MenuCommand) => void) {
  win.webContents.on('context-menu', (_e, { isEditable, selectionText, editFlags, formControlType }) => {
    if (!isEditable && !selectionText) return;
    const copy: MenuItemConstructorOptions = { role: 'copy', label: '복사', enabled: editFlags.canCopy };
    const item = (label: string, name: MenuCommand): MenuItemConstructorOptions => ({ label, click: () => command(name) });
    // 입력칸이 아닌 글 쓰는 곳은 원고뿐이다
    const isManuscript = isEditable && formControlType === 'none' && canFormat();
    Menu.buildFromTemplate(
      isEditable
        ? [
            { role: 'cut', label: '잘라내기', enabled: editFlags.canCut },
            copy,
            { role: 'paste', label: '붙여넣기', enabled: editFlags.canPaste },
            { role: 'pasteAndMatchStyle', label: '서식 없이 붙여넣기', enabled: editFlags.canPaste },
            { type: 'separator' },
            ...(isManuscript
              ? [item('굵게', 'bold'), item('기울임', 'italic'), item('인용', 'quote'), item('각주', 'note'), item('문서 링크 걸기·빼기', 'link'), { type: 'separator' } satisfies MenuItemConstructorOptions]
              : []),
            { role: 'selectAll', label: '모두 선택', enabled: editFlags.canSelectAll },
          ]
        : [copy],
    ).popup({ window: win });
  });
}

/** 화면이 준 이름들로 메뉴를 띄우고, 고른 것의 차례를 돌려준다. 고르지 않고 닫으면 null */
export function popupMenu(win: BrowserWindow, labels: (string | null)[]): Promise<number | null> {
  return new Promise((resolve) => {
    // 고르면 메뉴가 다 닫힌 뒤에 답한다. 닫혔다는 알림이 누른 것보다 먼저 오기도 해서, 안 고른 것은 더 기다렸다 답한다
    const items = labels.map((label, i): MenuItemConstructorOptions => (label === null ? { type: 'separator' } : { label: label.replaceAll('&', '&&'), click: () => setTimeout(() => resolve(i), 50) }));
    Menu.buildFromTemplate(items).popup({ window: win, callback: () => setTimeout(() => resolve(null), 500) });
  });
}

export function setupMenu(state: MenuState, on: { command(command: MenuCommand, arg?: string): void; checkUpdate(): void; licenses(): void }) {
  const isMac = process.platform === 'darwin';
  const item = (label: string, command: MenuCommand, enabled: boolean, accelerator?: string): MenuItemConstructorOptions => ({ id: command, label, accelerator, enabled, click: () => on.command(command) });
  const line: MenuItemConstructorOptions = { type: 'separator' };
  const about: MenuItemConstructorOptions = { label: 'InkBread 정보', click: () => app.showAboutPanel() };
  const update: MenuItemConstructorOptions = { id: 'check-update', label: '업데이트 확인…', click: on.checkUpdate };
  app.setAboutPanelOptions({ applicationName: 'InkBread', applicationVersion: app.getVersion(), copyright: '© 2026 Doitlab', website: HOME });

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac
        ? [
            {
              label: 'InkBread',
              submenu: [about, update, line, { role: 'hide', label: 'InkBread 숨기기' }, { role: 'hideOthers', label: '기타 숨기기' }, { role: 'unhide', label: '모두 보기' }, line, { role: 'quit', label: 'InkBread 종료' }],
            } satisfies MenuItemConstructorOptions,
          ]
        : []),
      {
        label: '파일',
        submenu: [
          item('새 문서', 'new-doc', state.project, 'CmdOrCtrl+N'),
          item('새 폴더', 'new-folder', state.project, 'Shift+CmdOrCtrl+N'),
          line,
          item('이름 바꾸기', 'rename', state.project, 'F2'),
          item('복제', 'duplicate', state.project),
          line,
          item('프로젝트 열기…', 'open-project', true, 'CmdOrCtrl+O'),
          {
            id: 'recent',
            label: '최근 프로젝트',
            enabled: state.recent.length > 0,
            submenu: state.recent.map((r) => ({ label: r.title.replaceAll('&', '&&'), sublabel: r.dir, click: () => on.command('open-recent', r.dir) })),
          },
          line,
          item('가져오기…', 'import', state.project),
          item('내보내기…', 'export', state.project, 'CmdOrCtrl+E'),
          line,
          item('프로젝트 닫기', 'close-project', state.project, 'Shift+CmdOrCtrl+W'),
          ...(isMac ? [] : [line, { role: 'quit', label: '끝내기' } satisfies MenuItemConstructorOptions]),
        ],
      },
      {
        label: '편집',
        submenu: [
          // 기본 기능(role)은 에디터의 실행 기록을 몰라서 '다시 실행'이 되지 않는다
          item('실행 취소', 'undo', true, 'CmdOrCtrl+Z'),
          item('다시 실행', 'redo', true, 'Shift+CmdOrCtrl+Z'),
          line,
          { role: 'cut', label: '잘라내기' },
          { role: 'copy', label: '복사' },
          { role: 'paste', label: '붙여넣기' },
          { role: 'pasteAndMatchStyle', label: '서식 없이 붙여넣기' },
          { role: 'selectAll', label: '모두 선택' },
          line,
          item('찾기·바꾸기', 'search', state.project, 'CmdOrCtrl+F'),
        ],
      },
      {
        label: '서식',
        submenu: [
          item('굵게', 'bold', state.format, 'CmdOrCtrl+B'),
          item('기울임', 'italic', state.format, 'CmdOrCtrl+I'),
          line,
          item('큰 제목', 'h1', state.format),
          item('작은 제목', 'h2', state.format),
          item('본문', 'body', state.format),
          item('인용', 'quote', state.format),
          line,
          item('장면 구분', 'scene', state.format),
          item('각주', 'note', state.format),
        ],
      },
      {
        label: '보기',
        submenu: [
          item('원고', 'write', state.project, 'CmdOrCtrl+1'),
          item('이어 보기', 'read', state.project, 'CmdOrCtrl+2'),
          item('카드', 'cards', state.project, 'CmdOrCtrl+3'),
          item('표', 'table', state.project, 'CmdOrCtrl+4'),
          line,
          item('나란히', 'side', state.project),
          item('집중 모드', 'focus', state.project, 'Shift+CmdOrCtrl+F'),
          item('교정', 'proof', state.project),
          line,
          { role: 'togglefullscreen', label: '전체 화면' },
          // 새로 고침은 저장 전인 글을 잃을 수 있어 설치한 앱에는 두지 않는다
          ...(app.isPackaged ? [] : [line, { role: 'toggleDevTools', label: '개발자 도구' } satisfies MenuItemConstructorOptions]),
        ],
      },
      { role: 'window', label: isMac ? '윈도우' : '창', submenu: [{ role: 'minimize', label: '최소화' }, ...(isMac ? [{ role: 'zoom', label: '확대/축소' } satisfies MenuItemConstructorOptions] : []), line, { role: 'close', label: '창 닫기' }] },
      {
        role: 'help',
        label: '도움말',
        submenu: [
          { label: '사용 설명서', click: () => void shell.openExternal(`${HOME}manual/`) },
          { label: '문제 알리기…', click: () => void shell.openExternal(SUPPORT) },
          { label: '오픈소스 라이선스', click: on.licenses },
          ...(isMac ? [] : [line, update, about]),
        ],
      },
    ]),
  );
}
