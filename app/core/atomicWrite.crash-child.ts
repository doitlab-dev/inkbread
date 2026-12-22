// atomicWrite 강제 종료 테스트용: 받은 파일을 'B'로 계속 덮어쓴다. 부모가 아무 때나 죽인다.
import { atomicWrite } from './atomicWrite.js';

const [file, size] = process.argv.slice(2);
const data = 'B'.repeat(Number(size));
process.stdout.write('start\n');
for (;;) await atomicWrite(file, data);
