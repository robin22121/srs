# tools/audio — 카드 음성 합성

노트마다 `word.mp3`(단어)·`ex1.mp3`·`ex2.mp3`(예문 2개)를 Google Cloud Text-to-Speech로 만들어 `app/assets/audio/<noteId에서 ':'→'_', '~'→'-'>/`에 저장한다. 음색은 `en-US-Neural2-F`, MP3 24kHz(32kbps), 속도 1.0으로 고정(`tts.ts` 상수, 결정 D5).

## API 키
1. Google Cloud 콘솔 → API 및 서비스 → 라이브러리에서 **Cloud Text-to-Speech API** 사용 설정.
2. API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → **API 키**.
3. 키 수정 → API 제한사항 → 키 제한 → **Cloud Text-to-Speech API**만 선택.
4. 키를 `tools/audio/.api-key`에 한 줄로 저장(gitignore됨). 또는 환경변수 `GOOGLE_TTS_API_KEY`.

## 실행 순서
```
npm run audio:tts -- --dry-run              # 호출 없이 노트·클립·글자 수
npm run audio:tts -- --only en:w:evolve     # 1노트 시험 합성, 들어 본다
npm run audio:tts                           # 전체(캐시된 것은 건너뜀)
npm run audio:map                           # app/src/content/audioMap.ts 생성
```
옵션: `--limit N`(앞 N노트), `--only id1,id2`, `--force`(캐시 무시하고 전부 다시), `--dry-run`.

## 파일
- `heteronyms.json` — 동형이의어(record·present 등) 품사별 IPA. 단어 클립만 SSML `<phoneme>`으로 읽힌다. 예문은 plain text.
- `cache.json` — sha256(입력 + 음색 + 속도 + SSML 여부 + 인코딩) → 경로·바이트·시각. 키가 같고 파일이 있으면 건너뛴다. 커밋한다.

## 비용
Neural2는 월 100만 자까지 무료(그 뒤 유료 — 생성 직전 공식 가격표 재확인). 우리 분량은 700노트 × 3클립 약 10만 자라 무료 한도 안.
