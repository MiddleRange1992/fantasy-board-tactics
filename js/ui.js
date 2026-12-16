// UI（エンジンの状態を描画し、クリック操作をエンジンへ渡す）
let state = null;
let mode = "ai";
let selectedDeck = "forest";
let selectedHand = -1;
let selectedPiece = null;
let aiBusy = false;

const $ = (id) => document.getElementById(id);
const sideName = (s) => (s === 0 ? "青" : "赤");

function deckSummary(deckId) {
  const counts = {};
  for (const c of DECKS[deckId].cards) counts[c] = (counts[c] || 0) + 1;
  return Object.entries(counts)
    .map(([c, n]) => (PIECES[c] ? PIECES[c].name : TERRAINS[c].name) + "×" + n)
    .join("、");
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

function startGame() {
  mode = document.querySelector('input[name="mode"]:checked').value;
  const deckIds = Object.keys(DECKS).filter((d) => d !== selectedDeck);
  const aiDeck = deckIds[Math.floor(Math.random() * deckIds.length)];
  state = createGame(selectedDeck, mode === "ai" ? aiDeck : "ember", Date.now() % 100000);
  selectedHand = -1; selectedPiece = null; aiBusy = false;
  $("setup").classList.add("hidden");
  $("game").classList.remove("hidden");
  $("winnerOverlay").classList.add("hidden");
  render();
}

function humanTurn() {
  return mode === "hotseat" || state.current === 0;
}

function leaderOf(side) {
  return state.tiles.find((t) => t.piece && t.piece.isLeader && t.piece.side === side).piece;
}

function renderStatus() {
  for (const side of [0, 1]) {
    const el = side === 0 ? $("statusBlue") : $("statusRed");
    const p = state.players[side];
    const leader = leaderOf(side);
    const gems = "●".repeat(p.ap) + "○".repeat(Math.max(0, p.maxAp - p.ap));
    el.className = "player-status " + (side === 0 ? "blue" : "red") + (state.current === side ? " active" : "");
    el.innerHTML =
      "<b>" + sideName(side) + "</b>（" + DECKS[p.deckId].name + "） リーダーHP " + Math.max(0, leader.hp) + "/" + leader.maxHp +
      '<div class="hpbar"><div style="width:' + Math.max(0, (leader.hp / leader.maxHp) * 100) + '%"></div></div>' +
      'AP <span class="ap-gems">' + gems + "</span> " + p.ap + "/" + p.maxAp +
      "　手札" + p.hand.length + "　山札" + p.deck.length;
  }
  $("turnBanner").textContent = state.winner !== null
    ? sideName(state.winner) + "の勝利！"
    : sideName(state.current) + "のターン" + state.players[state.current].turnCount;
}

function highlights() {
  const move = new Set(), attack = new Set(), place = new Set();
  if (!humanTurn() || state.winner !== null) return { move, attack, place };
  const side = state.current;
  if (selectedHand >= 0) {
    const cardId = state.players[side].hand[selectedHand];
    if (PIECES[cardId]) {
      for (const t of legalSummons(state, side, cardId)) place.add(t.x + "," + t.y);
    } else if (TERRAINS[cardId]) {
      for (const t of state.tiles) {
        if (t.piece && t.piece.isLeader) continue;
        if (t.piece && !canEnter(t.piece, cardId)) continue;
        place.add(t.x + "," + t.y);
      }
    }
  }
  if (selectedPiece) {
    for (const t of legalMoves(state, selectedPiece)) move.add(t.x + "," + t.y);
    for (const pc of legalAttacks(state, selectedPiece)) attack.add(pc.x + "," + pc.y);
  }
  return { move, attack, place };
}

function renderBoard() {
  const board = $("board");
  board.innerHTML = "";
  const hl = highlights();
  for (const t of state.tiles) {
    const d = document.createElement("div");
    d.className = "tile";
    d.style.background = TERRAINS[t.terrain].color;
    d.title = TERRAINS[t.terrain].name + "：" + TERRAINS[t.terrain].desc;
    const key = t.x + "," + t.y;
    if (hl.move.has(key)) d.classList.add("hl-move");
    if (hl.attack.has(key)) d.classList.add("hl-attack");
    if (hl.place.has(key)) d.classList.add("hl-place");
    if (selectedPiece && selectedPiece.x === t.x && selectedPiece.y === t.y) d.classList.add("selected");
    if (t.piece) {
      const pc = t.piece;
      const pd = document.createElement("div");
      pd.className = "piece side" + pc.side + (pc.isLeader ? " leader" : "");
      const mark = pc.isLeader ? "王" : RACES[pc.race].mark;
      pd.innerHTML = "<span>" + mark + "</span><span class='php'>HP" + Math.max(0, pc.hp) + "</span>" +
        (pc.poison > 0 ? "<span class='ptag'>毒</span>" : "");
      pd.title = pieceInfo(pc);
      d.appendChild(pd);
    } else {
      d.textContent = TERRAINS[t.terrain].glyph;
    }
    d.onclick = () => onTileClick(t);
    board.appendChild(d);
  }
}

function pieceInfo(pc) {
  const t = tileAt(state, pc.x, pc.y);
  let s = pc.name + " HP" + Math.max(0, pc.hp) + "/" + pc.maxHp +
    " 攻撃" + effectiveAtk(state, pc) + " 射程" + effectiveRange(state, pc) +
    " 移動残り" + pc.movesLeft + " 地形:" + TERRAINS[t.terrain].name;
  if (pc.race) s += "（" + RACES[pc.race].name + "：" + RACES[pc.race].desc + "）";
  if (pc.traits.length) s += " 特性:" + pc.traits.join(",");
  return s;
}

function renderHand() {
  const side = state.current;
  const p = state.players[side];
  $("handTitle").textContent = sideName(side) + "の手札" + (mode === "ai" && side === 1 ? "（AI）" : "");
  const hand = $("hand");
  hand.innerHTML = "";
  p.hand.forEach((cardId, i) => {
    const c = document.createElement("button");
    const cost = cardCost(cardId);
    c.className = "card" + (i === selectedHand ? " selected" : "") + (cost > p.ap ? " disabled" : "");
    if (PIECES[cardId]) {
      const d = PIECES[cardId];
      c.innerHTML = '<span class="cost">' + cost + "</span><h4>" + d.name + "</h4><p>" +
        RACES[d.race].name + " HP" + d.hp + " 攻" + d.atk + " 移" + d.move + " 射" + d.range + "</p><p>" +
        RACES[d.race].desc + (d.traits.length ? " 特性:" + d.traits.join(",") : "") + "</p>";
    } else {
      const d = TERRAINS[cardId];
      c.innerHTML = '<span class="cost">' + cost + "</span><h4>地形：" + d.name + "</h4><p>" + d.desc + "</p>";
    }
    c.onclick = () => {
      if (!humanTurn() || aiBusy) return;
      selectedHand = selectedHand === i ? -1 : i;
      selectedPiece = null;
      updateInfo();
      render();
    };
    hand.appendChild(c);
  });
  if (!p.hand.length) hand.innerHTML = "<p>手札なし</p>";
}

function updateInfo() {
  const info = $("selectedInfo");
  if (state.winner !== null) { info.textContent = sideName(state.winner) + "の勝利！"; return; }
  if (!humanTurn()) { info.textContent = "AIが考え中…"; return; }
  if (selectedHand >= 0) {
    const cardId = state.players[state.current].hand[selectedHand];
    info.textContent = PIECES[cardId]
      ? PIECES[cardId].name + "：光っている自陣マスをクリックして召喚（AP" + cardCost(cardId) + "）"
      : "地形「" + TERRAINS[cardId].name + "」：置きたいマスをクリック（AP" + cardCost(cardId) + "）";
    return;
  }
  if (selectedPiece) {
    info.textContent = pieceInfo(selectedPiece) + " ／ 緑＝移動先、赤＝攻撃先";
    return;
  }
  info.textContent = "手札のカード、または自分の駒を選んでください";
}

function renderLog() {
  const logEl = $("log");
  logEl.innerHTML = state.log.slice(-40).map((l) => "<div>" + l + "</div>").join("");
  logEl.scrollTop = logEl.scrollHeight;
}

function render() {
  renderStatus();
  renderBoard();
  renderHand();
  renderLog();
  updateInfo();
  $("endTurnBtn").disabled = !humanTurn() || aiBusy || state.winner !== null;
  if (state.winner !== null) {
    $("winnerText").textContent = sideName(state.winner) + "の勝利！";
    $("winnerOverlay").classList.remove("hidden");
  }
}

function onTileClick(t) {
  if (!humanTurn() || aiBusy || state.winner !== null) return;
  const side = state.current;
  // カード使用
  if (selectedHand >= 0) {
    const cardId = state.players[side].hand[selectedHand];
    const r = PIECES[cardId]
      ? summon(state, side, selectedHand, t.x, t.y)
      : placeTerrain(state, side, selectedHand, t.x, t.y);
    if (r.ok) { selectedHand = -1; }
    else { $("selectedInfo").textContent = r.reason; return; }
    render();
    return;
  }
  // 選択中の駒で移動・攻撃
  if (selectedPiece) {
    if (t.piece && t.piece.side !== side) {
      const r = attack(state, selectedPiece, t.piece);
      if (r.ok) { if (selectedPiece.hp <= 0) selectedPiece = null; render(); return; }
    }
    const r = movePiece(state, selectedPiece, t.x, t.y);
    if (r.ok) {
      if (selectedPiece.hp <= 0) selectedPiece = null;
      render();
      return;
    }
  }
  // 駒の選択
  if (t.piece && t.piece.side === side) {
    selectedPiece = t.piece;
  } else {
    selectedPiece = null;
    if (t.piece) $("selectedInfo").textContent = pieceInfo(t.piece);
  }
  render();
}

function onEndTurn() {
  if (!humanTurn() || aiBusy || state.winner !== null) return;
  selectedHand = -1; selectedPiece = null;
  endTurn(state);
  render();
  if (mode === "ai" && state.current === 1 && state.winner === null) {
    aiBusy = true;
    render();
    setTimeout(() => {
      aiTakeTurn(state, 1);
      aiBusy = false;
      render();
    }, 600);
  }
}

$("startBtn").onclick = startGame;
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
