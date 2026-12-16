// UI（構築フェーズと対戦フェーズの描画・操作）
let state = null;
let mode = "ai";
let selectedDeck = "forest";
let buildSide = 0;          // 構築中のプレイヤー
let buildTool = null;       // {kind:"terrain", id} | {kind:"piece", id}
let selectedPiece = null;
let aiBusy = false;

const $ = (id) => document.getElementById(id);
// sideName は engine.js の関数を使う（同名の再宣言はスクリプト全体を止めるため定義しない）

function deckSummary(deckId) {
  const d = DECKS[deckId];
  const pieces = d.pieces.map((c) => PIECES[c].name).join("、");
  const counts = {};
  for (const c of d.terrains) counts[c] = (counts[c] || 0) + 1;
  const terrains = Object.entries(counts).map(([c, n]) => TERRAINS[c].name + "×" + n).join("、");
  return "駒: " + pieces + " ／ 地形: " + terrains;
}

function renderDeckChoices() {
  const box = $("deckChoices");
  box.innerHTML = "";
  for (const [id, deck] of Object.entries(DECKS)) {
    const b = document.createElement("button");
    b.className = "deck-card" + (id === selectedDeck ? " selected" : "");
    b.innerHTML = "<h3>" + deck.name + "</h3><p>総コスト " + deckTotalCost(id) + " / " + RULES.deckCostCap + "</p><p>" + deckSummary(id) + "</p>";
    b.onclick = () => { selectedDeck = id; renderDeckChoices(); };
    box.appendChild(b);
  }
}

function startBuild() {
  mode = document.querySelector('input[name="mode"]:checked').value;
  const deckIds = Object.keys(DECKS).filter((d) => d !== selectedDeck);
  const aiDeck = deckIds[Math.floor(Math.random() * deckIds.length)];
  state = createSetup(selectedDeck, mode === "ai" ? aiDeck : "ember", Date.now() % 100000);
  buildSide = 0;
  buildTool = null;
  $("setup").classList.add("hidden");
  $("winnerOverlay").classList.add("hidden");
  $("build").classList.remove("hidden");
  renderBuild();
}

// --- 構築フェーズ ---
function renderBuild() {
  const p = state.players[buildSide];
  $("buildTitle").textContent = sideName(buildSide) + "のボード構築（" + DECKS[p.deckId].name + "）";
  $("buildHelp").textContent = "地形カードと5体の駒を、自分の8×4ボードに配置してください。地形を選んでマスをクリック、駒を選んでマスをクリック。配置済みの駒をクリックすると取り除けます。";
  renderBuildBoard();
  renderPalettes();
  const placed = placedCount(state, buildSide);
  $("buildStatus").textContent = "配置済みの駒: " + placed + " / 5";
  $("battleStartBtn").disabled = placed !== 5;
  $("battleStartBtn").textContent = mode === "hotseat" && buildSide === 0 ? "赤の構築へ" : "対戦開始";
}

function buildRows() {
  // 前線（接続面）を上にして表示
  return buildSide === 0 ? [4, 5, 6, 7] : [3, 2, 1, 0];
}

function renderBuildBoard() {
  const board = $("buildBoard");
  board.innerHTML = "";
  for (const y of buildRows()) {
    for (let x = 0; x < RULES.boardW; x++) {
      const t = tileAt(state, x, y);
      const d = document.createElement("div");
      d.className = "tile";
      d.style.background = TERRAINS[t.terrain].color;
      d.title = TERRAINS[t.terrain].name + "：" + TERRAINS[t.terrain].desc;
      if (t.piece) d.appendChild(pieceEl(t.piece));
      else d.textContent = TERRAINS[t.terrain].glyph;
      d.onclick = () => onBuildTile(t);
      board.appendChild(d);
    }
  }
}

function renderPalettes() {
  const p = state.players[buildSide];
  const tp = $("terrainPalette");
  tp.innerHTML = "";
  const mkBtn = (label, active, onclick, disabled) => {
    const b = document.createElement("button");
    b.className = "pal-btn" + (active ? " selected" : "");
    b.textContent = label;
    b.disabled = !!disabled;
    b.onclick = onclick;
    return b;
  };
  tp.appendChild(mkBtn("平原（消す）", buildTool && buildTool.kind === "terrain" && buildTool.id === "plain",
    () => { buildTool = { kind: "terrain", id: "plain" }; renderBuild(); }));
  for (const [tid, n] of Object.entries(p.terrainStock)) {
    if (n <= 0) continue;
    tp.appendChild(mkBtn(TERRAINS[tid].name + "×" + n, buildTool && buildTool.kind === "terrain" && buildTool.id === tid,
      () => { buildTool = { kind: "terrain", id: tid }; renderBuild(); }));
  }
  const pp = $("piecePalette");
  pp.innerHTML = "";
  const stock = {};
  for (const id of p.pieceStock) stock[id] = (stock[id] || 0) + 1;
  for (const [pid, n] of Object.entries(stock)) {
    const d = PIECES[pid];
    pp.appendChild(mkBtn(d.name + "×" + n + "（HP" + d.hp + " 攻" + d.atk + " 移" + d.move + " 射" + d.range + "）",
      buildTool && buildTool.kind === "piece" && buildTool.id === pid,
      () => { buildTool = { kind: "piece", id: pid }; renderBuild(); }));
  }
  if (!Object.keys(stock).length) pp.innerHTML = "<p>全員配置済みです</p>";
}

function onBuildTile(t) {
  if (t.piece && t.piece.side === buildSide && (!buildTool || buildTool.kind !== "terrain")) {
    removePiece(state, buildSide, t.x, t.y);
    renderBuild();
    return;
  }
  if (!buildTool) return;
  const r = buildTool.kind === "terrain"
    ? setTerrain(state, buildSide, t.x, t.y, buildTool.id)
    : placePiece(state, buildSide, buildTool.id, t.x, t.y);
  if (!r.ok) { $("buildStatus").textContent = r.reason; return; }
  if (buildTool.kind === "piece" && !state.players[buildSide].pieceStock.includes(buildTool.id)) buildTool = null;
  renderBuild();
}

function onBattleStart() {
  if (mode === "hotseat" && buildSide === 0) {
    buildSide = 1;
    buildTool = null;
    renderBuild();
    return;
  }
  if (mode === "ai") autoBuild(state, 1);
  const r = startBattle(state);
  if (!r.ok) { $("buildStatus").textContent = r.reason; return; }
  $("build").classList.add("hidden");
  $("game").classList.remove("hidden");
  selectedPiece = null;
  render();
}

// --- 対戦フェーズ ---
function humanTurn() { return mode === "hotseat" || state.current === 0; }
function viewerSide() { return mode === "ai" ? 0 : state.current; }

function pieceEl(pc) {
  const pd = document.createElement("div");
  pd.className = "piece side" + pc.side;
  pd.innerHTML = "<span>" + RACES[pc.race].mark + "</span><span class='php'>HP" + Math.max(0, pc.hp) + "</span>" +
    (pc.poison > 0 ? "<span class='ptag'>毒</span>" : "");
  pd.title = pieceInfo(pc);
  return pd;
}

function pieceInfo(pc) {
  const t = tileAt(state, pc.x, pc.y);
  let s = pc.name + " HP" + Math.max(0, pc.hp) + "/" + pc.maxHp +
    " 攻撃" + effectiveAtk(state, pc) + " 射程" + effectiveRange(state, pc) +
    " 移動残り" + pc.movesLeft + " 地形:" + TERRAINS[t.terrain].name;
  s += "（" + RACES[pc.race].name + "：" + RACES[pc.race].desc + "）";
  if (pc.traits.length) s += " 特性:" + pc.traits.join(",");
  return s;
}

function renderStatus() {
  for (const side of [0, 1]) {
    const el = side === 0 ? $("statusBlue") : $("statusRed");
    const p = state.players[side];
    const alive = state.tiles.filter((t) => t.piece && t.piece.side === side);
    const hpSum = alive.reduce((s, t) => s + t.piece.hp, 0);
    const gems = "●".repeat(p.ap) + "○".repeat(Math.max(0, p.maxAp - p.ap));
    el.className = "player-status " + (side === 0 ? "blue" : "red") + (state.current === side ? " active" : "");
    el.innerHTML =
      "<b>" + sideName(side) + "</b>（" + DECKS[p.deckId].name + "） 残り駒 " + alive.length + "体 ／ HP合計 " + hpSum +
      '<br>AP <span class="ap-gems">' + gems + "</span> " + p.ap + "/" + p.maxAp;
  }
  $("turnBanner").textContent = state.winner !== null
    ? (state.winner === "draw" ? "引き分け" : sideName(state.winner) + "の勝利！")
    : sideName(state.current) + "のターン" + state.players[state.current].turnCount;
}

function renderBoard() {
  const board = $("board");
  board.innerHTML = "";
  const viewer = viewerSide();
  const ys = viewer === 0 ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];
  const xs = viewer === 0 ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];
  const moveSet = new Set(), atkSet = new Set();
  if (selectedPiece && humanTurn()) {
    for (const t of legalMoves(state, selectedPiece)) moveSet.add(t.x + "," + t.y);
    for (const pc of legalAttacks(state, selectedPiece)) atkSet.add(pc.x + "," + pc.y);
  }
  for (const y of ys) {
    for (const x of xs) {
      const t = tileAt(state, x, y);
      const d = document.createElement("div");
      d.className = "tile" + (y === 3 || y === 4 ? " center-line" : "");
      d.style.background = TERRAINS[t.terrain].color;
      d.title = TERRAINS[t.terrain].name + "：" + TERRAINS[t.terrain].desc;
      const key = x + "," + y;
      if (moveSet.has(key)) d.classList.add("hl-move");
      if (atkSet.has(key)) d.classList.add("hl-attack");
      if (selectedPiece && selectedPiece.x === x && selectedPiece.y === y) d.classList.add("selected");
      if (t.piece) d.appendChild(pieceEl(t.piece));
      else d.textContent = TERRAINS[t.terrain].glyph;
      d.onclick = () => onTileClick(t);
      board.appendChild(d);
    }
  }
}

function updateInfo() {
  const info = $("selectedInfo");
  if (state.winner !== null) { info.textContent = state.winner === "draw" ? "引き分けです" : sideName(state.winner) + "の勝利！"; return; }
  if (!humanTurn()) { info.textContent = "AIが考え中…"; return; }
  if (selectedPiece) { info.textContent = pieceInfo(selectedPiece) + " ／ 緑＝移動先、赤＝攻撃先"; return; }
  info.textContent = "自分の駒を選んでください（下側が自分のボードです）";
}

function renderLog() {
  const logEl = $("log");
  logEl.innerHTML = state.log.slice(-40).map((l) => "<div>" + l + "</div>").join("");
  logEl.scrollTop = logEl.scrollHeight;
}

function render() {
  renderStatus();
  renderBoard();
  renderLog();
  updateInfo();
  $("endTurnBtn").disabled = !humanTurn() || aiBusy || state.winner !== null;
  if (state.winner !== null) {
    $("winnerText").textContent = state.winner === "draw" ? "引き分け" : sideName(state.winner) + "の勝利！";
    $("winnerOverlay").classList.remove("hidden");
  }
}

function onTileClick(t) {
  if (!humanTurn() || aiBusy || state.winner !== null) return;
  const side = state.current;
  if (selectedPiece) {
    if (t.piece && t.piece.side !== side) {
      const r = attack(state, selectedPiece, t.piece);
      if (r.ok) { if (selectedPiece.hp <= 0) selectedPiece = null; render(); return; }
    }
    const r = movePiece(state, selectedPiece, t.x, t.y);
    if (r.ok) { if (selectedPiece.hp <= 0) selectedPiece = null; render(); return; }
  }
  if (t.piece && t.piece.side === side) selectedPiece = t.piece;
  else {
    selectedPiece = null;
    if (t.piece) { render(); $("selectedInfo").textContent = pieceInfo(t.piece); return; }
  }
  render();
}

function onEndTurn() {
  if (!humanTurn() || aiBusy || state.winner !== null) return;
  selectedPiece = null;
  endTurn(state);
  render();
  if (mode === "ai" && state.current === 1 && state.winner === null) {
    aiBusy = true;
    render();
    setTimeout(() => { aiTakeTurn(state, 1); aiBusy = false; render(); }, 600);
  }
}

$("startBtn").onclick = startBuild;
$("autoBuildBtn").onclick = () => {
  // 既存配置を消してからおまかせ配置
  for (const t of state.tiles) if (t.piece && t.piece.side === buildSide) removePiece(state, buildSide, t.x, t.y);
  for (const y of homeRows(buildSide)) for (let x = 0; x < 8; x++) setTerrain(state, buildSide, x, y, "plain");
  autoBuild(state, buildSide);
  buildTool = null;
  renderBuild();
};
$("clearBuildBtn").onclick = () => {
  for (const t of state.tiles) if (t.piece && t.piece.side === buildSide) removePiece(state, buildSide, t.x, t.y);
  for (const y of homeRows(buildSide)) for (let x = 0; x < 8; x++) setTerrain(state, buildSide, x, y, "plain");
  buildTool = null;
  renderBuild();
};
$("battleStartBtn").onclick = onBattleStart;
$("endTurnBtn").onclick = onEndTurn;
$("restartBtn").onclick = () => {
  $("game").classList.add("hidden");
  $("setup").classList.remove("hidden");
};
$("againBtn").onclick = () => {
  $("winnerOverlay").classList.add("hidden");
  $("game").classList.add("hidden");
  $("setup").classList.remove("hidden");
};
renderDeckChoices();
