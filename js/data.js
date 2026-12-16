// ゲームデータ（プロトタイプ実装分）
// Notion企画「2Dボード＆カードゲーム企画」の確定ルールに基づく。
// 種族20・駒40・地形24の全ロスター案は data/roster.json を参照。
// ここでは遊べるプロトタイプ用に 8種族 / 16駒 / 8地形 を実装する。

const RACES = {
  elf:    { name: "エルフ",   mark: "森", color: "#57b06a", homeTerrain: ["forest"], desc: "森で攻撃+1、ターン開始時にHP1回復" },
  dwarf:  { name: "ドワーフ", mark: "山", color: "#c08a3e", homeTerrain: ["mountain"], desc: "山で攻撃+1" },
  human:  { name: "人間",     mark: "人", color: "#d9b45b", homeTerrain: [], desc: "バランス型。地形ボーナスなし" },
  orc:    { name: "オーク",   mark: "斧", color: "#9a5fb0", homeTerrain: [], desc: "攻撃力が高い" },
  sea:    { name: "海人",     mark: "海", color: "#4a90c2", homeTerrain: ["water"], desc: "水辺に入れる。水辺で攻撃+1" },
  ember:  { name: "炎魔",     mark: "炎", color: "#d1603d", homeTerrain: ["lava"], desc: "溶岩ダメージを受けない。溶岩で攻撃+1" },
  fairy:  { name: "妖精",     mark: "妖", color: "#e08bb8", homeTerrain: ["forest"], desc: "飛行。水辺・溶岩の上も移動できる" },
  undead: { name: "亡霊",     mark: "霊", color: "#8d99ae", homeTerrain: ["swamp"], desc: "沼で攻撃+1" },
};

// trait: flying=飛行(地形制限を無視), aquatic=水棲, lavaImmune=溶岩無効,
//        haste=速攻(召喚ターンに行動可), shield=聖盾(最初のダメージ無効), poison=毒付与
const PIECES = {
  elf_archer:   { name: "森の射手",       race: "elf",    cost: 2, hp: 3, atk: 2, move: 2, range: 2, traits: [] },
  elf_guardian: { name: "樹霊の守護者",   race: "elf",    cost: 4, hp: 6, atk: 3, move: 1, range: 1, traits: ["shield"] },
  dwarf_miner:  { name: "鉱山戦士",       race: "dwarf",  cost: 2, hp: 5, atk: 2, move: 1, range: 1, traits: [] },
  dwarf_cannon: { name: "大砲鍛冶",       race: "dwarf",  cost: 5, hp: 6, atk: 4, move: 1, range: 2, traits: [] },
  human_sword:  { name: "剣士",           race: "human",  cost: 2, hp: 4, atk: 3, move: 2, range: 1, traits: [] },
  human_knight: { name: "騎士",           race: "human",  cost: 4, hp: 6, atk: 4, move: 3, range: 1, traits: ["haste"] },
  orc_axeman:   { name: "斧兵",           race: "orc",    cost: 2, hp: 4, atk: 3, move: 2, range: 1, traits: [] },
  orc_berserk:  { name: "狂戦士",         race: "orc",    cost: 4, hp: 5, atk: 5, move: 2, range: 1, traits: [] },
  sea_lancer:   { name: "潮の槍兵",       race: "sea",    cost: 2, hp: 4, atk: 2, move: 2, range: 1, traits: ["aquatic"] },
  sea_witch:    { name: "深海の魔女",     race: "sea",    cost: 4, hp: 4, atk: 3, move: 2, range: 2, traits: ["aquatic", "poison"] },
  ember_mage:   { name: "火炎術士",       race: "ember",  cost: 3, hp: 3, atk: 3, move: 1, range: 2, traits: ["lavaImmune"] },
  ember_golem:  { name: "熔岩ゴーレム",   race: "ember",  cost: 5, hp: 8, atk: 4, move: 1, range: 1, traits: ["lavaImmune"] },
  fairy_sprite: { name: "花の妖精",       race: "fairy",  cost: 1, hp: 2, atk: 1, move: 3, range: 1, traits: ["flying"] },
  fairy_queen:  { name: "夢の女王",       race: "fairy",  cost: 4, hp: 4, atk: 3, move: 2, range: 2, traits: ["flying"] },
  undead_bone:  { name: "骸骨兵",         race: "undead", cost: 1, hp: 3, atk: 2, move: 1, range: 1, traits: [] },
  undead_ghost: { name: "幽霊",           race: "undead", cost: 3, hp: 3, atk: 2, move: 2, range: 1, traits: ["flying", "poison"] },
};

// moveCost: そのマスへ入るのに必要なAP（null=通常は進入不可）
// defBonus: そのマスにいる駒が受けるダメージ軽減
const TERRAINS = {
  plain:    { name: "平原", glyph: "・", color: "#e8d9a8", cost: 0, moveCost: 1, defBonus: 0, desc: "効果なし" },
  forest:   { name: "森",   glyph: "木", color: "#7fb069", cost: 1, moveCost: 1, defBonus: 1, desc: "防御+1。エルフ・妖精は攻撃+1、エルフはターン開始時HP1回復" },
  mountain: { name: "山",   glyph: "山", color: "#b08968", cost: 2, moveCost: 2, defBonus: 1, desc: "防御+1、進入AP2。ドワーフは攻撃+1" },
  water:    { name: "水辺", glyph: "水", color: "#6fb3d9", cost: 1, moveCost: null, defBonus: 0, desc: "水棲・飛行のみ進入可。海人は攻撃+1、ターン開始時HP1回復" },
  lava:     { name: "溶岩", glyph: "溶", color: "#e07a4a", cost: 2, moveCost: 1, defBonus: 0, desc: "進入時に2ダメージ（タイミングは設定で変更可）。炎魔は無効・攻撃+1" },
  swamp:    { name: "沼",   glyph: "沼", color: "#8a9a5b", cost: 1, moveCost: 2, defBonus: 0, desc: "進入AP2、攻撃-1。亡霊は攻撃+1（相殺）" },
  ruins:    { name: "遺跡", glyph: "遺", color: "#c9b8a3", cost: 2, moveCost: 1, defBonus: 0, desc: "射程+1" },
  snow:     { name: "雪原", glyph: "雪", color: "#eef4f8", cost: 1, moveCost: 2, defBonus: 0, desc: "進入AP2" },
};

// サンプルデッキ4種（2026-12-16 Notion更新を反映）。
// 各デッキは「駒5体」と「ボード構築用の地形カード」で構成され、
// 駒と地形は共通のコスト枠（総コスト上限55・仮）で数える。
// 対戦開始時、5体の駒は最初から盤面上に配置されている（召喚方式ではない）。
const DECKS = {
  forest: {
    name: "森のエルフデッキ",
    pieces: ["elf_guardian", "elf_archer", "fairy_queen", "human_knight", "fairy_sprite"],
    terrains: ["forest", "forest", "forest", "forest", "forest", "forest", "ruins", "ruins"],
  },
  mountain: {
    name: "山のドワーフデッキ",
    pieces: ["dwarf_cannon", "dwarf_miner", "human_knight", "orc_berserk", "dwarf_miner"],
    terrains: ["mountain", "mountain", "mountain", "mountain", "ruins", "ruins", "forest", "forest"],
  },
  sea: {
    name: "海と亡霊デッキ",
    pieces: ["sea_witch", "sea_lancer", "undead_ghost", "fairy_queen", "undead_bone"],
    terrains: ["water", "water", "water", "water", "swamp", "swamp", "swamp", "ruins"],
  },
  ember: {
    name: "炎のオークデッキ",
    pieces: ["ember_golem", "ember_mage", "orc_berserk", "orc_axeman", "undead_ghost"],
    terrains: ["lava", "lava", "lava", "swamp", "swamp", "ruins", "mountain", "snow"],
  },
};

function cardCost(cardId) {
  if (PIECES[cardId]) return PIECES[cardId].cost;
  if (TERRAINS[cardId]) return TERRAINS[cardId].cost;
  throw new Error("unknown card: " + cardId);
}
function deckTotalCost(deckId) {
  const d = DECKS[deckId];
  return d.pieces.concat(d.terrains).reduce((s, c) => s + cardCost(c), 0);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { RACES, PIECES, TERRAINS, DECKS, cardCost, deckTotalCost };
}
