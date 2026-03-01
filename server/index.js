require("dotenv").config();
const path = require("path");
const http = require("http");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { body, validationResult } = require("express-validator");
const { Server } = require("socket.io");
const { v4: uuidv4 } = require("uuid");

const { signToken, authMiddleware } = require("./auth");
const User = require("./models/User");
const Match = require("./models/Match");
const {
  createInitialState,
  listValidMoves,
  applyMove,
  rollDice,
  nextTurn,
  chooseAiMove,
} = require("./gameEngine");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

const rooms = new Map();
const quickMatchQueue = [];

const connectMongo = async () => {
  if (!process.env.MONGO_URI) return;
  await mongoose.connect(process.env.MONGO_URI);
  console.log("MongoDB connected");
};

app.post(
  "/api/auth/register",
  [body("name").notEmpty(), body("email").isEmail(), body("password").isLength({ min: 6 })],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { name, email, password, avatar } = req.body;
    const existing = await User.findOne({ email });
    if (existing) return res.status(409).json({ message: "Email already in use" });

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email, passwordHash, avatar });
    const token = signToken(user);
    return res.status(201).json({ token, user });
  }
);

app.post("/api/auth/login", [body("email").isEmail(), body("password").notEmpty()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

  const { email, password } = req.body;
  const user = await User.findOne({ email });
  if (!user || !user.passwordHash) return res.status(401).json({ message: "Invalid credentials" });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ message: "Invalid credentials" });

  return res.json({ token: signToken(user), user });
});

app.post("/api/auth/google", [body("email").isEmail(), body("name").notEmpty()], async (req, res) => {
  const { email, name, avatar, googleId } = req.body;
  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({ email, name, avatar, googleId });
  }
  return res.json({ token: signToken(user), user });
});

app.get("/api/profile", authMiddleware, async (req, res) => {
  const user = await User.findById(req.user.id).lean();
  if (!user) return res.status(404).json({ message: "User not found" });

  const matchHistory = await Match.find({ playerIds: user._id }).sort({ createdAt: -1 }).limit(10).lean();
  return res.json({ user, matchHistory });
});

app.get("/api/leaderboard", async (_req, res) => {
  const users = await User.find().sort({ "stats.wins": -1, "stats.winRate": -1 }).limit(50).lean();
  return res.json(users.map((u) => ({ id: u._id, name: u.name, avatar: u.avatar, stats: u.stats })));
});

io.on("connection", (socket) => {
  socket.on("create_room", ({ playerName, avatar }) => {
    const roomId = uuidv4().slice(0, 6).toUpperCase();
    const host = { id: socket.id, name: playerName || "Host", avatar: avatar || "🎲", isAI: false };
    rooms.set(roomId, { lobby: [host], game: null, mode: "multiplayer", aiDifficulty: "basic" });
    socket.join(roomId);
    socket.emit("room_created", { roomId, players: [host] });
  });

  socket.on("join_room", ({ roomId, playerName, avatar }) => {
    const room = rooms.get(roomId);
    if (!room) return socket.emit("error_message", "Room not found.");
    if (room.lobby.length >= 4) return socket.emit("error_message", "Room is full.");

    const player = { id: socket.id, name: playerName || "Player", avatar: avatar || "🎯", isAI: false };
    room.lobby.push(player);
    socket.join(roomId);
    io.to(roomId).emit("lobby_updated", { roomId, players: room.lobby });
  });

  socket.on("quick_match", ({ playerName, avatar }) => {
    const player = { id: socket.id, name: playerName || "Quick Player", avatar: avatar || "⚡", isAI: false };
    quickMatchQueue.push(player);
    if (quickMatchQueue.length >= 2) {
      const p1 = quickMatchQueue.shift();
      const p2 = quickMatchQueue.shift();
      const roomId = uuidv4().slice(0, 6).toUpperCase();
      rooms.set(roomId, { lobby: [p1, p2], game: null, mode: "multiplayer", aiDifficulty: "basic" });
      [p1.id, p2.id].forEach((id) => io.sockets.sockets.get(id)?.join(roomId));
      io.to(roomId).emit("room_created", { roomId, players: [p1, p2] });
    }
  });

  socket.on("start_ai_game", ({ roomId, difficulty = "basic" }) => {
    const room = rooms.get(roomId);
    if (!room) return;

    room.mode = "ai";
    room.aiDifficulty = difficulty;
    if (!room.lobby.some((p) => p.isAI)) {
      room.lobby.push({ id: `${roomId}-ai`, name: `AI (${difficulty})`, avatar: "🤖", isAI: true });
    }

    room.game = createInitialState(roomId, room.lobby, "ai");
    io.to(roomId).emit("game_started", room.game);
  });

  socket.on("start_game", ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    room.game = createInitialState(roomId, room.lobby, room.mode);
    io.to(roomId).emit("game_started", room.game);
  });

  socket.on("roll_dice", ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room?.game || room.game.winnerId) return;

    const currentPlayer = room.game.players[room.game.currentTurnIndex];
    if (currentPlayer.id !== socket.id && !currentPlayer.isAI) return;

    room.game.diceValue = rollDice();
    const validMoves = listValidMoves(room.game, room.game.currentTurnIndex, room.game.diceValue);
    io.to(roomId).emit("dice_rolled", { diceValue: room.game.diceValue, validMoves, currentPlayerId: currentPlayer.id });

    if (!validMoves.length) {
      nextTurn(room.game);
      io.to(roomId).emit("state_updated", room.game);
      maybePlayAiTurn(roomId);
    }
  });

  socket.on("move_token", ({ roomId, tokenId }) => {
    const room = rooms.get(roomId);
    if (!room?.game || room.game.winnerId) return;

    const index = room.game.currentTurnIndex;
    const currentPlayer = room.game.players[index];
    if (currentPlayer.id !== socket.id && !currentPlayer.isAI) return;

    const outcome = applyMove(room.game, index, tokenId, room.game.diceValue);
    if (!outcome.moved) return;

    if (!outcome.extraTurn && !room.game.winnerId) {
      nextTurn(room.game);
    }

    io.to(roomId).emit("state_updated", room.game);

    if (room.game.winnerId) {
      io.to(roomId).emit("game_over", { winnerId: room.game.winnerId });
      void persistMatch(room);
    } else {
      maybePlayAiTurn(roomId);
    }
  });

  socket.on("chat_message", ({ roomId, message, sender }) => {
    const room = rooms.get(roomId);
    if (!room?.game) return;

    const payload = { message: String(message).slice(0, 300), sender, at: new Date().toISOString() };
    room.game.chat.push(payload);
    io.to(roomId).emit("chat_message", payload);
  });

  socket.on("disconnect", () => {
    rooms.forEach((room, roomId) => {
      room.lobby = room.lobby.filter((player) => player.id !== socket.id);
      if (!room.lobby.length) rooms.delete(roomId);
      else io.to(roomId).emit("lobby_updated", { roomId, players: room.lobby });
    });
  });
});

async function persistMatch(room) {
  if (!mongoose.connection.readyState || !room.game?.winnerId) return;

  const winner = await User.findById(room.game.winnerId);
  const participants = await User.find({ _id: { $in: room.game.players.map((p) => p.id).filter(Boolean) } });

  await Match.create({
    roomId: room.game.roomId,
    playerIds: participants.map((u) => u._id),
    winnerId: winner?._id,
    mode: room.mode,
    moves: room.game.moveHistory,
  });

  await Promise.all(
    participants.map(async (user) => {
      user.stats.gamesPlayed += 1;
      if (String(user._id) === String(winner?._id)) user.stats.wins += 1;
      user.stats.winRate = user.stats.gamesPlayed ? Number(((user.stats.wins / user.stats.gamesPlayed) * 100).toFixed(2)) : 0;
      await user.save();
    })
  );
}

function maybePlayAiTurn(roomId) {
  const room = rooms.get(roomId);
  if (!room?.game) return;

  const currentPlayer = room.game.players[room.game.currentTurnIndex];
  if (!currentPlayer.isAI || room.game.winnerId) return;

  setTimeout(() => {
    room.game.diceValue = rollDice();
    const validMoves = listValidMoves(room.game, room.game.currentTurnIndex, room.game.diceValue);
    io.to(roomId).emit("dice_rolled", { diceValue: room.game.diceValue, validMoves, currentPlayerId: currentPlayer.id });

    if (!validMoves.length) {
      nextTurn(room.game);
      io.to(roomId).emit("state_updated", room.game);
      return maybePlayAiTurn(roomId);
    }

    const tokenId = chooseAiMove(room.game, room.game.currentTurnIndex, room.aiDifficulty);
    const outcome = applyMove(room.game, room.game.currentTurnIndex, tokenId, room.game.diceValue);
    if (!outcome.extraTurn && !room.game.winnerId) {
      nextTurn(room.game);
    }

    io.to(roomId).emit("state_updated", room.game);

    if (room.game.winnerId) {
      io.to(roomId).emit("game_over", { winnerId: room.game.winnerId });
      void persistMatch(room);
    } else {
      maybePlayAiTurn(roomId);
    }
  }, 900);
}

const PORT = Number(process.env.PORT) || 3000;
connectMongo()
  .catch((error) => console.error("Mongo connection failed:", error.message))
  .finally(() => {
    server.listen(PORT, () => {
      console.log(`Ludo server running on http://localhost:${PORT}`);
    });
  });
