const mongoose = require("mongoose");

const moveSchema = new mongoose.Schema(
  {
    playerId: String,
    tokenId: String,
    diceValue: Number,
    captured: Boolean,
    at: String,
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    roomId: { type: String, required: true, index: true },
    playerIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    winnerId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    mode: { type: String, enum: ["multiplayer", "ai"], default: "multiplayer" },
    moves: [moveSchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model("Match", matchSchema);
