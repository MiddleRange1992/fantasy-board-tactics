// ゲームエンジン（純粋ロジック。UIとNodeテストの両方から使う）
//
// 確定ルール（Notion企画より）:
// - 2D・真上視点のボード 8x4、交互ターン
// - 自分のターン開始時にAPが1増える（最大AP=自分のターン数、上限10）
// - 未使用APは持ち越せない（毎ターン全回復し、余りは消える）
// - 地形には種族ボーナスと、種族に依存しない地形効果がある
// - 移動・通行には制限がある
// - 駒と地形は共通のコスト枠（デッキ総コスト上限55・仮）
//
// 未決定事項のプロトタイプ実装（設計書に明記。設定で変更可能）:
// - 地形ダメージのタイミング: RULES.terrainDamageTiming（既定 "entry"）
// - 攻撃範囲・移動、撃破処理、効果の優先順位: 下記の暫定ルール

const RULES = {
  boardW: 8,
  boardH: 4,
  apCap: 10,
  deckCostCap: 55,
  leaderHp: 18,
  terrainDamageTiming: "entry", // "entry" | "end" | "both"（Notionでは未決定）
  lavaDamage: 2,
  poisonDamage: 1,
  poisonTurns: 2,
  startHand: 4,
};

let _data = null;
function setData(d) { _data = d; }
function data() {
  if (_data) return _data;
  if (typeof module !== "undefined" && module.exports) { _data = require("./data.js"); return _data; }
  _data = { RACES, PIECES, TERRAINS, DECKS, cardCost, deckTotalCost };
  return _data;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function createGame(deckA, deckB, seed = 1) {
  const { DECKS } = data();
  const rand = mulberry32(seed);
  const tiles = [];
  for (let y = 0; y < RULES.boardH; y++)
    for (let x = 0; x < RULES.boardW; x++)
      tiles.push({ x, y, terrain: "plain", piece: null });

  const mkPlayer = (deckId, side) => ({
    deckId, side,
    deck: shuffle(DECKS[deckId].cards, rand),
    hand: [], ap: 0, maxAp: 0, turnCount: 0, fatigue: 0,
    leader: { hp: RULES.leaderHp, maxHp: RULES.leaderHp },
  });
  const state = {
    tiles, players: [mkPlayer(deckA, 0), mkPlayer(deckB, 1)],
    current: 0, winner: null, log: [], rand,
  };
  // リーダーは盤面の駒として置く（移動不可・射程1・攻撃3）
  placeLeader(state, 0, 0, 1);
  placeLeader(state, 1, RULES.boardW - 1, 2);
  for (const p of state.players)
    for (let i = 0; i < RULES.startHand; i++) drawCard(state, p.side);
  startTurn(state, 0);
  return state;
}

function tileAt(state, x, y) {
  if (x < 0 || y < 0 || x >= RULES.boardW || y >= RULES.boardH) return null;
  return state.tiles[y * RULES.boardW + x];
}

function placeLeader(state, side, x, y) {
  const t = tileAt(state, x, y);
  t.piece = {
    id: "leader" + side, pieceId: null, side, isLeader: true,
    name: side === 0 ? "青のリーダー" : "赤のリーダー",
    race: null, hp: RULES.leaderHp, maxHp: RULES.leaderHp,
    atk: 3, move: 1, range: 1, traits: [],
    x, y, movesLeft: 1, attacked: false, summonedThisTurn: false,
    poison: 0, shieldUsed: false,
  };
}

function drawCard(state, side) {
  const p = state.players[side];
  if (p.deck.length === 0) return null;
  const c = p.deck.pop();
  p.hand.push(c);
  return c;
}

function log(state, msg) { state.log.push(msg); }

function startTurn(state, side) {
  state.current = side;
  const p = state.players[side];
  p.turnCount += 1;
  p.maxAp = Math.min(p.turnCount, RULES.apCap);
  p.ap = p.maxAp; // 未使用分は持ち越さない（毎ターンこの値にリセット）
  // 効果の処理順（暫定）: AP回復 → 毒 → 地形回復 → ドロー
  for (const t of state.tiles) {
    const pc = t.piece;
    if (!pc || pc.side !== side) continue;
    pc.movesLeft = pc.move;
    pc.attacked = false;
    pc.summonedThisTurn = false;
    if (pc.poison > 0) {
      pc.poison -= 1;
      damagePiece(state, pc, RULES.poisonDamage, "毒");
      if (state.winner !== null) return;
    }
    if (pc.hp > 0 && terrainHeals(pc, t.terrain)) {
      pc.hp = Math.min(pc.maxHp, pc.hp + 1);
    }
  }
  const drawn = drawCard(state, side);
  if (!drawn) {
    // デッキ切れ（暫定ルール）: 引けないたびにリーダーが疲労ダメージを受ける
    p.fatigue += 1;
    const leader = state.tiles.find((t) => t.piece && t.piece.isLeader && t.piece.side === side).piece;
    damagePiece(state, leader, p.fatigue, "疲労");
    if (state.winner !== null) return;
  }
  log(state, (side === 0 ? "青" : "赤") + "のターン" + p.turnCount + "（AP " + p.ap + "）");
}

function terrainHeals(piece, terrainId) {
  if (piece.race === "elf" && terrainId === "forest") return true;
  if (piece.race === "sea" && terrainId === "water") return true;
  return false;
}

function endTurn(state) {
  if (state.winner !== null) return;
  const side = state.current;
  if (RULES.terrainDamageTiming === "end" || RULES.terrainDamageTiming === "both") {
    for (const t of state.tiles) {
      const pc = t.piece;
      if (pc && pc.side === side && t.terrain === "lava") applyLava(state, pc);
    }
    if (state.winner !== null) return;
  }
  startTurn(state, 1 - side);
}

function applyLava(state, piece) {
  if (piece.traits.includes("lavaImmune") || piece.traits.includes("flying")) return;
  damagePiece(state, piece, RULES.lavaDamage, "溶岩");
}

function raceAtkBonus(piece, terrainId) {
  const { RACES } = data();
  if (!piece.race) return 0;
  let b = 0;
  if (RACES[piece.race].homeTerrain.includes(terrainId)) b += 1;
  if (terrainId === "swamp" && piece.race !== "undead") b -= 1;
  return b;
}

function effectiveAtk(state, piece) {
  const t = tileAt(state, piece.x, piece.y);
  return Math.max(0, piece.atk + raceAtkBonus(piece, t.terrain));
}
function effectiveRange(state, piece) {
  const t = tileAt(state, piece.x, piece.y);
  return piece.range + (t.terrain === "ruins" ? 1 : 0);
}
function defenseBonus(state, piece) {
  const { TERRAINS } = data();
  const t = tileAt(state, piece.x, piece.y);
  return TERRAINS[t.terrain].defBonus;
}

function damagePiece(state, piece, raw, source) {
  if (piece.hp <= 0) return;
  let dmg = raw;
  if (piece.traits.includes("shield") && !piece.shieldUsed) {
    piece.shieldUsed = true;
    log(state, piece.name + "は聖盾で" + source + "を防いだ");
    return;
  }
  piece.hp -= dmg;
  log(state, piece.name + "に" + dmg + "ダメージ（" + source + "）残りHP" + Math.max(0, piece.hp));
  if (piece.hp <= 0) killPiece(state, piece);
}

function killPiece(state, piece) {
  const t = tileAt(state, piece.x, piece.y);
  if (t && t.piece === piece) t.piece = null;
  log(state, piece.name + "は倒れた");
  if (piece.isLeader) {
    state.winner = 1 - piece.side;
    log(state, (state.winner === 0 ? "青" : "赤") + "の勝利！");
  }
}

function canEnter(piece, terrainId) {
  const { TERRAINS } = data();
  if (piece.traits.includes("flying")) return true;
  if (terrainId === "water") return piece.traits.includes("aquatic");
  return TERRAINS[terrainId].moveCost !== null;
}
function enterCost(piece, terrainId) {
  const { TERRAINS } = data();
  if (piece.traits.includes("flying")) return 1;
  return TERRAINS[terrainId].moveCost;
}

function summonZone(side) {
  return side === 0 ? [0, 1] : [RULES.boardW - 2, RULES.boardW - 1];
}

function legalSummons(state, side, cardId) {
  const out = [];
  for (const t of state.tiles) {
    if (!summonZone(side).includes(t.x) || t.piece) continue;
    const { PIECES } = data();
    const probe = { traits: PIECES[cardId].traits };
    if (canEnter(probe, t.terrain)) out.push(t);
  }
  return out;
}

function summon(state, side, handIndex, x, y) {
  const { PIECES, cardCost } = data();
  const p = state.players[side];
  const cardId = p.hand[handIndex];
  if (!cardId || !PIECES[cardId]) return { ok: false, reason: "駒カードではありません" };
  const cost = cardCost(cardId);
  if (p.ap < cost) return { ok: false, reason: "AP不足" };
  const t = tileAt(state, x, y);
  if (!t || t.piece) return { ok: false, reason: "そのマスには召喚できません" };
  if (!legalSummons(state, side, cardId).includes(t)) return { ok: false, reason: "召喚エリア外か、進入できない地形です" };
  p.ap -= cost;
  p.hand.splice(handIndex, 1);
  const def = PIECES[cardId];
  const piece = {
    id: cardId + "_" + Math.floor(state.rand() * 1e9), pieceId: cardId, side, isLeader: false,
    name: def.name, race: def.race, hp: def.hp, maxHp: def.hp,
    atk: def.atk, move: def.move, range: def.range, traits: def.traits.slice(),
    x, y, movesLeft: def.traits.includes("haste") ? def.move : 0,
    attacked: !def.traits.includes("haste"), summonedThisTurn: true,
    poison: 0, shieldUsed: false,
  };
  t.piece = piece;
  log(state, (side === 0 ? "青" : "赤") + "が" + def.name + "を召喚");
  if (t.terrain === "lava" && (RULES.terrainDamageTiming === "entry" || RULES.terrainDamageTiming === "both"))
    applyLava(state, piece);
  return { ok: true, piece };
}

function placeTerrain(state, side, handIndex, x, y) {
  const { TERRAINS, cardCost } = data();
  const p = state.players[side];
  const cardId = p.hand[handIndex];
  if (!cardId || !TERRAINS[cardId] || cardId === "plain") return { ok: false, reason: "地形カードではありません" };
  const cost = cardCost(cardId);
  if (p.ap < cost) return { ok: false, reason: "AP不足" };
  const t = tileAt(state, x, y);
  if (!t) return { ok: false, reason: "盤面外です" };
  if (t.piece && t.piece.isLeader) return { ok: false, reason: "リーダーのマスには置けません" };
  if (t.piece && !canEnter(t.piece, cardId)) return { ok: false, reason: "その駒はこの地形に立てません" };
  p.ap -= cost;
  p.hand.splice(handIndex, 1);
  t.terrain = cardId;
  log(state, (side === 0 ? "青" : "赤") + "が" + TERRAINS[cardId].name + "を配置");
  if (t.piece && cardId === "lava" && (RULES.terrainDamageTiming === "entry" || RULES.terrainDamageTiming === "both"))
    applyLava(state, t.piece);
  return { ok: true };
}

function legalMoves(state, piece) {
  const out = [];
  if (piece.movesLeft <= 0) return out;
  const p = state.players[piece.side];
  for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const t = tileAt(state, piece.x + dx, piece.y + dy);
    if (!t || t.piece) continue;
    if (!canEnter(piece, t.terrain)) continue;
    if (p.ap < enterCost(piece, t.terrain)) continue;
    out.push(t);
  }
  return out;
}

function movePiece(state, piece, x, y) {
  const t = tileAt(state, x, y);
  if (!t || !legalMoves(state, piece).includes(t)) return { ok: false, reason: "移動できません" };
  const p = state.players[piece.side];
  p.ap -= enterCost(piece, t.terrain);
  piece.movesLeft -= 1;
  tileAt(state, piece.x, piece.y).piece = null;
  piece.x = x; piece.y = y; t.piece = piece;
  if (t.terrain === "lava" && (RULES.terrainDamageTiming === "entry" || RULES.terrainDamageTiming === "both"))
    applyLava(state, piece);
  return { ok: true };
}

function legalAttacks(state, piece) {
  const out = [];
  if (piece.attacked) return out;
  const p = state.players[piece.side];
  if (p.ap < 1) return out;
  const range = effectiveRange(state, piece);
  for (const t of state.tiles) {
    if (!t.piece || t.piece.side === piece.side) continue;
    const dist = Math.abs(t.x - piece.x) + Math.abs(t.y - piece.y);
    if (dist <= range) out.push(t.piece);
  }
  return out;
}

function attack(state, piece, target) {
  if (!legalAttacks(state, piece).includes(target)) return { ok: false, reason: "攻撃できません" };
  const p = state.players[piece.side];
  p.ap -= 1;
  piece.attacked = true;
  const dmg = Math.max(1, effectiveAtk(state, piece) - defenseBonus(state, target));
  log(state, piece.name + "が" + target.name + "を攻撃");
  damagePiece(state, target, dmg, "攻撃");
  if (target.hp > 0 && piece.traits.includes("poison")) {
    target.poison = RULES.poisonTurns;
    log(state, target.name + "は毒を受けた");
  }
  return { ok: true };
}

// --- 簡易AI（対戦相手） ---
function aiTakeTurn(state, side) {
  const { PIECES, TERRAINS, cardCost } = data();
  const p = state.players[side];
  let guard = 0;
  while (state.winner === null && guard++ < 60) {
    // 1) 攻撃できる駒は攻撃する（倒せる相手 > リーダー > HPの低い相手）
    let acted = false;
    for (const t of state.tiles) {
      const pc = t.piece;
      if (!pc || pc.side !== side) continue;
      const targets = legalAttacks(state, pc);
      if (!targets.length) continue;
      targets.sort((a, b) => {
        const score = (x) => (x.hp <= effectiveAtk(state, pc) ? 0 : x.isLeader ? 1 : 2) * 100 + x.hp;
        return score(a) - score(b);
      });
      attack(state, pc, targets[0]);
      acted = true;
      if (state.winner !== null) return;
    }
    if (acted) continue;
    // 2) 召喚できる中で一番コストの高い駒を出す
    let best = -1, bestCost = -1;
    p.hand.forEach((c, i) => {
      if (PIECES[c] && cardCost(c) <= p.ap && cardCost(c) > bestCost && legalSummons(state, side, c).length) {
        best = i; bestCost = cardCost(c);
      }
    });
    if (best >= 0) {
      const spots = legalSummons(state, side, p.hand[best]);
      spots.sort((a, b) => (side === 0 ? b.x - a.x : a.x - b.x));
      summon(state, side, best, spots[0].x, spots[0].y);
      continue;
    }
    // 3) たまに地形を置く（自軍の駒がいる平原マス）
    const tIdx = p.hand.findIndex((c) => TERRAINS[c] && c !== "plain" && cardCost(c) <= p.ap);
    if (tIdx >= 0 && p.ap >= 3) {
      const mine = state.tiles.find((t) => t.piece && t.piece.side === side && !t.piece.isLeader && t.terrain === "plain" && canEnter(t.piece, p.hand[tIdx]));
      if (mine) { placeTerrain(state, side, tIdx, mine.x, mine.y); continue; }
    }
    // 4) 敵リーダーへ近づく移動
    let moved = false;
    for (const t of state.tiles) {
      const pc = t.piece;
      if (!pc || pc.side !== side) continue;
      const moves = legalMoves(state, pc);
      if (!moves.length) continue;
      const enemyLeader = state.tiles.find((x) => x.piece && x.piece.isLeader && x.piece.side !== side).piece;
      moves.sort((a, b) =>
        (Math.abs(a.x - enemyLeader.x) + Math.abs(a.y - enemyLeader.y)) -
        (Math.abs(b.x - enemyLeader.x) + Math.abs(b.y - enemyLeader.y)));
      const before = Math.abs(pc.x - enemyLeader.x) + Math.abs(pc.y - enemyLeader.y);
      const after = Math.abs(moves[0].x - enemyLeader.x) + Math.abs(moves[0].y - enemyLeader.y);
      if (after < before || legalAttacks(state, pc).length === 0) {
        movePiece(state, pc, moves[0].x, moves[0].y);
        moved = true;
        if (state.winner !== null) return;
        break;
      }
    }
    if (!moved) break;
  }
  endTurn(state);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    RULES, setData, createGame, tileAt, startTurn, endTurn, summon, placeTerrain,
    legalSummons, legalMoves, movePiece, legalAttacks, attack, aiTakeTurn,
    effectiveAtk, effectiveRange, defenseBonus, canEnter, enterCost,
  };
}
