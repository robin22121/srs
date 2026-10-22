# 내 휴대폰에서 앱 확인하기 (Expo Go)

> 2026-10-23 · 유료 계정·빌드 없이, PC에서 띄운 앱을 휴대폰으로 바로 보는 방법. 이 PC에는 에뮬레이터가 없어서 실기기 확인은 이 방법으로 한다.

## 준비 (처음 한 번)

1. 휴대폰에 **Expo Go** 앱을 설치한다(Play 스토어 / App Store에서 "Expo Go").
2. 휴대폰과 PC를 **같은 와이파이**에 연결한다.
3. PC에서 패키지를 한 번 설치한다(인터넷 필요, 몇 분 걸림):

```
$env:Path = "C:\Program Files\nodejs;" + $env:Path
cd C:\Users\USER\w\srs
npm.cmd install
cd app
npm.cmd install
```

> PowerShell 실행 정책 때문에 `npm`·`npx`가 막히면 `npm.cmd`·`npx.cmd`로 친다(이 PC는 막혀 있음, 2026-10-23 확인).

## 실행

PC에서 PowerShell을 열고:

```
$env:Path = "C:\Program Files\nodejs;" + $env:Path
cd C:\Users\USER\w\srs
npm.cmd run content:build
cd app
npx.cmd expo start --lan
```

- 화면에 QR 코드가 나온다. QR이 안 보이면 Expo Go에서 "Enter URL manually"에 `exp://<PC 내부 IP>:8081`을 입력한다(이 PC: `exp://192.168.1.5:8081`, IP는 바뀔 수 있음).
  - Android: Expo Go 앱에서 "Scan QR code"로 찍는다.
  - iPhone: 기본 카메라로 QR을 찍고 뜨는 알림을 누른다.
- Windows 방화벽이 Node.js 허용을 물으면 "개인 네트워크 허용"을 누른다.
- 연결이 안 되면 `npx.cmd expo start --tunnel`(처음 실행 때 추가 도구 설치를 물어본다 — 승인 필요).

## 확인할 것 (체크하고 결과를 알려 주세요)

| # | 화면 | 확인 | 관련 |
|---|---|---|---|
| 1 | 홈 | 첫 화면이 뜨고 "오늘 할 양"이 보인다 | W3 |
| 2 | 학습 | 카드를 오른쪽·왼쪽으로 밀면 알았다·몰랐다로 넘어간다 | W8 |
| 3 | 학습 | 카드 뒤집기가 부드럽다, 힌트 1·2가 열린다 | W8 |
| 4 | 기억의 장소 | 나무를 누르면 그 나무의 단어가 아래에 뜬다(다른 나무가 아니라) | W9 |
| 5 | 보스전 | 이번 주 보스전이 열린다(학습 기록이 있을 때) | W9 |
| 6 | 설정 | 백업 내보내기 → 공유 창이 뜬다, 가져오기 → 파일 선택이 뜬다 | W10 |
| 7 | 태블릿(있으면) | 가로·세로로 돌려도 화면이 깨지지 않는다 | W10 |

문제가 있으면 화면 캡처와 함께 번호를 알려 주시면 고칩니다.
