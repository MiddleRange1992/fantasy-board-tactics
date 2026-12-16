// ゲームエンジン（純粋ロジック。UIとNodeテストの両方から使う）
//
// 確定ルール（Notion企画より）:
// - 2D・真上視点、交互ターン
// - 自分のターン開始時にAPが1増える（最大AP=自分のターン数、上限10）
// - 未使用APは持ち越せない（毎ターン全回復し、余りは消える）
// - 地形には種族ボーナスと、種族に依存しない地形効果がある
// - 移動・通行には制限がある
// - 駒と地形は共通のコスト枠（デッキ総コスト上限55・仮）
// - 2026-12-16更新: 各プレイヤーは事前に自分専用の8×4ボードを構築し、
//   対戦開始時に両者のボードを接続して8×8の盤面にする
// - 2026-12-16更新: デッキの5体の駒は対戦開始時点で盤面に配置済み（召喚方式ではない）
// - 2026-12-16更新: 画面は縦向きレイアウト（自分のボードが手前、相手が奥）
//
// 決定事項（2026-12-16、バランス検証を踏まえて決定）:
// - 地形ダメージのタイミング: 「ターン終了時」（RULES.terrainDamageTiming = "end"）
// - 席バランス補償: 先手は初ターンAP2で開始する（初ターンのみ+1）
//
// 未決定事項のプロトタイプ実装（設計書に明記）:
// - 5体の初期配置の詳細: 自陣8×4の任意のマスに配置可能とした
// - 勝利条件: 相手の駒を全滅させる。30ラウンド経過時は残りHP合計で判定

const RULES = {
  boardW: 8,
  boardH: 8,
  homeRows: 4, // 各プレイヤーの8×4ボード
  apCap: 10,
  deckCostCap: 55,
  piecesPerDeck: 5,
  roundLimit: 30,
  firstTurnApBonus: 1, // 先手の初ターンのみAP+1（席バランス補償）
  terrainDamageTiming: "end", // "entry" | "end" | "both"（2026-12-16に「end」で決定）
  lavaDamage: 2,
  poisonDamage: 1,
  poisonTurns: 2,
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

// 自陣の行: side0 は下半分（y=4..7、手前）、side1 は上半分（y=0..3、奥）
function homeRows(side) {
  return side === 0 ? [4, 5, 6, 7] : [0, 1, 2, 3];
}
function frontRow(side) { return side === 0 ? 4 : 3; }

function createSetup(deckA, deckB, seed = 1) {
  const { DECKS } = data();
  const rand = mulberry32(seed);
  const tiles = [];
  for (let y = 0; y < RULES.boardH; y++)
    for (let x = 0; x < RULES.boardW; x++)
      tiles.push({ x, y, terrain: "plain", piece: null });

  const mkPlayer = (deckId, side) => {
    const terrainStock = {};
    for (const t of DECKS[deckId].terrains) terrainStock[t] = (terrainStock[t] || 0) + 1;
    return {
      deckId, side, ap: 0, maxAp: 0, turnCount: 0,
      terrainStock,
      pieceStock: DECKS[deckId].pieces.slice(),
    };
  };
  return {
    tiles,
    players: [mkPlayer(deckA, 0), mkPlayer(deckB, 1)],
    phase: "build", // build -> battle -> finished
    current: 0, winner: null, log: [], rand,
  };
}

function tileAt(state, x, y) {
  if (x < 0 || y < 0 || x >= RULES.boardW || y >= RULES.boardH) return null;
  return state.tiles[y * RULES.boardW + x];
}
function log(state, msg) { state.log.push(msg); }
function sideName(side) { return side === 0 ? "青" : "赤"; }

// --- ボード構築フェーズ ---
function setTerrain(state, side, x, y, terrainId) {
  if (state.phase !== "build") return { ok: false, reason: "構築フェーズではありません" };
  const t = tileAt(state, x, y);
  if (!t || !homeRows(side).includes(y)) return { ok: false, reason: "自分の8×4ボード内に置いてください" };
  const p = state.players[side];
  if (terrainId !== "plain" && !(p.terrainStock[terrainId] > 0)) return { ok: false, reason: "その地形カードは残っていません" };
  if (t.piece && !canEnter(t.piece, terrainId)) return { ok: false, reason: "その駒はこの地形に立てません" };
  if (t.terrain !== "plain") p.terrainStock[t.terrain] = (p.terrainStock[t.terrain] || 0) + 1;
  if (terrainId !== "plain") p.terrainStock[terrainId] -= 1;
  t.terrain = terrainId;
  return { ok: true };
}

function placePiece(state, side, pieceId, x, y) {
  const { PIECES } = data();
  if (state.phase !== "build") return { ok: false, reason: "構築フェーズではありません" };
  const p = state.players[side];
  const idx = p.pieceStock.indexOf(pieceId);
  if (idx < 0) return { ok: false, reason: "その駒は配置済みです" };
  const t = tileAt(state, x, y);
  if (!t || !homeRows(side).includes(y)) return { ok: false, reason: "自分の8×4ボード内に配置してください" };
  if (t.piece) return { ok: false, reason: "そのマスには配置できません" };
  const def = PIECES[pieceId];
  if (!canEnter({ traits: def.traits }, t.terrain)) return { ok: false, reason: "進入できない地形です" };
  p.pieceStock.splice(idx, 1);
  const piece = {
    id: pieceId + "_" + side + "_" + Math.floor(state.rand() * 1e9),
    pieceId, side, name: def.name, race: def.race,
    hp: def.hp, maxHp: def.hp, atk: def.atk, move: def.move, range: def.range,
    traits: def.traits.slice(), x, y,
    movesLeft: def.move, attacked: false, poison: 0, shieldUsed: false,
  };
  t.piece = piece;
  return { ok: true, piece };
}

function removePiece(state, side, x, y) {
  if (state.phase !== "build") return { ok: false, reason: "構築フェーズではありません" };
  const t = tileAt(state, x, y);
  if (!t || !t.piece || t.piece.side !== side) return { ok: false, reason: "自分の駒ではありません" };
  state.players[side].pieceStock.push(t.piece.pieceId);
  t.piece = null;
  return { ok: true };
}

function placedCount(state, side) {
  return state.tiles.filter((t) => t.piece && t.piece.side === side).length;
}

// おまかせ配置（AIと「おまかせ」ボタン用）
function autoBuild(state, side) {
  const { PIECES, RACES } = data();
  const p = state.players[side];
  const front = side === 0 ? 5 : 2; // 前線の1列後ろ（接続直後の即時接触を避ける）
  const back = side === 0 ? 6 : 1;
  const pieces = p.pieceStock.slice();
  // 射程の長い駒は後方、近接は前方
  const melee = pieces.filter((id) => PIECES[id].range <= 1);
  const ranged = pieces.filter((id) => PIECES[id].range > 1);
  const frontXs = [1, 3, 4, 6, 2];
  const backXs = [2, 5, 1, 6, 3];
  const placements = [];
  melee.forEach((id, i) => placements.push({ id, x: frontXs[i % frontXs.length], y: front }));
  ranged.forEach((id, i) => placements.push({ id, x: backXs[i % backXs.length], y: back }));
  // 駒の下に得意地形を置く
  for (const pl of placements) {
    const home = RACES[PIECES[pl.id].race].homeTerrain;
    for (const h of home) {
      if (p.terrainStock[h] > 0) { setTerrain(state, side, pl.x, pl.y, h); break; }
    }
  }
  // 残りの地形は前線付近へ
  const rows = homeRows(side);
  for (const t of state.tiles) {
    if (!rows.includes(t.y) || t.terrain !== "plain") continue;
    const avail = Object.keys(p.terrainStock).find((k) => p.terrainStock[k] > 0);
    if (!avail) break;
    if (Math.abs(t.y - front) <= 1) setTerrain(state, side, t.x, t.y, avail);
  }
  for (const pl of placements) {
    let r = placePiece(state, side, pl.id, pl.x, pl.y);
    if (!r.ok) {
      // 置けなければ空いている自陣マスを探す
      outer: for (const y of rows) for (let x = 0; x < RULES.boardW; x++) {
        if (placePiece(state, side, pl.id, x, y).ok) break outer;
      }
    }
  }
}

function startBattle(state) {
  if (placedCount(state, 0) !== RULES.piecesPerDeck || placedCount(state, 1) !== RULES.piecesPerDeck)
    return { ok: false, reason: "両者とも5体の配置が必要です" };
  state.phase = "battle";
  log(state, "両者のボードを接続し、8×8の盤面で対戦開始");
  startTurn(state, 0);
  return { ok: true };
}

// --- 対戦フェーズ ---
function startTurn(state, side) {
  state.current = side;
  const p = state.players[side];
  p.turnCount += 1;
  p.maxAp = Math.min(p.turnCount, RULES.apCap);
  // 席バランス補償: 先手の初ターンのみAP+1（AP2で開始）
  if (side === 0 && p.turnCount === 1) p.maxAp = Math.min(p.maxAp + RULES.firstTurnApBonus, RULES.apCap);
  p.ap = p.maxAp; // 未使用分は持ち越さない
  // 効果の処理順（暫定）: AP回復 → 毒 → 地形回復
  for (const t of state.tiles) {
    const pc = t.piece;
    if (!pc || pc.side !== side) continue;
    pc.movesLeft = pc.move;
    pc.attacked = false;
    if (pc.poison > 0) {
      pc.poison -= 1;
      damagePiece(state, pc, RULES.poisonDamage, "毒");
      if (state.winner !== null) return;
    }
    if (pc.hp > 0 && terrainHeals(pc, t.terrain)) pc.hp = Math.min(pc.maxHp, pc.hp + 1);
  }
  log(state, sideName(side) + "のターン" + p.turnCount + "（AP " + p.ap + "）");
}

function terrainHeals(piece, terrainId) {
  if (piece.race === "elf" && terrainId === "forest") return true;
  if (piece.race === "sea" && terrainId === "water") return true;
  return false;
}

function endTurn(state) {
  if (state.phase !== "battle" || state.winner !== null) return;
  const side = state.current;
  if (RULES.terrainDamageTiming === "end" || RULES.terrainDamageTiming === "both") {
    for (const t of state.tiles) {
      const pc = t.piece;
      if (pc && pc.side === side && t.terrain === "lava") applyLava(state, pc);
    }
    if (state.winner !== null) return;
  }
  // ラウンド上限（暫定）: 後手の30ターン目終了で残りHP合計を比較
  if (side === 1 && state.players[1].turnCount >= RULES.roundLimit) {
    const hp = [0, 1].map((s) => state.tiles.reduce((sum, t) => sum + (t.piece && t.piece.side === s ? t.piece.hp : 0), 0));
    state.winner = hp[0] === hp[1] ? "draw" : hp[0] > hp[1] ? 0 : 1;
    state.phase = "finished";
    log(state, "ラウンド上限到達。残りHP 青" + hp[0] + " / 赤" + hp[1] + " → " + (state.winner === "draw" ? "引き分け" : sideName(state.winner) + "の勝利"));
    return;
  }
  startTurn(state, 1 - side);
}

function applyLava(state, piece) {
  if (piece.traits.includes("lavaImmune") || piece.traits.includes("flying")) return;
  damagePiece(state, piece, RULES.lavaDamage, "溶岩");
}

function raceAtkBonus(piece, terrainId) {
  const { RACES } = data();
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
  return TERRAINS[tileAt(state, piece.x, piece.y).terrain].defBonus;
}

function damagePiece(state, piece, raw, source) {
  if (piece.hp <= 0) return;
  if (piece.traits.includes("shield") && !piece.shieldUsed) {
    piece.shieldUsed = true;
    log(state, piece.name + "は聖盾で" + source + "を防いだ");
    return;
  }
  piece.hp -= raw;
  log(state, piece.name + "に" + raw + "ダメージ（" + source + "）残りHP" + Math.max(0, piece.hp));
  if (piece.hp <= 0) killPiece(state, piece);
}

function killPiece(state, piece) {
  const t = tileAt(state, piece.x, piece.y);
  if (t && t.piece === piece) t.piece = null;
  log(state, piece.name + "は倒れた");
  if (state.phase === "battle" && placedCount(state, piece.side) === 0) {
    state.winner = 1 - piece.side;
    state.phase = "finished";
    log(state, sideName(state.winner) + "の勝利！");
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

function legalMoves(state, piece) {
  const out = [];
  if (state.phase !== "battle" || piece.movesLeft <= 0) return out;
  const p = state.players[piece.side];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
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
  if (state.phase !== "battle" || piece.attacked) return out;
  if (state.players[piece.side].ap < 1) return out;
  const range = effectiveRange(state, piece);
  for (const t of state.tiles) {
    if (!t.piece || t.piece.side === piece.side) continue;
    if (Math.abs(t.x - piece.x) + Math.abs(t.y - piece.y) <= range) out.push(t.piece);
  }
  return out;
}

function attack(state, piece, target) {
  if (!legalAttacks(state, piece).includes(target)) return { ok: false, reason: "攻撃できません" };
  state.players[piece.side].ap -= 1;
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

// --- 簡易AI ---
function aiTakeTurn(state, side) {
  let guard = 0;
  while (state.winner === null && state.phase === "battle" && guard++ < 80) {
    let acted = false;
    for (const t of state.tiles) {
      const pc = t.piece;
      if (!pc || pc.side !== side) continue;
      const targets = legalAttacks(state, pc);
      if (!targets.length) continue;
      targets.sort((a, b) => {
        const score = (x) => (x.hp <= effectiveAtk(state, pc) ? 0 : 1) * 100 + x.hp;
        return score(a) - score(b);
      });
      attack(state, pc, targets[0]);
      acted = true;
      if (state.winner !== null) return;
    }
    if (acted) continue;
    let moved = false;
    for (const t of state.tiles) {
      const pc = t.piece;
      if (!pc || pc.side !== side) continue;
      const moves = legalMoves(state, pc);
      if (!moves.length) continue;
      const enemies = state.tiles.filter((x) => x.piece && x.piece.side !== side).map((x) => x.piece);
      if (!enemies.length) break;
      const distToNearest = (x, y) => Math.min(...enemies.map((e) => Math.abs(x - e.x) + Math.abs(y - e.y)));
      moves.sort((a, b) => distToNearest(a.x, a.y) - distToNearest(b.x, b.y));
      if (distToNearest(moves[0].x, moves[0].y) < distToNearest(pc.x, pc.y)) {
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
    RULES, setData, createSetup, tileAt, homeRows, frontRow,
    setTerrain, placePiece, removePiece, placedCount, autoBuild, startBattle,
    startTurn, endTurn, legalMoves, movePiece, legalAttacks, attack, aiTakeTurn,
    effectiveAtk, effectiveRange, defenseBonus, canEnter, enterCost,
  };
}
