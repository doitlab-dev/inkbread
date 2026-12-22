// 앱에 들어가는 외부 라이브러리·글꼴·사전의 라이선스를 한 파일로 모은다 (메뉴 '오픈소스 라이선스')
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const seen = new Set();
const out = ['InkBread에 들어 있는 외부 소프트웨어와 라이선스', ''];
const missing = [];
const add = (dir) => {
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const id = `${pkg.name} ${pkg.version}`;
  if (seen.has(id)) return;
  seen.add(id);
  const license = typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? '');
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.html$/i.test(f));
  if (!files.length) missing.push(`${id} (${license || '표시 없음'})`);
  out.push('='.repeat(72), `${id} — ${license}`, pkg.homepage ?? '', '', ...files.map((f) => readFileSync(path.join(dir, f), 'utf8').trim()), '');
};
for (const [where, info] of Object.entries(lock.packages)) if (where && !info.dev && existsSync(path.join(root, where))) add(path.join(root, where));
add(path.join(root, 'node_modules', 'electron')); // Chromium 고지는 electron-builder가 앱에 따로 넣는다 (LICENSES.chromium.html)
mkdirSync(path.join(root, 'build'), { recursive: true });
writeFileSync(path.join(root, 'build', 'licenses.txt'), out.join('\n'));
if (process.argv.includes('--list')) console.log(`${seen.size}개\n라이선스 글이 없는 것:\n${missing.join('\n')}`);
