// 윈도우 설치 파일(nsis, x64·arm64) 만들기: Azure Artifact Signing으로 서명한다. 맥에서 돌린다.
//   npm run dist:win    → release/windows/InkBread-<버전>-windows-<arch>.exe, latest.yml(앱 업데이트용)
// 필요한 것: brew install jsign, 키체인의 doitlab-code-signing (scripts/win-sign.cjs)
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'release', 'windows');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const run = (bin, args) => execFileSync(bin, args, { cwd: root, stdio: 'inherit', env: { ...process.env, INKBREAD_WIN_SIGN: '1' } });

execFileSync('jsign', ['--version'], { stdio: 'ignore' }); // 오래 걸리는 빌드 전에 본다
rmSync(out, { recursive: true, force: true }); // 옛 버전 파일이 섞여 올라가지 않게
run('npm', ['run', 'build']);
run('npx', ['electron-builder', '--win', 'nsis', '--x64', '--arm64', '--publish', 'never', '-c.directories.output=release/windows']);

// 게시자와 타임스탬프를 본다. 인증서가 3일짜리라 타임스탬프가 없으면 며칠 뒤 서명이 무효가 된다
function checkSignature(file) {
  const sig = `${file}.sig`;
  rmSync(sig, { force: true });
  spawnSync('jsign', ['extract', '--format', 'DER', file], { stdio: 'ignore' });
  if (!existsSync(sig)) throw new Error(`서명이 없습니다: ${file}`);
  const certs = execFileSync('openssl', ['pkcs7', '-inform', 'DER', '-in', sig, '-print_certs', '-noout'], { encoding: 'utf8' });
  const asn = execFileSync('openssl', ['asn1parse', '-inform', 'DER', '-in', sig], { encoding: 'utf8', maxBuffer: 1 << 26 });
  rmSync(sig);
  if (!/subject=.*CN\s?=\s?Doitlab/.test(certs)) throw new Error(`게시자가 Doitlab이 아닙니다: ${file}`);
  if (!asn.includes('1.3.6.1.4.1.311.3.3.1')) throw new Error(`타임스탬프가 없습니다: ${file}`);
}

const yml = readFileSync(path.join(out, 'latest.yml'), 'utf8');
if (!yml.includes(`version: ${version}\n`)) throw new Error(`latest.yml이 ${version} 버전이 아닙니다`);
for (const [arch, dir] of [['x64', 'win-unpacked'], ['arm64', 'win-arm64-unpacked']]) {
  const name = `InkBread-${version}-windows-${arch}.exe`;
  const installer = path.join(out, name);
  checkSignature(installer);
  checkSignature(path.join(out, dir, 'InkBread.exe'));
  // 앱은 여기 적힌 게시자가 서명한 업데이트만 설치한다
  if (!/publisherName:\s*\n?\s*-?\s*Doitlab/.test(readFileSync(path.join(out, dir, 'resources', 'app-update.yml'), 'utf8'))) throw new Error(`${dir}: app-update.yml에 게시자가 없습니다`);
  if (!yml.includes(createHash('sha512').update(readFileSync(installer)).digest('base64'))) throw new Error(`${name}이 latest.yml과 다릅니다`);
  console.log(`✔ ${name}: 게시자 Doitlab, 타임스탬프, latest.yml`);
}
