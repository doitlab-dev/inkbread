// 맞춤법 사전(hunspell 한국어)은 읽는 데 0.5초쯤 걸리고 낱말이 많으면 오래 도므로, 저장을 맡은 메인을 멈추지 않게 따로 돈다
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parentPort } from 'node:worker_threads';
import { loadModule } from 'hunspell-asm';

export type SpellRequest = { id: number; kind: 'check'; words: string[] } | { id: number; kind: 'suggest'; word: string };

async function load() {
  const dir = path.dirname(fileURLToPath(import.meta.resolve('dictionary-ko')));
  const factory = await loadModule();
  const aff = factory.mountBuffer(await readFile(path.join(dir, 'index.aff')), 'ko.aff');
  const dic = factory.mountBuffer(await readFile(path.join(dir, 'index.dic')), 'ko.dic');
  return factory.create(aff, dic);
}

let spell: ReturnType<typeof load> | null = null;
parentPort!.on('message', async (r: SpellRequest) => {
  try {
    spell ??= load();
    const h = await spell.catch((e) => {
      spell = null; // 다음에 물으면 다시 연다
      throw e;
    });
    const value = r.kind === 'check' ? r.words.filter((w) => !h.spell(w)) : h.suggest(r.word).slice(0, 5);
    parentPort!.postMessage({ id: r.id, value });
  } catch (e) {
    parentPort!.postMessage({ id: r.id, error: e instanceof Error ? e.message : String(e) });
  }
});
