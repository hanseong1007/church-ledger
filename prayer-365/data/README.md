# 부부기도 365 — 책자 자료 넣는 곳

앱에 기본으로 들어가는 책자는 이 폴더의 `books.js` 하나로 관리합니다.
사용자가 채팅으로 보내 주는 달력 사진(01.11 이후)은 아래 순서로 더하면 됩니다.

## 1. 사진 파일

`data/photos/` 폴더에 날짜 이름으로 넣습니다. (예: 01.11 → `data/photos/01-11.jpg`)

- 휴대폰 원본은 3~4MB라 그대로 두면 앱이 무거워집니다. 긴 변 1000px · JPEG 품질 78 정도로 줄입니다.
- 여러 장이면 `01-11-b.jpg` 처럼 뒤에 붙이고 `photos: [...]` 배열로 넣습니다.

```bash
python3 - <<'PY'
from PIL import Image
im = Image.open('원본.jpg').convert('RGB')
w, h = im.size
im = im.resize((1000, int(h * 1000 / w)), Image.LANCZOS)
im.save('data/photos/01-11.jpg', 'JPEG', quality=78, optimize=True, progressive=True)
PY
```

## 2. 본문

`books.js` 의 `days` 에 날짜를 더합니다.

```js
'01.11': {
  prayer: '첫 줄\n둘째 줄\n셋째 줄',
  verse: '"말씀 본문" (책 1:1)',
  photo: 'data/photos/01-11.jpg'
}
```

- `prayer` 는 종이에 인쇄된 줄바꿈 그대로 `\n` 으로 넣습니다.
- `verse` 는 끝의 `(책 장:절)` 을 앱이 작은 글씨로 따로 보여 줍니다.
- 날짜 키는 `'MM.DD'` (해와 상관없이 같은 날짜를 다시 읽는 책).

## 3. 꼭 같이 할 일 — `SEED_VERSION` 올리기

파일 맨 위 `var SEED_VERSION = 1;` 을 `2`, `3` … 으로 올립니다.
그래야 이미 앱을 쓰던 기기에서도 다음에 앱을 열 때 새 날짜·새 사진이 자동으로 채워집니다.
(사용자가 앱에서 직접 고친 날짜는 덮어쓰지 않습니다.)

## 4. 배포

`church-ledger` 저장소 `gh-pages` 브랜치에 올리면 GitHub Pages와 Cloudflare Pages(`deoksin-church`)에 함께 반영됩니다.
Cloudflare는 `wrangler pages deploy`로 `church-ledger` 사본을 올립니다(작업 폴더 `deploy-notes.md` 참고).

## 참고

- 앱 안에서도 날짜 페이지의 `✏️ 내용 입력·수정`, `📷 사진 추가`, `📝 여러 날 한꺼번에 입력`으로 직접 채울 수 있습니다.
- 사용자가 앱에서 담은 사진은 기기의 IndexedDB에 저장되고, `📤 백업 내보내기`에 함께 담깁니다.
