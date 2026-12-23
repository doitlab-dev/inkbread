# InkBread

긴 글을 쓰고 책으로 묶는 글쓰기 앱입니다. 장편 원고를 장면으로 나눠 쓰고, 카드로 펼쳐 순서를 잡고, 워드·한글·PDF·전자책으로 내보냅니다. 원고는 내 컴퓨터에만 저장됩니다.

- **내려받기와 소개:** https://doitlab.dev/products/inkbread/
- **사용 설명서:** https://doitlab.dev/products/inkbread/manual/
- **지원:** macOS 13 이상 (Apple 칩 · Intel), Windows 10 · 11 (x64 · ARM)

설치 파일은 홈페이지에서만 배포합니다. 이 저장소에는 배포한 버전의 소스가 올라옵니다.

## 주요 기능

- 바인더, 이어 보기, 시놉시스 카드, 표, 나란히 보기, 집중 모드
- 원고지 매수와 글자 수, 하루 목표, 작성 기록, 웹소설 비축분
- 스냅샷과 수정 표시, 자동 저장과 자동 백업
- 맞춤법·표기 통일·문장부호·반복 표현 검사, 소리 내어 읽기
- 각주와 참고문헌(한국 각주식 · APA · 시카고), Zotero·RIS 가져오기
- 쓰던 워드(DOCX)·한글(HWP · HWPX) 원고를 제목마다 나눠 가져오기
- DOCX · HWPX · PDF · EPUB 내보내기, 연재처용 복사
- 장편 소설, 웹소설, 대본, 논문 등 템플릿 10종

원고는 프로젝트 폴더 안에 마크다운 파일과 `project.json`으로 저장됩니다.

## 직접 빌드하기

Node.js 22 이상이 필요합니다. 앱 만들기(`dist:mac:unsigned`)는 macOS에서만 됩니다.

```sh
cd app
npm install
npm start          # 개발용 실행
npm test           # 단위 테스트
npm run e2e        # 실제 앱을 띄우는 종단 테스트
npm run dist:mac:unsigned   # 서명 없는 앱 만들기
```

Electron, TypeScript, React, TipTap으로 만들었습니다. 저장·변환·내보내기는 `app/core`, 메인 프로세스는 `app/electron`, 화면은 `app/src`에 있습니다.

## 문의

버그와 제안은 이 저장소의 Issues나 swahn@doitlab.dev로 보내 주세요. 원고 내용은 올리지 마세요.

## 라이선스

[MIT](LICENSE). 함께 들어가는 외부 라이브러리·글꼴·맞춤법 사전은 각자의 라이선스를 따릅니다(앱의 도움말 → 오픈소스 라이선스).
InkBread 이름과 로고는 이 라이선스에 포함되지 않습니다.

---

**InkBread** is a free, open-source writing app for long manuscripts (macOS and Windows, Korean interface). Write scene by scene, rearrange on cards, and export to DOCX, HWPX, PDF and EPUB. Your files stay on your computer.
