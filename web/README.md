# 암기 궁전 1차 시안 (웹)

Claude Design 프로젝트의 `암기 궁전 1차 시안.dc.html`을 빌드 없이 도는 정적 웹으로 옮긴 것.
Preact + htm, three.js는 `index.html`의 import map으로 CDN에서 불러온다.

## 실행

```
python -m http.server 8765 --directory web
```

- 시안 페이지(라이트·다크 폰 + 3D 화풍 비교): http://127.0.0.1:8765/
- 폰 한 대만 화면에 맞춰: http://127.0.0.1:8765/?app (다크는 `&dark=1`)
- 시안의 Tweaks 값은 주소로도 줄 수 있다: `startScreen=home|study|complete|place`, `placeStyle=clay|lowpoly|mini`, `quickMode=1`

## 파일

| 파일 | 내용 |
| --- | --- |
| `js/data.js` | 단어, 세션 카드, 상자·테마 색, 평가 규칙(`applyRate`) |
| `js/app.js` | `MemoryPalaceApp` — 홈 · 학습 · 세션 완료 · 기억의 장소 · 아이템 상세 |
| `js/diorama.js` | `<forest-diorama>` 3D 숲 (클레이 · 로우폴리 · 미니어처) |
| `js/main.js` | 시안 페이지, Tweaks 패널, `?app` 단독 모드 |
| `css/app.css`, `css/page.css` | 앱 화면 / 시안 페이지 스타일 |
