import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docToMarkdown, markdownToDoc, markdownToJson } from './markdown.js';
import { editorSchema } from './editorSchema.js';

type J = Record<string, unknown>;
const text = (t: string, marks?: string[]): J => (marks ? { type: 'text', text: t, marks: marks.map((m) => ({ type: m })) } : { type: 'text', text: t });
const p = (...content: J[]): J => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const h = (level: number, ...content: J[]): J => ({ type: 'heading', attrs: { level }, content });
const hr: J = { type: 'horizontalRule' };
const br: J = { type: 'hardBreak' };
const doc = (...content: J[]) => editorSchema.nodeFromJSON({ type: 'doc', content });

function roundTrip(d: ReturnType<typeof doc>) {
  const md = docToMarkdown(d);
  const back = markdownToDoc(md);
  assert.deepEqual(back.toJSON(), d.toJSON(), `마크다운:\n${md}`);
  return md;
}

test('기본 서식: 제목·굵게·기울임·장면 구분·줄바꿈', () => {
  const md = roundTrip(
    doc(
      h(1, text('1장 잉크 냄새')),
      p(text('그날 아침 '), text('빵집', ['bold']), text(' 앞을 지나던 '), text('그는', ['italic']), text('.')),
      hr,
      h(2, text('굵은', ['bold']), text(' 제목')),
      p(text('첫 줄'), br, text('둘째 줄')),
      p(text('굵고 기울임', ['bold', 'italic'])),
    ),
  );
  assert.match(md, /^# 1장 잉크 냄새\n/);
  assert.match(md, /\n\* \* \*\n/);
});

test('받침·겹받침·자모·이모지·한자 그대로', () => {
  roundTrip(doc(p(text('닭이 앉았다가 읽었습니다. 값을 없앴다. ㅋㅋ ㅏㅣ 漢字 😀 …'))));
});

test('빈 문단(띄운 줄)이 사라지지 않는다', () => {
  roundTrip(doc(p(text('위')), p(), p(), p(text('아래'))));
  roundTrip(doc(p(), p(text('맨 앞이 빈 줄'))));
  roundTrip(doc(p(text('맨 뒤가 빈 줄')), p()));
});

test('빈 문서는 빈 파일, 빈 파일은 빈 문서', () => {
  assert.equal(docToMarkdown(doc(p())), '');
  assert.deepEqual(markdownToDoc('').toJSON(), doc(p()).toJSON());
});

test('마크다운 기호처럼 보이는 글자도 글자 그대로', () => {
  const tricky = [
    '# 제목 아님',
    '## 이것도',
    '1. 목록 아님',
    '- 목록 아님',
    '+ 이것도',
    '* 별표로 시작',
    '> 인용 아님',
    '```코드 아님```',
    '`백틱`',
    '*별* _밑줄_ **두별** __두밑줄__',
    '[링크](http://example.com) ![그림](a.png)',
    '<b>태그</b> &amp; &lt; & < >',
    '역슬래시 \\ 와 \\* 별',
    '---',
    '***',
    '===',
    '| 표 | 아님 |',
    '1) 괄호 목록',
    '2026. 12. 19.',
    '"따옴표"와 ‘작은따옴표’ — 줄표 … 말줄임',
  ];
  for (const t of tricky) roundTrip(doc(p(text(t))));
});

test('문단 앞뒤 공백·탭·연속 공백', () => {
  for (const t of ['  앞에 공백 둘', '뒤에 공백 둘  ', '\t탭으로 시작', '가운데   연속   공백', '    네 칸 들여쓰기', ' ', '&#32; 엔티티처럼 보이는 글자', '&nbsp;']) roundTrip(doc(p(text(t))));
  roundTrip(doc(p(text('줄 끝 공백  '), br, text('  다음 줄 앞 공백'))));
  roundTrip(doc(p(text(' 앞', ['bold']), text('가운데'), text('뒤 ', ['italic']))));
});

test('굵은 글자 끝 공백은 서식 밖으로 나가도 글자는 그대로', () => {
  const back = markdownToDoc(docToMarkdown(doc(p(text('굵은 ', ['bold']), text('글')))));
  assert.equal(back.textContent, '굵은 글');
});

test('윈도우 줄바꿈(CRLF)·BOM 파일도 읽는다', () => {
  assert.deepEqual(markdownToDoc('\uFEFF# 제목\r\n\r\n본문\r\n').toJSON(), doc(h(1, text('제목')), p(text('본문'))).toJSON());
});

test('앱 밖에서 쓴 목록·코드·HTML·제목 3단계는 오류 없이 글자로 읽는다', () => {
  const external = '### 셋째 제목\n\n- 하나\n- 둘\n\n```\ncode\n```\n\n<div>html</div>\n\n1. 번호\n';
  const json = markdownToJson(external) as { content: J[] };
  assert.equal((json.content[0] as { attrs: { level: number } }).attrs.level, 2);
  assert.ok(JSON.stringify(json).includes('하나'));
  assert.ok(JSON.stringify(json).includes('html'));
});

test('인용문: 여러 문단·줄바꿈·빈 문단·서식·잇따른 인용문이 그대로 돌아온다', () => {
  const quote = (...content: J[]): J => ({ type: 'blockquote', content });
  assert.equal(roundTrip(doc(p(text('앞')), quote(p(text('하나')), p(text('둘', ['bold']))), p(text('뒤')))), '앞\n\n> 하나\n>\n> **둘**\n\n뒤\n');
  roundTrip(doc(quote(p(text('가'), br, text('나')), p(), p(text('다'), br))));
  roundTrip(doc(quote(p(text('가'))), quote(p(text('나')))));
  roundTrip(doc(quote(p())));
  roundTrip(doc(quote(h(1, text('제목'), br, text('둘째')), { type: 'horizontalRule' }, quote(p(text('겹인용'))), p(text(' 앞 공백')))));
  roundTrip(doc(p(text('> 글자로 쓴 부등호')), p(text('가'), br, text('> 나')))); // 인용문이 되지 않는다
  roundTrip(doc(quote(p(text('> 가'), br, text('> 나')))));
  assert.equal(markdownToDoc('>\n').firstChild!.childCount, 1);
  assert.equal(markdownToDoc('> 가\n나\n').textContent.length > 0, true);
});

test('긴 문서(10만 자) 변환 시간', () => {
  const para = '그날 아침 빵집 앞을 지나던 그는 잉크 냄새가 밴 손끝으로 문고리를 잡았다. '.repeat(4);
  const d = doc(...Array.from({ length: 280 }, (_, i) => p(text(`${i + 1}. ${para}`))));
  const t = performance.now();
  roundTrip(d);
  const ms = performance.now() - t;
  console.log(`  10만 자 저장+읽기: ${ms.toFixed(0)}ms`);
  assert.ok(ms < 1000);
});

test('한국어 문장부호 + 굵게·기울임 뒤 조사: 공백이 끼어들지 않는다', () => {
  const md = roundTrip(doc(p(text('"안녕!"', ['bold']), text('이라고 했다'))));
  assert.equal(md, '**"안녕!"**&#51060;라고 했다\n'); // 다른 마크다운 앱에서도 같은 글자로 읽힌다
  roundTrip(doc(p(text('그는'), text('(정말)', ['bold']), text('을 몰랐다'))));
  roundTrip(doc(p(text('『빵』', ['italic']), text('이 좋다'))));
  roundTrip(doc(p(text('😀', ['bold']), text('이'))));
  roundTrip(doc(p(text('가'), text('나', ['bold']), text('다', ['bold', 'italic']), text('라', ['bold']), text('마'))));
  roundTrip(doc(p(text('a', ['italic']), text('b', ['bold']))));
  roundTrip(doc(p(text('가', ['bold']), br, text('나', ['bold']))));
});

test('문단 끝 줄바꿈·줄바꿈만 있는 문단·제목 안 줄바꿈', () => {
  roundTrip(doc(p(text('첫 문장'), br)));
  roundTrip(doc(p(text('첫 문장'), br, br)));
  roundTrip(doc(p(br)));
  roundTrip(doc(h(1, text('제목'), br, text('둘째'))));
});

test('줄바꿈 뒤·문단 처음의 제목·구분선 기호, 제목 끝 #', () => {
  roundTrip(doc(p(text('가'), br, text('# 나'))));
  roundTrip(doc(p(text('가'), br, text('* * *'))));
  roundTrip(doc(p(text('---'))));
  roundTrip(doc(h(2, text('끝 #'))));
  roundTrip(doc(h(2, text('C#'))));
});

test('NBSP 한 글자 문단·내부 표시용 글자(U+E000~)·전각 공백', () => {
  roundTrip(doc(p(text(' ')), p(), p(text('나'))));
  roundTrip(doc(p(text('가\uE000나\uE001다\uE00F라\uE01F'))));
  roundTrip(doc(p(text('　들여쓰기'))));
});

test('번호처럼 시작하는 문단·탭, 첫 글자 U+FEFF, 긴 공백', () => {
  roundTrip(doc(p(text('1.\t첫 장'))));
  roundTrip(doc(p(text('2) 둘째'))));
  roundTrip(doc(p(text('\uFEFF첫 글자가 BOM'))));
  roundTrip(doc(p(text('+ > = ~ ` | 기호로 시작'))));
  const t0 = performance.now();
  roundTrip(doc(p(text('가' + ' '.repeat(20000) + '나'), br, text(' '.repeat(20000)))));
  assert.ok(performance.now() - t0 < 2000, `긴 공백 ${performance.now() - t0}ms`);
});

test('굵게와 기울임이 엇갈려 겹쳐도 그대로', () => {
  roundTrip(doc(p(text('가', ['bold']), text('나', ['bold', 'italic']), text('다', ['italic']))));
  roundTrip(doc(p(text('가', ['italic']), text('나', ['bold', 'italic']), text('다', ['bold']))));
  roundTrip(doc(p(text('"가"', ['bold']), text('나', ['bold', 'italic']), text('(다)', ['italic']), text('라'))));
});

const A = 'aaaaaaaaaaaa';
const B = 'bbbbbbbbbbbb';
const linked = (t: string, id: string, ...marks: string[]): J => ({ type: 'text', text: t, marks: [{ type: 'docLink', attrs: { id } }, ...marks.map((m) => ({ type: m }))] });

test('문서 링크: 저장 형식과 되읽기, 굵게·기울임과 겹쳐도 그대로', () => {
  assert.equal(roundTrip(doc(p(text('그날 '), linked('지우', A), text('는 웃었다.')))), `그날 [지우](doc:${A})는 웃었다.\n`);
  roundTrip(doc(h(1, linked('지우', A), text('의 하루')), p(linked('가', A), linked('나', B), text('다'))));
  roundTrip(doc(p(text('"안녕!"', ['bold']), linked('"지우"', A, 'bold'), text('라고', ['bold']), text('했다'))));
  roundTrip(doc(p(linked('[지우] (가)', A), text('](doc:cccccccccccc)'))));
  roundTrip(doc(p(linked('가', A), br, linked('나', A))));
  roundTrip(doc(p(linked('"안녕!"', A, 'italic'), linked('이라고', A, 'bold', 'italic'))));
});

test('손으로 쓴 링크 모양과 다른 링크 문법은 글자 그대로', () => {
  roundTrip(doc(p(text(`[지우](doc:${A})`))));
  for (const s of ['[a](http://b.c)', '[a](doc:short)', `![a](doc:${A.slice(1)})`, `[a](doc:${A}`]) assert.equal(markdownToDoc(s).textContent, s);
});

test('문서 링크와 서식을 마구 섞어도 글자·서식을 잃지 않는다', () => {
  // 늘 같은 순서로 뽑는 난수 (실패하면 다시 볼 수 있게)
  let seed = 7;
  const rnd = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
  const chars = ['가', '나', '"', '.', ' ', '[', ']', '(', ')', '*', '\\', '&', '!', '…'];
  // 줄 가운데 서식 끝 공백은 원래 서식 밖으로 나갈 수 있으므로 글자와 링크만 본다
  const shape = (d: ReturnType<typeof doc>) => {
    const out: string[] = [];
    d.descendants((n) => void (n.isText && [...n.text!].forEach((c) => out.push(`${c}${n.marks.filter((m) => m.type.name === 'docLink' || c !== ' ').map((m) => m.type.name + (m.attrs.id ?? '')).join()}`))));
    return out;
  };
  for (let i = 0; i < 4000; i++) {
    const runs = Array.from({ length: 1 + rnd(5) }, () => {
      const t = Array.from({ length: 1 + rnd(3) }, () => chars[rnd(chars.length)]).join('');
      const marks = [...(rnd(3) === 0 ? ['bold'] : []), ...(rnd(3) === 0 ? ['italic'] : [])];
      return rnd(2) ? linked(t, rnd(2) ? A : B, ...marks) : text(t, marks);
    });
    const d = doc(p(...runs));
    const md = docToMarkdown(d);
    assert.deepEqual(shape(markdownToDoc(md)), shape(d), `${i}: ${md}\n${JSON.stringify(runs)}`);
  }
});

test('깊게 겹친 인용문도 글을 잃지 않는다', () => {
  let d: J = p(text('바닥'));
  for (let i = 0; i < 40; i++) d = { type: 'blockquote', content: [d] };
  roundTrip(doc(d));
});

const note = (t: string, ref = '', pages = ''): J => ({ type: 'note', attrs: { text: t, ref, pages } });

test('각주·인용: 저장 형식과 되읽기', () => {
  assert.equal(roundTrip(doc(p(text('말했다'), note('각주 글'), text('.')))), '말했다^[각주 글].\n');
  assert.equal(roundTrip(doc(p(text('말했다'), note('', A, '23-25'), text('.')))), `말했다[@${A}, 23-25].\n`);
  assert.equal(roundTrip(doc(p(text('말했다'), note('참조', A, '3'), text('.')))), `말했다^[[@${A}, 3] 참조].\n`);
  roundTrip(doc(p(note(''))));
  roundTrip(doc(h(1, text('제목'), note('제목 각주')), p(note('맨 앞'), text('# 글'), br, note('줄 앞'), text(' 뒤'))));
  roundTrip(doc(p(text('굵게', ['bold']), note('*별* _밑줄_ [대괄호] \\ & &amp; &#10; ^[x] `코드` <b>'), text('이어서', ['bold']))));
  roundTrip(doc(p(note('첫 줄\n둘째 줄\t탭 \ue001 '), text('가'))));
  roundTrip(doc({ type: 'blockquote', content: [p(text('인용'), note('안'))] }));
});

test('[리뷰] 형식 4까지의 원고: ^ 뒤 문서 링크는 링크로, 각주 뒤에 친 (doc:…)는 글자로', () => {
  assert.deepEqual(markdownToDoc(`2^[링크](doc:${A})다\n`).toJSON(), doc(p(text('2^'), linked('링크', A), text('다'))).toJSON());
  assert.deepEqual(markdownToDoc(`^\\[글\\] \\[@${A}\\]\n`).textContent, `^[글] [@${A}]`);
  roundTrip(doc(p(note('각주'), text(`(doc:${A})`), note('', A), text(`(doc:${A})`))));
  roundTrip(doc(p(linked(`@${A}`, B))));
  // 다른 곳에서 붙여 넣은 이상한 출처 ID는 저장할 때 뺀다
  assert.equal(docToMarkdown(doc(p(text('가'), note('글', 'x] y')))), '가^[글]\n');
});

test('각주처럼 보이게 손으로 친 글자는 글자 그대로', () => {
  for (const s of ['^[글]', `[@${A}]`, `^[[@${A}, 3] 글]`, '^', '2^10', '^^[[]]']) roundTrip(doc(p(text(s))));
  roundTrip(doc(p(text('^'), linked('링크', A), text('^'), note('', A), text('^'), note('글'))));
  for (const s of ['^[닫지 않음', '[@short]', '^[대괄호 [안]']) assert.equal(markdownToDoc(s).textContent, s);
});

test('각주·링크·서식을 마구 섞어도 잃지 않고, 닫히지 않은 긴 각주에서 느려지지 않는다', () => {
  let seed = 11;
  const rnd = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
  const chars = ['가', '^', '[', ']', '@', '(', '*', '\\', '&', '"', '.', ' ', '#', '1'];
  const word = (n: number) => Array.from({ length: n }, () => chars[rnd(chars.length)]).join('');
  const shape = (d: ReturnType<typeof doc>) => {
    const out: string[] = [];
    d.descendants((n) => void (n.isText ? [...n.text!].forEach((c) => out.push(`${c}${n.marks.filter((m) => m.type.name === 'docLink' || c !== ' ').map((m) => m.type.name + (m.attrs.id ?? '')).join()}`)) : n.isInline && out.push(JSON.stringify(n.attrs))));
    return out;
  };
  for (let i = 0; i < 4000; i++) {
    const runs = Array.from({ length: 1 + rnd(6) }, () => {
      const k = rnd(5);
      if (k === 0) return note(word(1 + rnd(4)), rnd(2) ? A : '', '');
      if (k === 1) return note('', B, word(rnd(3)));
      const marks = [...(rnd(3) === 0 ? ['bold'] : []), ...(rnd(3) === 0 ? ['italic'] : [])];
      return k === 2 ? linked(word(1 + rnd(2)), A, ...marks) : text(word(1 + rnd(3)), marks);
    });
    const d = doc(p(...runs));
    const md = docToMarkdown(d);
    assert.deepEqual(shape(markdownToDoc(md)), shape(d), `${i}: ${md}\n${JSON.stringify(runs)}`);
  }
  const t = performance.now();
  markdownToDoc('^[' + '&#1;&\\['.repeat(3000));
  markdownToDoc('^['.repeat(3000));
  assert.ok(performance.now() - t < 1000, `${performance.now() - t}ms`);
});
