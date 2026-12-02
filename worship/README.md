# 🎵 찬양 · 악보 전조 · PPT (`/church-ledger/worship/`)

덕신교회 찬양팀·예배 미디어용 웹앱. **악보 코드 전조**와 **가사 예배 PPTX**를 한 곳에서 만든다.
주소: https://hanseong1007.github.io/church-ledger/worship/

## 화면

| 탭 | 하는 일 |
|---|---|
| 🎼 악보 전조 | 악보 사진·PDF를 올리고, AI로 코드·가사를 읽거나 직접 코드 박스를 놓는다. 키를 고르면 원본 위에 전조된 코드가 그려진다. PNG 저장 / A4 인쇄·PDF. |
| 📝 가사 → PPT | 가사를 붙여넣고 `#1절 #후렴 #2절` 구간을 나눈 뒤, 구간을 눌러 송폼 순서를 만든다. 16:9 미리보기, 테마 7종, PPTX 다운로드. |
| 📋 콘티 | 여러 곡을 담아 한 번에 PPTX로 만들고, 전체화면으로 송출한다. |
| ⚙️ 설정 | Gemini API 키, 기기 간 암호화 동기화, 자료 내보내기/가져오기. |

## 파일

```
worship/
  index.html        화면 뼈대
  css/app.css       서식(모바일·인쇄 포함)
  js/chords.js      코드 파싱·전조·카포 계산 (순수 함수)
  js/ai.js          Gemini 악보 읽기 (x-goog-api-key 헤더 → ?key= 폴백)
  js/lyrics.js      구간 나누기·송폼·슬라이드 나눔·테마 배경그리기
  js/score.js       악보 작업대(코드 박스·패치·펜·되돌리기·PNG/인쇄)
  js/pptx.js        PPTX 생성(JSZip + 파워포인트 기본 서식)
  js/pptx-base.js   16:9 빈 PPTX에서 뽑은 서식 부품(테마·마스터·레이아웃)
  js/app.js         상태·저장·포털 연결·동기화·송출
  lib/jszip.min.js  ZIP
  lib/pdf.min.js, pdf.worker.min.js  PDF → 그림
  manifest.json, sw.js, icons/
```

## 저장·동기화

- 곡·콘티·악보 그림은 **이 기기의 IndexedDB**(`worship-db`)에 저장한다. 악보 그림은 동기화하지 않는다(용량).
- 설정에서 **동기화 암호**를 정하면 곡·콘티(코드 박스 좌표 포함)를 PBKDF2(150,000회)+AES-GCM으로 암호화해
  교회 Apps Script 시트(재정보고 동기화 `/exec`, 슬롯 `dkp-worship-v1|암호`의 SHA-256 앞 48자)에 암호문만 올린다.
  포털에서 이 기기에 통합 비밀번호가 봉인돼 있으면 그 값을 자동으로 쓴다.

## 접근 권한

- 교회 통합포털 SSO(`dkp.sso.v1`)를 읽어 `worship` 앱 권한이 있거나 관리자(SHA-256 해시 비교)면 열린다.
- 포털 `portal/index.html`의 `APPS`·`APP_LABEL`·`iconOf`에 등록되어 있다. 새 사용자는 포털 **사용자 관리**에서 체크해야 보인다.

## Gemini 키

- 설정에서 `AQ.…` 또는 `AIza…` 키를 넣으면 **이 기기에만** 저장된다(localStorage `worship.gemini.v1`, 화면에 다시 표시하지 않음).
- 호출: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`
  · 1차 `x-goog-api-key` 헤더 → 400/401/403이면 `?key=`로 재시도.
- 모델: `gemini-2.5-flash`(기본) / `gemini-2.5-pro` / `gemini-2.0-flash`.

## 배포

`gh-pages` 브랜치에 올리면 GitHub Pages가 그대로 서비스한다. `worship/` 폴더 전체를 올린 뒤
`sw.js`의 `CACHE` 이름을 올리면 기존 기기가 새 화면을 받는다.
