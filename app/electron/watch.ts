// 앱 밖에서 프로젝트 파일이 바뀌는 것을 지켜본다 (다른 기기의 클라우드 동기화, 다른 편집기)
// 우리 저장도 파일 변경으로 잡히므로, 마지막으로 읽거나 쓴 내용과 실제로 다를 때만 알린다.
import { watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { changedOnDisk, DOCS_DIR, PROJECT_FILE, type Project } from '../core/project.js';
import type { ExternalChange } from './api.js';

const DOC_FILE = /^([a-z0-9]{12})\.md$/;

export function watchProject(project: Project, notify: (change: ExternalChange) => void): () => void {
  const timers = new Map<string, NodeJS.Timeout>();
  const watchers: FSWatcher[] = [];

  // 저장 직후 이벤트와 연속 이벤트를 한 번으로 모아서 본다
  const check = (key: string) => {
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(async () => {
        timers.delete(key);
        try {
          if (key !== PROJECT_FILE) {
            if (!Object.hasOwn(project.data.docs, key)) return;
            // 분량은 열어 본 적 없는 문서도, 바뀌었다 원래대로 돌아온 문서도 다시 세야 하므로 늘 알린다
            notify({ kind: 'doc-file', id: key });
            // 아직 열지 않은 문서는 화면에 없으니 충돌을 볼 필요가 없다 (열 때 새로 읽는다)
            if (!project.known.has(key)) return;
          }
          if (await changedOnDisk(project, key)) notify(key === PROJECT_FILE ? { kind: 'project' } : { kind: 'doc', id: key });
        } catch {
          // 지워졌거나 잠깐 못 읽음: 다음 이벤트에서 다시 본다
        }
      }, 400),
    );
  };

  let stopped = false;
  // 감시가 오류로 끊기면(폴더 이동·네트워크 드라이브 등) 5초 뒤 다시 건다
  const add = (dir: string, onName: (name: string | null) => void) => {
    if (stopped) return;
    try {
      const w = watch(dir, (_event, name) => onName(name ? name.toString() : null));
      w.once('error', () => {
        w.close();
        const i = watchers.indexOf(w);
        if (i >= 0) watchers.splice(i, 1);
        setTimeout(() => add(dir, onName), 5000);
      });
      watchers.push(w);
    } catch {
      // 감시를 못 걸어도 저장 직전 충돌 확인이 있으므로 원고는 안전하다. 폴더가 돌아오면 다시 걸게 계속 시도한다
      setTimeout(() => add(dir, onName), 5000);
    }
  };
  // 파일 이름 없이 오는 이벤트(일부 시스템)는 해당 범위를 모두 확인한다
  add(project.dir, (name) => (name === null || name === PROJECT_FILE) && check(PROJECT_FILE));
  add(path.join(project.dir, DOCS_DIR), (name) => {
    if (name === null) return Object.keys(project.data.docs).forEach(check);
    const m = DOC_FILE.exec(name);
    if (m) check(m[1]);
  });

  return () => {
    stopped = true;
    for (const w of watchers) w.close();
    for (const t of timers.values()) clearTimeout(t);
  };
}
