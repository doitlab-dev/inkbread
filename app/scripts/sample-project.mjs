// 홈페이지·사용 설명서 캡처에 쓰는 예시 프로젝트 「새벽 빵집」. 이 저장소에서 지어낸 글이다.
import { addWritten, setBook, setNamedList, setProjectTarget, setProofing, setSessionTarget, toggleBookmark, updateDocMeta } from '../build/core/binder.js';
import { createDoc, createProject, idle, writeDoc } from '../build/core/project.js';
import { flushWrites } from '../build/core/atomicWrite.js';

/** root 폴더 안에 만들고 프로젝트 폴더의 경로를 돌려준다 */
export async function makeSample(root) {
  const p = await createProject(root, '새벽 빵집', 'blank');
  const first = p.data.binder.body[0].id;
  await setNamedList(p, 'labels', [
    { id: 'yunjae', name: '윤재 시점', color: '#3f6f86' },
    { id: 'haesu', name: '해수 시점', color: '#b4533c' },
  ]);
  const labels = ['yunjae', 'haesu'];
  const [draft, revising, done] = p.data.statuses.map((s) => s.id);
  const add = async (title, where, { kind = 'text', text = '', ...meta } = {}) => {
    const id = await createDoc(p, title, kind, where);
    if (text) await writeDoc(p, id, text);
    if (Object.keys(meta).length) await updateDocMeta(p, id, meta);
    return id;
  };

  const opening = `새벽 네 시, 골목에서 불이 켜진 곳은 빵집 하나였다.

윤재는 가방끈을 고쳐 메고 유리문 앞에 섰다. 안에서는 반죽을 치대는 소리가 났다. 탁, 탁, 하고 느리게. 사람의 심장보다 조금 느린 박자였다.

“아직 안 열었어요.”

주인은 고개도 들지 않고 말했다. 그러고는 잠시 뒤에 덧붙였다.

“근데 추우면 들어와 있어요. 거기 의자.”

의자 위에는 신문지로 싼 꾸러미가 하나 놓여 있었다. 윤재는 그것을 무릎에 올리고 앉았다. 신문지 틈으로 잉크 냄새가 났다. 빵 냄새보다 먼저.

---

꾸러미 속에는 원고지가 있었다. 첫 장의 첫 줄은 이렇게 시작했다.

*이 글을 찾은 사람에게. 빵이 식기 전에 읽어 주세요.*

윤재는 고개를 들었다. 주인은 여전히 등을 보인 채 반죽을 나누고 있었다. 묻고 싶은 말이 많았지만, 오븐이 먼저 울렸다.`;

  const part1 = await add('1부 겨울', { section: 'body' }, { kind: 'folder' });
  const ch1 = await add('1장 불 켜진 골목', { parentId: part1 }, { text: opening, synopsis: '새벽 골목에서 윤재가 빵집에 들어간다. 의자 위의 원고 꾸러미를 발견한다.', status: done, label: labels[0], notes: '첫 줄의 편지는 9장에서 다시 나온다.', keywords: ['원고', '새벽'], target: { value: 30, unit: 'pages' } });
  await add('2장 신문지에 싼 원고', { parentId: part1 }, { text: opening.slice(0, 260), synopsis: '원고의 앞 열 장을 읽는다. 글씨가 누군가를 닮았다.', status: revising, label: labels[0] });
  await add('3장 주인의 이름', { parentId: part1 }, { text: opening.slice(0, 180), synopsis: '주인 해수는 원고를 모른다고 말한다. 거짓말이 서툴다.', status: revising, label: labels[1] });
  await add('4장 반죽이 쉬는 동안', { parentId: part1 }, { synopsis: '반죽을 기다리는 사십 분. 해수가 처음으로 언니 이야기를 꺼낸다.', status: draft, label: labels[1] });
  await add('5장 눈 오는 배달', { parentId: part1 }, { synopsis: '폭설로 골목이 끊긴다. 둘이 걸어서 빵을 나른다.', status: draft });
  await add('6장 빠진 열한 번째 장', { parentId: part1 }, { synopsis: '원고에서 한 장이 없다는 걸 알아차린다.', status: draft });
  const part2 = await add('2부 봄', { section: 'body' }, { kind: 'folder' });
  for (const t of ['7장 문을 닫는 날', '8장 이스트', '9장 다시 첫 줄']) await add(t, { parentId: part2 });
  const people = await add('인물', { section: 'research' }, { kind: 'folder' });
  const haesu = await add('해수', { parentId: people }, {
    text: `## 해수, 마흔한 살

빵집 주인. 말수가 적고, 미안하면 말 대신 빵을 내놓는다.

**버릇** 거짓말을 할 때 앞치마에 손을 닦는다.

**숨기는 것** 원고를 쓴 사람이 언니라는 것. 열한 번째 장을 자기가 빼 두었다는 것.

**말투** 문장을 끝맺지 않는다. “그건 뭐, 그냥.”`,
  });
  await add('윤재', { parentId: people });
  await add('골목과 빵집', { section: 'research' });
  await setProofing(p, { words: ['윤재', '해수'] });
  await setBook(p, { author: '이은결' });
  await setProjectTarget(p, { value: 800, unit: 'pages' });
  await setSessionTarget(p, 2000);
  const today = new Date();
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const wrote = [820, 0, 1440, 2010, 1760, 0, 640, 2230, 1980, 1120, 0, 2400, 1870, 1310];
  await addWritten(p, Object.fromEntries(wrote.map((n, i) => [key(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13 + i)), n]).filter(([, n]) => n)));
  await toggleBookmark(p, haesu);
  await updateDocMeta(p, first, { title: '여는 글' });
  await idle(p);
  await flushWrites();
  return p.dir;
}
