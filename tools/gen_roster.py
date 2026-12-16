#!/usr/bin/env python3
"""暫定ロスター（種族20・駒40・地形24）を data/roster.json に生成する。

Notion企画の数量は「初期案の数量（暫定）」であり最終決定ではない。
プロトタイプで実装済みの駒・地形には implemented: true を付ける。
"""
import json
from pathlib import Path

RACES = [
    ("elf", "エルフ", ["forest"], "森の民。森で強化"),
    ("dwarf", "ドワーフ", ["mountain"], "山の民。山で強化"),
    ("human", "人間", [], "バランス型"),
    ("orc", "オーク", [], "攻撃特化"),
    ("fairy", "妖精", ["forest"], "飛行と森"),
    ("beast", "獣人", ["forest", "plain"], "移動力が高い"),
    ("dragon", "竜人", ["mountain", "lava"], "高コスト高性能"),
    ("sea", "海人", ["water"], "水棲"),
    ("undead", "亡霊", ["swamp"], "毒と沼"),
    ("ember", "炎魔", ["lava"], "溶岩無効"),
    ("angel", "天使", ["ruins"], "回復と聖盾"),
    ("goblin", "ゴブリン", ["swamp", "cave"], "低コストで数を出す"),
    ("treant", "樹人", ["forest"], "高HP・低移動"),
    ("frost", "氷魔", ["snow"], "雪原で強化"),
    ("thunder", "雷獣", ["plain"], "速攻"),
    ("sand", "砂漠民", ["desert"], "砂漠で強化"),
    ("shadow", "影人", ["swamp", "ruins"], "射程と毒"),
    ("mech", "機械人", ["ruins"], "防御が高い"),
    ("star", "星詠み", ["ruins"], "射程が長い"),
    ("spirit", "精霊", ["water", "forest"], "飛行と回復"),
]

PIECE_NAMES = {
    "elf": ["森の射手", "樹霊の守護者"],
    "dwarf": ["鉱山戦士", "大砲鍛冶"],
    "human": ["剣士", "騎士"],
    "orc": ["斧兵", "狂戦士"],
    "fairy": ["花の妖精", "夢の女王"],
    "beast": ["狼の狩人", "熊の戦士"],
    "dragon": ["竜の若子", "古竜の騎士"],
    "sea": ["潮の槍兵", "深海の魔女"],
    "undead": ["骸骨兵", "幽霊"],
    "ember": ["火炎術士", "熔岩ゴーレム"],
    "angel": ["白翼の侍者", "大天使"],
    "goblin": ["ゴブリン斥候", "ゴブリン爆弾兵"],
    "treant": ["若木の番人", "古木の巨人"],
    "frost": ["氷の射手", "吹雪の女王"],
    "thunder": ["雷の子狼", "嵐の獣王"],
    "sand": ["砂の旅人", "オアシスの守護者"],
    "shadow": ["影の刺客", "闇の術師"],
    "mech": ["鉄の歩兵", "要塞ゴーレム"],
    "star": ["星読みの徒", "天文術師"],
    "spirit": ["風の精霊", "大精霊"],
}

IMPLEMENTED_PIECES = {
    "elf_archer", "elf_guardian", "dwarf_miner", "dwarf_cannon",
    "human_sword", "human_knight", "orc_axeman", "orc_berserk",
    "sea_lancer", "sea_witch", "ember_mage", "ember_golem",
    "fairy_sprite", "fairy_queen", "undead_bone", "undead_ghost",
}
PIECE_IDS = {
    "elf": ["elf_archer", "elf_guardian"], "dwarf": ["dwarf_miner", "dwarf_cannon"],
    "human": ["human_sword", "human_knight"], "orc": ["orc_axeman", "orc_berserk"],
    "fairy": ["fairy_sprite", "fairy_queen"], "sea": ["sea_lancer", "sea_witch"],
    "undead": ["undead_bone", "undead_ghost"], "ember": ["ember_mage", "ember_golem"],
}

TERRAINS = [
    ("plain", "平原", "効果なし", True),
    ("forest", "森", "防御+1。森の種族は攻撃+1", True),
    ("mountain", "山", "防御+1、進入AP2", True),
    ("water", "水辺", "水棲・飛行のみ進入可", True),
    ("lava", "溶岩", "地形ダメージ（タイミング未決定）", True),
    ("swamp", "沼", "進入AP2、攻撃-1", True),
    ("ruins", "遺跡", "射程+1", True),
    ("snow", "雪原", "進入AP2", True),
    ("desert", "砂漠", "進入AP2、砂漠民は攻撃+1", False),
    ("cave", "洞窟", "防御+1、飛行は進入不可", False),
    ("bridge", "橋", "水辺の上に置くと全種族が渡れる", False),
    ("fort", "砦", "防御+2、進入AP2", False),
    ("shrine", "祠", "ターン開始時HP1回復", False),
    ("volcano", "火山", "溶岩の強化版。ダメージ3", False),
    ("glacier", "氷河", "進入AP2、氷魔は攻撃+1", False),
    ("jungle", "密林", "防御+1、進入AP2", False),
    ("oasis", "オアシス", "砂漠民・精霊はHP回復", False),
    ("graveyard", "墓地", "亡霊は攻撃+1", False),
    ("crystal", "水晶洞", "射程+1、星詠みは攻撃+1", False),
    ("storm", "嵐の丘", "雷獣は攻撃+1", False),
    ("grove", "聖なる森", "森の強化版。防御+1と回復", False),
    ("abyss", "深淵", "進入不可（飛行のみ可）", False),
    ("market", "市場", "ターン開始時AP+1（上限内）", False),
    ("tower", "塔", "射程+2、防御+1", False),
]

def main():
    races = [{"id": rid, "name": name, "homeTerrain": home, "theme": theme}
             for rid, name, home, theme in RACES]
    pieces = []
    for rid, name, home, theme in RACES:
        for i, pname in enumerate(PIECE_NAMES[rid]):
            pid = PIECE_IDS.get(rid, [f"{rid}_a", f"{rid}_b"])[i]
            pieces.append({
                "id": pid, "name": pname, "race": rid,
                "tier": "上級" if i else "基本",
                "implemented": pid in IMPLEMENTED_PIECES,
            })
    terrains = [{"id": tid, "name": name, "effect": effect, "implemented": impl}
                for tid, name, effect, impl in TERRAINS]
    roster = {
        "note": "数量・内容はすべて暫定案（Notion企画の初期案に基づく）。implemented はプロトタイプ実装済み。",
        "races": races, "pieces": pieces, "terrains": terrains,
    }
    out = Path(__file__).resolve().parent.parent / "data" / "roster.json"
    out.write_text(json.dumps(roster, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"races={len(races)} pieces={len(pieces)} terrains={len(terrains)} -> {out}")

if __name__ == "__main__":
    main()
