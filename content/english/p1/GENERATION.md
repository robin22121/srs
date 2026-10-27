# 영단어 카드 생성 지침 (P1, v3)

v3 개정(2026-10-27, 사용자 제안): 어근 고리 카드에 같은 어근 단어 `roots` 칸.

v2 개정(2026-10-22, 보정 묶음 20단어 결과): §2 외래어·구체 명사 예외, 다른 어원을 가진 동음이의어, 이미지 움직임·고리 일치, 핵심 뜻 정확성, hint2 빈칸형, derived는 진짜 파생어만.

고등학생용 SRS 앱 '암기 궁전'의 영단어 카드를 만든다. 카드마다 **암기 고리**(단어 → 뜻을 떠올리게 하는 연결)를 붙이는 것이 핵심이다.
근거: 기획안 §6.2·§6.3·§8.3, `knowledge/techniques/techniques.json`, `knowledge/techniques/selection_rules.json`.

## 1. 출력 형식

단어 하나 = JSON 한 줄(JSONL). 키 이름·순서를 그대로 쓴다. 한국어 값은 자연스러운 한국어로.

```json
{"word": "inspect",
 "pos": "동",
 "meanings": ["검사하다", "점검하다"],
 "target_type": "word_root_visible",
 "hooks": [
   {"technique": "root_affix", "text": "in(안) + spect(보다) → 안을 들여다보다 → 검사하다", "image_prompt": "돋보기를 든 검사관이 상자 뚜껑을 열고 안을 들여다보는 장면", "etymology": "fact"},
   {"technique": "keyword_sound", "text": "'인스펙터' 형사가 사건 현장을 샅샅이 검사한다", "image_prompt": "트렌치코트 형사가 바닥에 엎드려 돋보기로 발자국을 검사하는 장면", "etymology": "none"}
 ],
 "hint1": "spect = 보다",
 "hint2": "안을 ___ 보다",
 "examples": [{"en": "The guard inspected every bag at the gate.", "ko": "경비원이 정문에서 모든 가방을 검사했다."},
              {"en": "Please inspect the bike before you ride it.", "ko": "타기 전에 자전거를 점검해 주세요."}],
 "collocations": ["inspect the damage", "inspect closely", "inspect a building"],
 "nuance": {"synonyms": ["inspect", "examine", "check"], "text": "inspect 규정·기준에 맞는지 공식적으로 살핌 · examine 원인·상태를 자세히 조사 · check 간단히 확인(가장 일상적)"},
 "derived": ["inspection (명) 검사", "inspector (명) 검사관"]}
```

필드 규칙:
- `pos`: 동 / 명 / 형 / 부 / 전 / 접 중 대표 품사 하나(두 품사가 다 중요하면 "동·명").
- `meanings`: 고교·수능에서 쓰는 핵심 뜻 1~2개. 사전 뜻을 늘어놓지 않는다. 비슷하지만 다른 단어의 뜻을 넣지 않는다(privacy에 '비밀'을 넣으면 secret과 헷갈린다).
- `target_type`: 어근·접사가 보이고 현대 뜻과 이어지면 `word_root_visible`, 아니면 `word_root_hidden`.
- `hooks`: 2~3개. 첫 고리가 가장 좋은 것. 기법 선택(§2)을 따른다.
  - `etymology`: 실제 어원에 근거하면 `fact`, 어원처럼 보이지만 사실이 아닌 연상이면 `mnemonic`(앱에 '연상용'으로 표시), 어원과 관계없으면 `none`.
  - `image_prompt`: 그림 한 장으로 그릴 수 있는 구체적 장면, 한 문장. **움직이는 동작 동사가 반드시 있다**(앉아 있다·서 있다 같은 정지 장면 금지). 그 고리의 `text`와 같은 장면이어야 한다(고리는 줄다리기인데 그림은 피자, 같은 어긋남 금지).
- `hint1`·`hint2`: 첫 고리 기준. 답(뜻)을 그대로 쓰지 않는다. hint2가 hint1보다 답에 가깝고, **뜻 자리를 ___로 비운 빈칸 문장**이다(예: "안을 ___ 보다").
- `examples`: 정확히 2개. 각 15단어 이하, 표제어(활용형 포함)는 문장마다 정확히 한 번. 고등학생 일상·수능 지문 수준. 두 예문은 서로 다른 뜻이나 쓰임을 보여 준다.
- `collocations`: 실제로 자주 쓰는 연어 3개.
- `nuance`: 고등학생이 헷갈릴 만한 유의어가 있을 때만. 없으면 `null`. 문맥·강도·격식으로 비교.
- `derived`: 자주 쓰는 파생어 0~3개, "단어 (품사) 뜻" 형식. 표제어에 접사가 붙은 진짜 파생어만(cultivate → cultivation). 어원만 같은 단어(culture, critic)는 넣지 않는다.

- `roots`(선택, 어근 고리 root_affix를 쓰는 카드는 채운다): 어근 1~3개, 어근마다 `{"root": "part", "gloss": "부분", "words": [{"word": "partial", "meaning": "부분적인"}, ...]}`. 같은 어근 단어 2~4개, 표제어는 넣지 않는다. **Wiktionary로 같은 어근에서 온 것이 확인된 단어만** 넣는다(철자만 비슷한 단어 금지). 고교생이 아는 쉬운 단어를 앞에 둔다. 어원만 같고 철자가 크게 다른 단어도 확인되면 넣어도 된다(cip·cap·cept: capture, accept, receive). `derived`(표제어의 파생어)와 겹치지 않게 한다.

## 2. 기법 선택 (selection_rules.json)

| 대상 | 첫 고리 | 둘째 고리 |
|---|---|---|
| word_root_visible | root_affix: 접두사/어근/접미사로 나눔 → 조각 뜻 → 직역 → 실제 뜻으로 다리 | keyword_sound 또는 visualization |
| word_root_hidden | keyword_sound: 발음이 비슷한 한국어 → 그 키워드와 뜻이 함께 나오는 장면 | visualization(뜻을 보여 주는 생생한 장면) 또는 어원 이야기 |

- 예외 — visualization 장면 고리가 첫 고리가 될 수 있다: ① 쉬운 구체 명사(wool, pole) ② 한국어 외래어로 이미 쓰이는 단어(mystery '미스터리', charm '참'). 외래어면 고리나 hint1에서 그 외래어를 밝힌다. 억지 키워드보다 낫다.
- 키워드가 억지로만 만들어지면(발음이 반만 맞거나 뜻과 장면이 따로 놀면) 키워드 고리를 쓰지 않고 visualization이나 어원 이야기를 쓴다.
- **뜻마다 어원이 다른 동음이의어**(pole 막대 ← 라틴어 palus / 극 ← 그리스어 polos)는 두 뜻을 하나의 어원처럼 묶어 `fact`로 쓰지 않는다. 두 뜻을 잇는 장면은 `none`(연상)이다.
- 유의어 비교는 `nuance`에 쓴다(contrast_pair).

## 3. 품질 기준 (하나라도 어기면 탈락)

1. **어원은 사실이어야 한다.** 확실하지 않은 어원은 `fact`로 쓰지 않는다. 민간 어원·가짜 분해(pumpkin = pump + kin)는 `mnemonic`으로 표시하거나 쓰지 않는다.
2. **키워드 연상은 발음과 뜻을 둘 다 담는다.** 키워드 발음이 실제로 비슷해야 하고, 장면 안에 뜻이 들어 있어야 한다. 발음만 비슷하고 뜻과 상관없는 억지 연상은 쓰지 않는다.
3. **이미지는 구체적이고 움직임이 있다.** 폭력·선정·비하·혐오·특정 집단 조롱 금지(고등학생 대상).
4. **예문**은 위 필드 규칙을 지킨다.

## 4. 금지

- 책·출판사 단어장·수능/모의고사 지문·사전 예문의 문장을 옮기지 않는다. 예문과 고리는 새로 만든다.
- 널리 알려진 시판 연상법 책의 유명 키워드 연상을 그대로 쓰지 않는다.
- 실존 인물·브랜드를 고리의 중심으로 쓰지 않는다(일반 명사로).
- 설명·머리말 없이 JSONL 줄만 출력한다.
