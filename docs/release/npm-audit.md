# npm audit 검토 (2026-12-13)

> STATUS "다음 할 일 2"(경고 28건 검토). 2026-12-13 `npm ci` 뒤 다시 잼: 루트 0건, `app/` 26건(심각 1 · 높음 4 · 보통 21).

**결론: 휴대폰 앱에 실리는 코드에는 해당하는 패키지가 없다.** 26건 모두 PC에서 쓰는 개발 도구(Expo CLI·개발 서버·Metro·Jest) 안에 있다.

| 심각도 | 패키지 | 어디에 딸려 오나 | 앱에 실리나 |
|---|---|---|---|
| 심각 | cross-spawn | 아이콘 이미지 도구(@expo/image-utils), RN 디버거 — Windows 배치 파일 실행 문제 | 아니요(빌드 도구) |
| 높음 | node-forge | Expo CLI 코드 서명 인증서 도구 | 아니요 |
| 높음 | ws | Expo CLI 터널, Metro 개발 서버 | 아니요 |
| 높음 | zod 3.x, @expo/cli | Expo CLI 안의 옛 zod(앱이 쓰는 zod는 4.6.7로 해당 없음) | 아니요 |
| 보통 | jest·glob·minimatch·terser 등 21건 | 시험 도구, 묶음 도구 | 아니요 |

- 확인 방법: 웹 묶음(`expo export -p web`)에서 node-forge·cross-spawn·WebSocketServer 흔적 없음, `npm ls`로 딸려 오는 경로 확인.
- `npm audit fix`(강제 아님)로 대부분 올릴 수 있지만 잠금 파일의 버전이 바뀐다. 실기기 빌드를 한 번 통과한 뒤 따로 하는 것을 권한다. `--force`는 expo를 52로 내리는 등 깨지므로 쓰지 않는다.
