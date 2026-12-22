// 맥 배포 파일 만들기: Developer ID로 서명하고 Apple 공증을 받는다 (앱과 dmg 모두).
//   npm run dist:mac            → release/mac/  (시험용은 npm run dist:mac:unsigned)
// 필요한 것: 키체인의 "Developer ID Application" 인증서, 공증용 키체인 프로필.
// 프로필은 두잇랩 앱이 같이 쓰는 grusoop-notary가 기본이고 APPLE_KEYCHAIN_PROFILE로 바꾼다.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = (process.env.APPLE_KEYCHAIN_PROFILE ??= 'grusoop-notary');
const run = (bin, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd: root, stdio: 'inherit' });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${bin} ${args[0]} 실패 (${code})`))));
  });

// 오래 걸리는 빌드 전에 준비물부터 본다
const identity = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' }).match(/"(Developer ID Application: [^"]+)"/)?.[1];
if (!identity) throw new Error('키체인에 "Developer ID Application" 인증서가 없습니다');
execFileSync('xcrun', ['notarytool', 'history', '--keychain-profile', profile]);

rmSync(path.join(root, 'release', 'mac'), { recursive: true, force: true }); // 옛 버전 파일이 섞여 올라가지 않게
await run('npm', ['run', 'build']);
await run('npx', ['electron-builder', '--mac', '--arm64', '--x64', '--publish', 'never', '-c.directories.output=release/mac']);

// electron-builder는 안의 앱만 서명·공증한다. 내려받는 dmg도 서명하고 공증 표시를 붙인다
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
await Promise.all(
  ['arm64', 'x64'].map(async (arch) => {
    const dmg = `release/mac/InkBread-${version}-mac-${arch}.dmg`;
    await run('codesign', ['--force', '--timestamp', '--sign', identity, dmg]);
    await run('xcrun', ['notarytool', 'submit', dmg, '--keychain-profile', profile, '--wait']);
    await run('xcrun', ['stapler', 'staple', dmg]);
    await run('spctl', ['-a', '-vv', '-t', 'open', '--context', 'context:primary-signature', dmg]);
  }),
);
