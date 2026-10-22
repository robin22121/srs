"""단계 배정 예외 목록 (assign_stages.py 가 불러 쓴다). 메인이 검토하며 보강한다.

NO_LINK     (단어, 머리 단어) — 접미사·파생어 규칙이 이어 주려는 연결을 끊는다.
            뜻이 바뀌거나 오탐인 쌍. 끊긴 단어는 단독어가 된다(D2 보강).
MANUAL_LINK 단어 → 머리 단어 — 규칙이 못 잡는 연결을 직접 건다(family_rule=manual).
ABBREV      기본 어휘 밖 단어 중 약어·접두 조각·고유명 조각 — 단계표에서 뺀다(D5).
            app, web, eco, mini, info, tech, expo 처럼 실제 영어 단어는 두었다.
"""

NO_LINK = {
    ("polite", "political"),
    ("political", "polite"),
    ("finally", "fine"),
    ("fine", "finally"),
    ("hardly", "hard"),
    ("apparently", "apparent"),
    ("presently", "present"),
    ("lately", "late"),
    ("nearly", "near"),
    ("basic", "base"),
    ("easily", "ease"),
    # 훑어보며 넣은 뜻 이동·오탐 (메인이 40개 표본 검토 때 다시 본다)
    ("capability", "cape"), ("operation", "opera"), ("signal", "sign"),
    ("significant", "sign"), ("partition", "part"), ("partial", "party"),
    ("static", "state"), ("passive", "pass"), ("portable", "port"), ("tailor", "tail"),
    ("authority", "author"), ("overly", "over"), ("namely", "name"),
    ("regardless", "regard"), ("flatter", "flat"), ("envision", "envy"),
    ("hardship", "hard"), ("lonely", "lone"), ("sticker", "stick"), ("boomer", "boom"),
    ("notation", "note"), ("likely", "like"), ("mistake", "take"), ("discover", "cover"),
    ("special", "species"), ("counter", "count"), ("layer", "lay"), ("miner", "mine"),
    ("error", "err"), ("disease", "ease"), ("convenient", "convene"), ("dispose", "pose"),
    ("displace", "place"), ("entitle", "title"), ("enforce", "force"),
    ("illusion", "illude"), ("inevitable", "evitable"), ("trial", "try"),
    ("fairly", "fair"), ("material", "matter"), ("opportunity", "opportune"),
    ("important", "import"), ("appliance", "apply"), ("handful", "hand"),
    ("confidence", "confide"), ("conference", "confer"), ("classic", "class"),
    ("vacation", "vacate"), ("organic", "organ"), ("foundation", "found"),
    # -ing 규칙: 뜻이 갈린 쌍 (evening/during/string 등은 규칙이 닿지 않았다)
    ("willing", "will"), ("accounting", "account"), ("engineering", "engineer"),
}

MANUAL_LINK = {
}

ABBREV = {
    "www", "com", "org", "edu", "kg", "st", "nd", "rd", "th", "etc", "etc.",
    "caf", "gan", "uk", "la", "da", "re", "pre", "sub", "non", "mid", "pro",
    "co", "kr", "un", "de", "pa", "semi",
    # 이름·주소·접두 조각
    "jenny", "della", "https", "socio", "hyper",
}
