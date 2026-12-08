# 3040챌린지 — 구글 시트 동기화 (Apps Script)

앱의 `☁️ 동기화`가 쓰는 서버입니다. 올라오는 자료는 앱에서 **AES-GCM으로 암호화한 글자**만
시트에 저장되므로, 시트를 열어도 기도문·나눔 내용은 보이지 않습니다.

## 이미 배포된 연결 (2026-12-09)

| 항목 | 값 |
|---|---|
| 시트 | `3040챌린지 동기화` — ID `1NEXJx8v-S4wVmKZxetoiWpMf9BW2D-072Xgswkqhl18` |
| 시트 탭 | `동기화` |
| 공유 암호 | `KEY_TO_SET`(= `Code.gs`) · 스크립트 속성 `prayer-key` |
| 웹 앱 주소 | `https://script.google.com/macros/s/AKfycbxIXFgQ0pqidLnTjQfJk7qFGfV5RtwPhLqq0eL49_cCx1W8V0JYf3a0xbAZH-s2DMk1Yw/exec` |
| 앱 쪽 | `prayer-365/sync.js` 의 `DEFAULT_SYNC_URL` (설정이 비어 있으면 자동으로 채워짐) |

앱은 이 주소를 기본값으로 쓰므로 가족은 따로 설정할 것이 없습니다.

## 구조

| 요청 | 하는 일 |
|---|---|
| `GET  ?action=get&key=…` | `{ ok, rev, updatedAt, data }` — `data` 는 암호문 |
| `POST { action:'push', key, rev, data }` | `rev` 가 서버 판과 같으면 올리고 `rev+1` 반환, 다르면 `conflict` 와 서버 자료를 돌려줌 |

- 앱은 받은 자료를 자기 자료와 **합친 뒤**(나눔 id·읽음·마지막 읽은 시각·이름별 최신) 다시 올립니다.
- 충돌하면 앱이 서버 자료를 받아 합치고 한 번 더 올립니다(최대 2회).
- `rev` 는 `A2`, 올린 시각은 `A3`, 암호문은 `A5`부터 45,000자씩 나눠 저장합니다.

## 코드를 고칠 때

1. `Code.gs` 를 고치고 저장 → **배포 → 배포 관리 → 편집 → 새 버전** 으로 다시 배포
2. 공유 암호를 바꾸려면 `KEY_TO_SET` 을 고치고 `saveKey()` 실행 → 앱의 [동기화 → 공유 암호]도 같이

## 확인

- 편집기에서 `check()` 실행 → `{ rev, updatedAt, bytes, keySet }`
- 앱에서 `연결 확인` → `연결됐습니다 ✓ (판 N)`
- 브라우저/터미널에서 `?action=get&key=…` → `{"ok":true,"rev":0,...}`
