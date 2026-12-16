// エンジンの動作テスト: node tests/engine.test.js
const assert = require("assert");
const data = require("../js/data.js");
const E = require("../js/engine.js");
E.setData(data);

// デッキ: 駒5体、総コスト（駒+地形の共通枠）が上限55以内
for (const id of Object.keys(data.DECKS)) {
  assert.strictEqual(data.DECKS[id].pieces.length, 5, id + " pieces=5");
  const total = data.deckTotalCost(id);
  assert(total <= E.RULES.deckCostCap, id + " deck cost " + total + " exceeds cap");
  console.log("deck", id, "total cost", total);
}

// ボード構築: 自陣8×4の外には置けない。5体配置で対戦開始できる
{
  const s = E.createSetup("forest", "ember", 42);
  let r = E.setTerrain(s, 0, 0, 0, "forest"); // 相手陣地
  assert(!r.ok, "cannot build on enemy half");
  r = E.setTerrain(s, 0, 0, 7, "forest");
  assert(r.ok, r.reason);
  r = E.placePiece(s, 0, "elf_archer", 0, 0);
  assert(!r.ok, "cannot place on enemy half");
  E.autoBuild(s, 0);
  E.autoBuild(s, 1);
  assert.strictEqual(E.placedCount(s, 0), 5);
  assert.strictEqual(E.placedCount(s, 1), 5);
  r = E.startBattle(s);
  assert(r.ok, r.reason);
  assert.strictEqual(s.phase, "battle");
  console.log("board build ok");
}

// AP: ターンごとに+1、持ち越しなし、上限10。先手の初ターンのみAP2（席バランス補償）
{
  const s = E.createSetup("forest", "ember", 7);
  E.autoBuild(s, 0); E.autoBuild(s, 1); E.startBattle(s);
  assert.strictEqual(s.players[0].ap, 2, "first player turn1 AP=2 (compensation)");
  E.endTurn(s);
  assert.strictEqual(s.players[1].ap, 1, "second player turn1 AP=1");
  E.endTurn(s);
  assert.strictEqual(s.players[0].ap, 2, "turn2 AP=2");
  for (let i = 0; i < 40 && s.winner === null; i++) E.endTurn(s);
  assert(s.players[0].maxAp <= 10 && s.players[1].maxAp <= 10, "AP cap 10");
  console.log("AP progression ok");
}

// 地形ルール: 水辺は水棲のみ、溶岩はターン終了時ダメージ（2026-12-16決定）
{
  const s = E.createSetup("sea", "forest", 3);
  let r = E.setTerrain(s, 0, 1, 4, "water");
  assert(r.ok, r.reason);
  r = E.placePiece(s, 0, "sea_lancer", 1, 4);
  assert(r.ok, "aquatic on water: " + r.reason);
  assert.strictEqual(E.effectiveAtk(s, r.piece), 3, "sea race +1 atk on water");
  r = E.placePiece(s, 0, "undead_bone", 2, 4);
  assert(r.ok, r.reason);
  // 対戦開始後、溶岩へ移動するとダメージ
  E.autoBuild(s, 1);
  // 残りの駒を配置
  for (const pid of s.players[0].pieceStock.slice()) {
    outer: for (const y of E.homeRows(0)) for (let x = 0; x < 8; x++) {
      if (E.placePiece(s, 0, pid, x, y).ok) break outer;
    }
  }
  E.startBattle(s);
  const bone = s.tiles.find((t) => t.piece && t.piece.pieceId === "undead_bone").piece;
  s.players[0].ap = 10;
  const lavaTile = E.tileAt(s, bone.x, bone.y - 1);
  lavaTile.terrain = "lava"; // テスト用に直接変更
  const hpBefore = bone.hp;
  const mv = E.movePiece(s, bone, lavaTile.x, lavaTile.y);
  assert(mv.ok, mv.reason);
  assert.strictEqual(bone.hp, hpBefore, "no lava damage on entry (end-of-turn timing)");
  E.endTurn(s); // 青のターン終了時に溶岩ダメージ
  assert.strictEqual(bone.hp, hpBefore - 2, "lava damage at end of own turn");
  console.log("terrain rules ok");
}

// AI同士の対戦が決着する
{
  const s = E.createSetup("forest", "ember", 99);
  E.autoBuild(s, 0); E.autoBuild(s, 1); E.startBattle(s);
  let turns = 0;
  while (s.winner === null && turns++ < 200) E.aiTakeTurn(s, s.current);
  assert(s.winner !== null, "game should finish, winner=" + s.winner);
  console.log("AI vs AI finished, winner:", s.winner, "in", turns, "half-turns");
}

console.log("ALL TESTS PASSED");
