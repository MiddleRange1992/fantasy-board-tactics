// エンジンの動作テスト: node tests/engine.test.js
const assert = require("assert");
const data = require("../js/data.js");
const E = require("../js/engine.js");
E.setData(data);

// デッキ総コスト（駒+地形の共通枠）が上限55以内
for (const id of Object.keys(data.DECKS)) {
  const total = data.deckTotalCost(id);
  assert(total <= E.RULES.deckCostCap, id + " deck cost " + total + " exceeds cap");
  console.log("deck", id, "total cost", total);
}

// AP: ターンごとに+1、持ち越しなし、上限10
{
  const s = E.createGame("forest", "ember", 42);
  assert.strictEqual(s.players[0].ap, 1, "turn1 AP=1");
  s.players[0].ap = 0;
  E.endTurn(s); // 赤ターン1
  assert.strictEqual(s.players[1].ap, 1);
  E.endTurn(s); // 青ターン2
  assert.strictEqual(s.players[0].ap, 2, "turn2 AP=2 (no carryover needed)");
  for (let i = 0; i < 30; i++) E.endTurn(s);
  assert(s.players[0].maxAp <= 10 && s.players[1].maxAp <= 10, "AP cap 10");
  console.log("AP progression ok");
}

// 召喚と攻撃、地形防御
{
  const s = E.createGame("forest", "ember", 7);
  const p = s.players[0];
  p.ap = 10; p.maxAp = 10;
  p.hand = ["elf_archer"];
  const spots = E.legalSummons(s, 0, "elf_archer");
  assert(spots.length > 0);
  const r = E.summon(s, 0, 0, spots[0].x, spots[0].y);
  assert(r.ok, r.reason);
  assert.strictEqual(p.ap, 8, "summon cost 2");
  // 召喚ターンは攻撃不可
  assert.strictEqual(E.legalAttacks(s, r.piece).length, 0);
  console.log("summon ok");
}

// 水辺には水棲・飛行以外入れない / 溶岩ダメージ（entry）
{
  const s = E.createGame("sea", "forest", 3);
  const p = s.players[0];
  p.ap = 10;
  p.hand = ["sea_lancer", "water", "lava"];
  const waterSpot = E.tileAt(s, 1, 0);
  let r = E.placeTerrain(s, 0, 1, 1, 0);
  assert(r.ok, r.reason);
  r = E.summon(s, 0, 0, 1, 0);
  assert(r.ok, "aquatic can summon on water: " + r.reason);
  assert.strictEqual(E.effectiveAtk(s, r.piece), 3, "sea race +1 atk on water");
  // 溶岩を置くと侵入ダメージ
  r = E.placeTerrain(s, 0, 0, 1, 0);
  assert(r.ok, r.reason);
  assert.strictEqual(E.tileAt(s, 1, 0).piece.hp, 2, "lava entry damage 2 (hp4->2)");
  console.log("terrain rules ok");
}

// AI対戦が最後まで進み、勝者が決まる（または上限ターンで止まる）
{
  const s = E.createGame("forest", "ember", 99);
  let turns = 0;
  while (s.winner === null && turns++ < 200) {
    E.aiTakeTurn(s, s.current);
  }
  assert(s.winner !== null, "game should finish within 200 turns, winner=" + s.winner);
  console.log("AI vs AI finished, winner side", s.winner, "in", turns, "half-turns");
}

console.log("ALL TESTS PASSED");
