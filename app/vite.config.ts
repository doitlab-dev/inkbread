import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// file://로 열기 때문에 상대 경로로 빌드한다. 작은 글꼴 파일을 data:로 넣으면 CSP에 막히므로 모두 파일로 둔다
export default defineConfig({ base: './', plugins: [react()], build: { assetsInlineLimit: 0 } });
