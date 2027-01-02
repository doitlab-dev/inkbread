import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// file://로 열기 때문에 상대 경로로 빌드한다. 작은 글꼴 파일을 data:로 넣으면 CSP에 막히므로 모두 파일로 둔다
// pdfFonts.css는 PDF를 만들 때 메인 프로세스가 찾으므로 이름을 고정한다
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      input: ['index.html', 'src/pdfFonts.css'],
      output: { assetFileNames: (a) => (a.names.includes('pdfFonts.css') ? 'assets/pdfFonts.css' : 'assets/[name]-[hash][extname]') },
    },
  },
});
