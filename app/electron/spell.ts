// 맞춤법 작업자에게 묻고 답을 받는다. 처음 물을 때 띄운다
import { Worker } from 'node:worker_threads';
import type { SpellRequest } from './spellWorker.js';

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, { resolve(v: string[]): void; reject(e: Error): void }>();

function start(): Worker {
  const w = new Worker(new URL('./spellWorker.js', import.meta.url));
  w.unref(); // 앱이 끝나는 것을 붙잡지 않게
  w.on('message', ({ id, value, error }: { id: number; value?: string[]; error?: string }) => {
    const p = waiting.get(id);
    waiting.delete(id);
    if (value) p?.resolve(value);
    else p?.reject(new Error(`맞춤법 사전을 쓰지 못했습니다: ${error}`));
  });
  // 작업자가 죽으면 기다리던 요청을 실패로 돌리고 다음에 새로 띄운다
  const died = (e?: unknown) => {
    if (worker !== w) return; // 이미 새 작업자로 바뀌었다
    worker = null;
    for (const p of waiting.values()) p.reject(new Error(`맞춤법 검사가 멈췄습니다${e instanceof Error ? `: ${e.message}` : ''}`));
    waiting.clear();
  };
  w.on('error', died);
  w.on('exit', () => died());
  return w;
}

type Ask<T> = T extends unknown ? Omit<T, 'id'> : never;
function ask(r: Ask<SpellRequest>): Promise<string[]> {
  worker ??= start();
  const id = ++last;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage({ ...r, id });
  });
}

/** 사전에 없는 낱말만 돌려준다 */
export const misspelled = (words: string[]) => (words.length ? ask({ kind: 'check', words }) : Promise.resolve([]));
export const suggestions = (word: string) => ask({ kind: 'suggest', word });
