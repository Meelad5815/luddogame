const socket = io();
const state = {
  roomId: null,
  game: null,
  me: null,
  validMoves: [],
  soundOn: true,
};

const byId = (id) => document.getElementById(id);
const boardEl = byId("board");

function getPlayerPayload() {
  return {
    playerName: byId("playerName").value || "Player",
    avatar: byId("avatar").value || "🎲",
  };
}

function renderBoard(game) {
  boardEl.innerHTML = "";
  for (let i = 0; i < 52; i += 1) {
    const cell = document.createElement("div");
    cell.className = `cell ${[0, 8, 13, 21, 26, 34, 39, 47].includes(i) ? "safe" : ""}`;
    cell.dataset.pos = String(i);
    boardEl.appendChild(cell);
  }

  game.players.forEach((player) => {
    player.tokens.forEach((token) => {
      if (token.state !== "board") return;
      const cell = boardEl.querySelector(`[data-pos='${token.position}']`);
      if (!cell) return;
      const dot = document.createElement("div");
      dot.className = `token ${player.color}`;
      dot.title = `${player.name} • ${token.id}`;
      if (state.validMoves.includes(token.id) && game.players[game.currentTurnIndex].id === socket.id) {
        cell.classList.add("valid");
        dot.style.transform = "scale(1.1)";
      }
      dot.onclick = () => {
        if (!state.validMoves.includes(token.id)) return;
        socket.emit("move_token", { roomId: state.roomId, tokenId: token.id });
      };
      cell.appendChild(dot);
    });
  });
}

function setStatus(msg) {
  byId("status").textContent = msg;
}

byId("createRoom").onclick = () => socket.emit("create_room", getPlayerPayload());
byId("joinRoom").onclick = () => socket.emit("join_room", { roomId: byId("roomCode").value.trim().toUpperCase(), ...getPlayerPayload() });
byId("quickMatch").onclick = () => socket.emit("quick_match", getPlayerPayload());
byId("startGame").onclick = () => socket.emit("start_game", { roomId: state.roomId });
byId("rollDice").onclick = () => socket.emit("roll_dice", { roomId: state.roomId });
byId("startAiBasic").onclick = () => {
  if (!state.roomId) socket.emit("create_room", getPlayerPayload());
  setTimeout(() => socket.emit("start_ai_game", { roomId: state.roomId, difficulty: "basic" }), 200);
};
byId("startAiMedium").onclick = () => {
  if (!state.roomId) socket.emit("create_room", getPlayerPayload());
  setTimeout(() => socket.emit("start_ai_game", { roomId: state.roomId, difficulty: "medium" }), 200);
};
byId("sendChat").onclick = () => {
  const message = byId("chatInput").value.trim();
  if (!message || !state.roomId) return;
  socket.emit("chat_message", { roomId: state.roomId, message, sender: byId("playerName").value || "Player" });
  byId("chatInput").value = "";
};

socket.on("connect", () => {
  state.me = socket.id;
  setStatus("Connected. Create or join a room.");
  fetch("/api/leaderboard")
    .then((r) => r.json())
    .then((users) => {
      byId("leaderboard").innerHTML = users
        .map((u) => `<li>${u.avatar || "🎲"} ${u.name} — ${u.stats?.wins || 0} wins (${u.stats?.winRate || 0}%)</li>`)
        .join("");
    })
    .catch(() => {
      byId("leaderboard").innerHTML = "<li>Leaderboard unavailable (database not connected).</li>";
    });
});

socket.on("room_created", ({ roomId, players }) => {
  state.roomId = roomId;
  byId("roomInfo").textContent = `Room: ${roomId}`;
  byId("status").textContent = `Room ready (${players.length} player(s)).`;
});

socket.on("lobby_updated", ({ roomId, players }) => {
  state.roomId = roomId;
  byId("roomInfo").textContent = `Room: ${roomId}`;
  byId("status").textContent = `Lobby updated (${players.length}/4).`;
});

socket.on("game_started", (game) => {
  state.game = game;
  byId("turnInfo").textContent = `Turn: ${game.players[game.currentTurnIndex].name}`;
  renderBoard(game);
});

socket.on("dice_rolled", ({ diceValue, validMoves, currentPlayerId }) => {
  state.validMoves = validMoves;
  const dice = byId("dice");
  dice.textContent = String(diceValue);
  dice.classList.add("roll");
  setTimeout(() => dice.classList.remove("roll"), 900);
  if (state.soundOn) byId("diceSound").play().catch(() => {});
  byId("validMoves").textContent = `Valid moves: ${validMoves.join(", ") || "none"}`;
  if (state.game) {
    byId("turnInfo").textContent = `Turn: ${state.game.players[state.game.currentTurnIndex].name} (${currentPlayerId})`;
  }
  if (state.game) renderBoard(state.game);
});

socket.on("state_updated", (game) => {
  state.game = game;
  state.validMoves = [];
  byId("turnInfo").textContent = `Turn: ${game.players[game.currentTurnIndex].name}`;
  renderBoard(game);
});

socket.on("chat_message", (entry) => {
  const line = document.createElement("p");
  line.textContent = `[${new Date(entry.at).toLocaleTimeString()}] ${entry.sender}: ${entry.message}`;
  byId("chatMessages").appendChild(line);
});

socket.on("game_over", ({ winnerId }) => {
  const winner = state.game?.players.find((p) => p.id === winnerId);
  alert(`Game over! Winner: ${winner?.name || winnerId}`);
});

socket.on("error_message", (msg) => setStatus(msg));
