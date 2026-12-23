// 앱 업데이트: latest-mac.yml(윈도우는 latest.yml)로 새 버전을 확인하고, 사용자가 누르면 받아서 다시 시작한다.
// 켜자마자 한 번, 그 뒤로 4시간마다 확인한다. 앱은 확인을 기다리지 않는다.
// INKBREAD_UPDATE_URL: 시험할 때 업데이트를 받을 다른 주소 (개발 중 실행에서도 켜진다)
import { app, autoUpdater as squirrel, dialog, type BrowserWindow } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateState } from './api.js';

const isMac = process.platform === 'darwin';
const CHECK_EVERY_MS = 4 * 60 * 60_000;

/** shutdown: 남은 글을 저장하고 닫을 준비를 한다. 사용자가 돌아가기를 고르면 false */
export function setupUpdater({ getWindow, shutdown }: { getWindow(): BrowserWindow | null; shutdown(): Promise<boolean> }) {
  const testUrl = process.env.INKBREAD_UPDATE_URL;
  const enabled = (isMac || process.platform === 'win32') && (app.isPackaged || !!testUrl);
  let state: UpdateState = { phase: 'none', current: app.getVersion(), version: null, percent: 0, error: null };
  const set = (patch: Partial<UpdateState>) => {
    state = { ...state, ...patch };
    getWindow()?.webContents.send('event:update', state);
  };
  // 꺼져 있을 때는 autoUpdater를 건드리지 않는다 (꺼내기만 해도 만들어진다)
  const updater = enabled ? electronUpdater.autoUpdater : null;

  if (updater) {
    if (testUrl) {
      updater.forceDevUpdateConfig = !app.isPackaged;
      updater.setFeedURL({ provider: 'generic', url: testUrl });
    }
    updater.logger = null;
    updater.autoDownload = false;
    // 받아 두고 다시 시작하지 않은 채 끄면, 끌 때 설치된다
    updater.autoInstallOnAppQuit = true;
    updater.on('update-available', (info) => !isBusy() && set({ phase: 'available', version: info.version, error: null }));
    updater.on('update-not-available', () => !isBusy() && set({ phase: 'none', version: null, percent: 0, error: null }));
    updater.on('download-progress', (p) => state.phase === 'downloading' && set({ percent: Math.round(p.percent) }));
    // 저절로 확인하다 난 오류(인터넷 끊김 등)는 알리지 않는다
    updater.on('error', (err) => state.phase === 'downloading' && set({ phase: 'error', error: errorText(err) }));
    const ready = () => set({ phase: 'ready', percent: 100 });
    // 맥에서는 electron-updater의 update-downloaded가 서명을 확인하기 전에 온다. 맥이 확인하고 풀어 둔 뒤에야 다시 시작할 수 있다
    if (isMac) squirrel.on('update-downloaded', ready);
    else updater.on('update-downloaded', ready); // 윈도우는 게시자를 확인한 뒤에 온다
  }

  const isBusy = () => state.phase === 'downloading' || state.phase === 'ready';
  const check = async () => {
    if (updater && !isBusy()) await updater.checkForUpdates();
  };
  const download = async () => {
    if (!updater || !state.version || isBusy()) return;
    set({ phase: 'downloading', percent: 0, error: null });
    await updater.downloadUpdate().catch((err) => set({ phase: 'error', error: errorText(err) }));
  };
  let installing = false;
  const install = async () => {
    if (!updater || state.phase !== 'ready' || installing || !(await shutdown())) return;
    installing = true;
    // 여기부터는 글을 다 저장했고 화면은 막혀 있다. 설치가 안 되면 그대로 멈춰 있지 않게 앱을 다시 켠다
    const restart = () => {
      app.relaunch();
      app.exit(0);
    };
    if (isMac) squirrel.once('error', restart);
    else updater.once('error', restart);
    setTimeout(restart, 20_000);
    try {
      updater.quitAndInstall();
    } catch {
      restart();
    }
  };

  const ask = async (message: string, detail = '', yes?: string): Promise<boolean> => {
    const options = { message, detail, buttons: yes ? [yes, '나중에'] : ['확인'], defaultId: 0, cancelId: yes ? 1 : 0 };
    const win = getWindow();
    const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    return !!yes && response === 0;
  };
  /** 메뉴의 '업데이트 확인': 결과를 꼭 알려 준다 */
  const checkManually = async () => {
    if (!updater) return void (await ask('이 앱에서는 업데이트를 확인하지 않습니다', '홈페이지에서 받아 설치한 앱에서만 확인합니다.'));
    try {
      await check();
    } catch (err) {
      return void (await ask('업데이트를 확인하지 못했습니다', errorText(err)));
    }
    if (state.phase === 'ready') {
      if (await ask(`InkBread ${state.version}을 설치할 준비가 됐습니다`, '쓰던 글을 저장하고 다시 시작합니다.', '다시 시작')) await install();
    } else if (state.phase === 'downloading') await ask(`InkBread ${state.version}을 받고 있습니다`, `${state.percent}%`);
    else if (state.phase === 'none') await ask('최신 버전입니다', `InkBread ${state.current}`);
    else if (await ask(`새 버전 ${state.version}이 있습니다`, `지금 버전은 ${state.current}입니다. 받는 동안에도 계속 쓸 수 있습니다.`, '업데이트')) await download();
  };

  const start = () => {
    if (!updater) return;
    const quietly = () => void check().catch(() => {});
    quietly();
    setInterval(quietly, CHECK_EVERY_MS);
  };
  return { state: () => state, start, download, install, checkManually };
}

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|net::ERR/i.test(msg)) return '인터넷에 연결되지 않았거나 다운로드 서버가 답하지 않습니다.';
  if (/signature/i.test(msg)) return '받은 파일의 서명을 확인하지 못했습니다. 홈페이지에서 새 버전을 받아 설치하세요.';
  return msg.split('\n')[0].slice(0, 200);
}
