/// <reference types="node" />
// node --test (tsx) 로 실행: node:sqlite 로 같은 SQL 을 검증한다. jest 는 node:sqlite 를 못 불러 분리.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { nodeDriver, migrateUserDb, getUserVersion, userRepo, contentRepo, type UserCard, type ReviewLog } from "./index";
import { buildClozeChoices } from "../subjects/english/templates";
import type { WordFields } from "../subjects/english/templates";
import { bossChoices, bossMeaning, meaningPieces, type BossChoiceWord } from "../engine";

const root = resolve(__dirname, "../../..");

test("user.db: 빈 DB -> v1 마이그레이션 -> CRUD", () => {
  const d = nodeDriver(new DatabaseSync(":memory:"));
  assert.equal(getUserVersion(d), 0);
  assert.equal(migrateUserDb(d), 1);
  assert.equal(migrateUserDb(d), 1); // 멱등
  assert.equal(getUserVersion(d), 1);
  const u = userRepo(d);

  const card: UserCard = { card_id: "en:w:jeans:meaning_recall", state: "new", chosen_hook_id: null, stability: 0,
    difficulty: 0, due: null, reps: 0, lapses: 0, last_review: null, box: 1, updated_at: "2026-10-22T00:00:00Z" };
  assert.equal(u.getUserCard(card.card_id), undefined);
  u.upsertUserCard(card);
  assert.deepEqual({ ...u.getUserCard(card.card_id) }, card);
  const next = { ...card, state: "learning" as const, chosen_hook_id: "en:w:jeans#h1", stability: 2.5, reps: 1 };
  u.upsertUserCard(next);
  assert.deepEqual({ ...u.getUserCard(card.card_id) }, next);

  const log: ReviewLog = { id: "11111111-1111-4111-8111-111111111111", card_id: card.card_id, hook_id: "en:w:jeans#h1",
    layer: "meaning", rating: 3, hints_used: 0, response_ms: 2100, elapsed_days: 0, source: "study", reviewed_at: "2026-10-22T00:01:00Z" };
  u.appendReviewLog(log);
  assert.deepEqual(u.listReviewLog(card.card_id).map((r) => ({ ...r })), [log]);
  assert.throws(() => d.run("UPDATE review_log SET rating = 1"), /append-only/);
  assert.throws(() => d.run("DELETE FROM review_log"), /append-only/);
  assert.throws(() => u.appendReviewLog({ ...log, id: "x", rating: 9 as 4 }));
  assert.equal(u.listUserCards().length, 1);
  assert.equal(u.listAllReviewLog().length, 1);
  // 오늘 처음 기록된 카드 수: 이전 기록이 있는 카드는 세지 않는다
  u.appendReviewLog({ ...log, id: "b", card_id: "en:w:zero:meaning_recall", reviewed_at: "2026-10-23T09:00:00Z" });
  u.appendReviewLog({ ...log, id: "c", reviewed_at: "2026-10-23T09:01:00Z" });
  assert.equal(u.countNewIntroducedSince("2026-10-23T00:00:00Z"), 1);
  assert.equal(u.countNewIntroducedSince("2026-10-21T00:00:00Z"), 2);
  // 오늘 학습 평가: 카드·평가·시각을 시각 순으로(완료 화면의 카드별 마지막 평가용), 다른 출처는 빼고
  u.appendReviewLog({ ...log, id: "d", rating: 1, reviewed_at: "2026-10-23T08:59:00Z" });
  u.appendReviewLog({ ...log, id: "e", source: "boss", reviewed_at: "2026-10-23T09:02:00Z" });
  assert.deepEqual(u.listStudyRatingsSince("2026-10-23T00:00:00Z").map((r) => ({ ...r })), [
    { card_id: card.card_id, rating: 1, reviewed_at: "2026-10-23T08:59:00Z" },
    { card_id: "en:w:zero:meaning_recall", rating: 3, reviewed_at: "2026-10-23T09:00:00Z" },
    { card_id: card.card_id, rating: 3, reviewed_at: "2026-10-23T09:01:00Z" },
  ]);

  assert.equal(u.getSetting("daily_new"), undefined);
  u.setSetting("daily_new", "10");
  u.setSetting("daily_new", "12");
  assert.equal(u.getSetting("daily_new"), "12");

  // 진단: 저장 → 최근 것 조회
  assert.equal(u.latestDiagnosis(), undefined);
  u.insertDiagnosis({ id: "d1", taken_at: "2026-10-22T01:00:00Z", level_chosen: "en:s1", theta: -0.4, items_json: "[]" });
  u.insertDiagnosis({ id: "d2", taken_at: "2026-10-23T01:00:00Z", level_chosen: "en:s2", theta: 0.7, items_json: "[]" });
  assert.equal(u.latestDiagnosis()?.id, "d2");
  assert.equal(u.listDiagnoses().length, 2);
});

test("content.db: 읽기 전용으로 열기, 덱별 카드 수 = manifest", () => {
  const out = mkdtempSync(join(tmpdir(), "srs-content-"));
  execFileSync("npm run content:build -- --out " + JSON.stringify(out), { cwd: root, shell: true, stdio: "pipe" });
  const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  const raw = new DatabaseSync(join(out, "content.db"), { readOnly: true });
  const c = contentRepo(nodeDriver(raw));

  const decks = c.listDecks("en");
  assert.ok(decks.length > 0);
  let cards = 0, notes = 0;
  for (const dk of decks) {
    const ns = c.listNotesByDeck(dk.id);
    const viaNotes = ns.reduce((s, n) => s + c.listCardsByNote(n.id).length, 0);
    assert.equal(c.listCardsByDeck(dk.id).length, viaNotes);
    assert.equal(c.countCardsByDeck(dk.id), viaNotes);
    cards += viaNotes;
    notes += ns.length;
  }
  assert.equal(cards, manifest.counts.cards);
  assert.equal(notes, manifest.counts.notes);
  assert.equal(c.listDiagItems().length, manifest.counts.diag_items);
  assert.ok(c.listTechniques().length > 0);
  assert.equal(c.listCardsBySubject("en").length, manifest.counts.cards);

  const n = decks.map((d) => c.listNotesByDeck(d.id)).find((x) => x.length)![0];
  const hooks = c.listActiveHooksByNote(n.id);
  assert.ok(hooks.length >= 2 && hooks.every((h) => h.status === "active"));
  assert.ok(c.getDiagItem(n.id));
  assert.throws(() => raw.exec("DELETE FROM note"), /readonly/i);
});

test("user.db: boss_battle 한 주 한 행 + boss 로그 구간 조회", () => {
  const d = nodeDriver(new DatabaseSync(":memory:"));
  migrateUserDb(d);
  const u = userRepo(d);
  u.insertBossBattle({ week_id: "2026-W43", card_ids_json: '["a"]', hp: 1, result: null, completed_at: null });
  assert.throws(() => u.insertBossBattle({ week_id: "2026-W43", card_ids_json: "[]", hp: 0, result: null, completed_at: null }));
  u.updateBossBattle("2026-W43", 0, "win", "2026-10-25T10:00:00Z");
  assert.equal(u.getBossBattle("2026-W43")!.result, "win");
  assert.equal(u.listBossBattles().length, 1);
  const log = (id: string, source: "study" | "boss", at: string): ReviewLog => ({ id, card_id: "a", hook_id: null, layer: "meaning",
    rating: 3, hints_used: 0, response_ms: 1, elapsed_days: 0, source, reviewed_at: at });
  u.appendReviewLog(log("1", "boss", "2026-10-22T00:00:00Z"));
  u.appendReviewLog(log("2", "study", "2026-10-22T00:00:00Z"));
  u.appendReviewLog(log("3", "boss", "2026-10-30T00:00:00Z"));
  assert.deepEqual(u.listBossLogsBetween("2026-10-19T00:00:00Z", "2026-10-26T00:00:00Z").map((r) => r.id), ["1"]);
});
test("§4.7 보스전 보기: 콘텐츠 전 단어 × 여러 주·판에서 성질 확인", () => {
  const c = contentRepo(nodeDriver(new DatabaseSync(join(root, "app/assets/content/content.db"), { readOnly: true })));
  const pool: BossChoiceWord[] = c.listNotesBySubject("en").map((n) => {
    const f = JSON.parse(n.fields_json) as { word: string; pos: string; meanings: string[]; nuance: { synonyms: string[] } | null };
    return { noteId: n.id, deckId: n.deck_id, word: f.word, pos: f.pos, meanings: f.meanings, synonyms: f.nuance?.synonyms ?? [] };
  });
  assert.ok(pool.length >= 700);
  const byMeaning = new Map<string, BossChoiceWord[]>();
  for (const w of pool) byMeaning.set(bossMeaning(w), [...(byMeaning.get(bossMeaning(w)) ?? []), w]);
  const lower = (x: string) => x.trim().toLowerCase();
  let posFallback = 0, sameSlot = 0, sameArrangement = 0, checked = 0;
  for (const week of ["2026-W50", "2027-W01"]) {
    for (const w of pool) {
      const rounds = [1, 2, 3, 4].map((round) => bossChoices(w, pool, { week, round }));
      const r1 = rounds[0];
      assert.deepEqual(bossChoices(w, [...pool], { week, round: 1 }), r1, `${w.word}: 같은 (주·판·카드) → 같은 결과`);
      for (const r of rounds) {
        checked++;
        assert.equal(r.choices.length, 4, `${w.word}: 보기 4개`);
        assert.equal(new Set(r.choices).size, 4, `${w.word}: 서로 다름`);
        assert.equal(r.correct, w.meanings.join(", "));
        assert.equal(r.choices.filter((x) => x === r.correct).length, 1, `${w.word}: 정답 1개`);
        assert.equal(r.choices[r.correctIndex], r.correct);
        const mine = meaningPieces(w.meanings);
        let fellBack = false;
        for (const [i, m] of r.choices.entries()) {
          if (i === r.correctIndex) continue;
          const owners = byMeaning.get(m)!;
          assert.ok(owners?.length, `${w.word}: 오답 '${m}'은 다른 단어의 뜻`);
          const o = owners.find((x) => x.noteId !== w.noteId)!;
          for (const p of meaningPieces(o.meanings)) assert.ok(!mine.has(p), `${w.word}: 오답 '${m}'이 뜻 조각 '${p}'을 공유`);
          assert.ok(!w.synonyms.map(lower).includes(lower(o.word)) && !o.synonyms.map(lower).includes(lower(w.word)), `${w.word}: 유의어 무리 '${o.word}'`);
          if (o.pos !== w.pos) fellBack = true;
          assert.equal(o.deckId, w.deckId, `${w.word}: 같은 묶음`);
        }
        if (fellBack) posFallback++;
      }
      // 판이 바뀌면 정답 자리가 다르다(1~4판 모두 다른 자리)
      if (new Set(rounds.map((r) => r.correctIndex)).size !== 4) sameSlot++;
      if (rounds.slice(1).some((r) => r.choices.join("|") === r1.choices.join("|"))) sameArrangement++;
    }
  }
  console.log(`[boss-choices] 검사 ${checked}건(단어 ${pool.length} × 주 2 × 판 4) · 품사 채움(다른 품사 섞임) ${posFallback}건 · 판이 바뀌어도 정답 자리 같은 단어 ${sameSlot} · 배열 전체가 같은 경우 ${sameArrangement}`);
  assert.equal(sameSlot, 0);
  assert.equal(sameArrangement, 0);
});

test("빈칸 카드 보기: 콘텐츠 전 빈칸 카드 노트에서 성질 확인", () => {
  const c = contentRepo(nodeDriver(new DatabaseSync(join(root, "app/assets/content/content.db"), { readOnly: true })));
  const notes = c.listNotesBySubject("en");
  const pool = notes.map((n) => { const f = JSON.parse(n.fields_json) as WordFields; return { word: f.word, pos: f.pos }; });
  const withCloze = new Set(c.listCardsBySubject("en").filter((cd) => cd.template === "example_cloze").map((cd) => cd.note_id));
  const lower = (x: string) => x.trim().toLowerCase();
  let checked = 0, posFallback = 0;
  for (const n of notes) {
    if (!withCloze.has(n.id)) continue;
    const f = JSON.parse(n.fields_json) as WordFields;
    const banned = new Set([...(f.nuance?.synonyms ?? []), ...f.antonyms, ...(f.roots ?? []).flatMap((r) => r.words.map((w) => w.word))].map(lower));
    for (const day of [100, 101]) {
      const seed = `${n.id}:example_cloze#${day}`;
      const ch = buildClozeChoices(f, pool, seed);
      checked++;
      assert.deepEqual(buildClozeChoices(f, [...pool], seed), ch, `${f.word}: 같은 씨앗 → 같은 결과`);
      assert.equal(ch.length, 4, `${f.word}: 보기 4개`);
      assert.equal(new Set(ch.map(lower)).size, 4, `${f.word}: 서로 다름`);
      assert.equal(ch.filter((x) => lower(x) === lower(f.word)).length, 1, `${f.word}: 정답 1개`);
      let fell = false;
      for (const x of ch) {
        if (lower(x) === lower(f.word)) continue;
        assert.ok(!banned.has(lower(x)), `${f.word}: 유의어·반의어·같은 어근 '${x}'`);
        assert.notEqual(lower(x).slice(0, 4), lower(f.word).slice(0, 4), `${f.word}: 앞 4글자 같은 '${x}'`);
        const p = pool.find((w) => lower(w.word) === lower(x));
        assert.ok(p, `${f.word}: 오답 '${x}'은 콘텐츠 단어`);
        if (p.pos !== f.pos) fell = true;
      }
      if (fell) posFallback++;
    }
  }
  assert.ok(checked > 0);
  console.log(`[cloze-choices] 빈칸 카드 노트 ${checked / 2}개 × 학습일 2 = ${checked}건 · 다른 품사로 채운 ${posFallback}건`);
});
