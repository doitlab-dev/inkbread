// 그루숲 web/src/main.tsx와 같은 방식으로 Astryx 테마를 씌운다
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import '@fontsource-variable/noto-sans-kr/index.css';
import '@fontsource-variable/noto-serif-kr/index.css';
import './theme.css';
import './style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import koKR from '@astryxdesign/core/locales/ko-KR.json';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import App from './App';

// 한글 글꼴은 여러 파일로 나뉘어 있어, 쓰는 중에 처음 나온 글자가 다른 글꼴로 깜빡이지 않게 미리 모두 읽는다.
// 목록이 드문 한자부터라 뒤집어서, 자주 쓰는 한글·영문을 먼저 읽는다
[...document.fonts].reverse().forEach((f) => void f.load().catch(() => {}));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
      <Theme theme={neutralTheme} mode="light">
        <App />
      </Theme>
    </InternationalizationProvider>
  </StrictMode>,
);
