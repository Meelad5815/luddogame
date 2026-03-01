const SAFE_SQUARES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const BOARD_LENGTH = 52;
const HOME_ENTRY = 51;
const TOKENS_PER_PLAYER = 4;

const PLAYER_COLORS = ["red", "green", "yellow", "blue"];

function createInitialState(roomId, players, mode = "multiplayer") {
  const slots = players.slice(0, 4).map((player, index) => ({
    id: player.id,
    name: player.name,
    avatar: player.avatar || "🎲",
    color: PLAYER_COLORS[index],
    isAI: !!player.isAI,
    tokens: Array.from({ length: TOKENS_PER_PLAYER }, (_, tokenIndex) => ({
      id: `${PLAYER_COLORS[index]}-${tokenIndex}`,
      state: "yard",
      position: -1,
      steps: 0,
      completed: false,
    })),
  }));

  return {
    roomId,
    mode,
    players: slots,
    currentTurnIndex: 0,
    diceValue: null,
    winnerId: null,
    moveHistory: [],
    chat: [],
  };
}

function getStartSquare(turnIndex) {
  return (turnIndex * 13) % BOARD_LENGTH;
}

function isMoveValid(gameState, playerIndex, tokenId, diceValue) {
  const token = gameState.players[playerIndex].tokens.find((t) => t.id === tokenId);
  if (!token || token.completed) return false;

  if (token.state === "yard") return diceValue === 6;

  const targetSteps = token.steps + diceValue;
  return targetSteps <= 57;
}

function listValidMoves(gameState, playerIndex, diceValue) {
  const player = gameState.players[playerIndex];
  return player.tokens.filter((token) => isMoveValid(gameState, playerIndex, token.id, diceValue)).map((token) => token.id);
}

function applyMove(gameState, playerIndex, tokenId, diceValue) {
  const player = gameState.players[playerIndex];
  const token = player.tokens.find((t) => t.id === tokenId);

  if (!isMoveValid(gameState, playerIndex, tokenId, diceValue)) {
    return { moved: false, extraTurn: false, captured: false };
  }

  if (token.state === "yard" && diceValue === 6) {
    token.state = "board";
    token.steps = 1;
    token.position = getStartSquare(playerIndex);
  } else {
    token.steps += diceValue;
    if (token.steps === 57) {
      token.state = "home";
      token.completed = true;
      token.position = HOME_ENTRY;
    } else if (token.steps > 51) {
      token.state = "home-column";
      token.position = token.steps;
    } else {
      token.state = "board";
      token.position = (getStartSquare(playerIndex) + token.steps - 1) % BOARD_LENGTH;
    }
  }

  let captured = false;
  if (token.state === "board" && !SAFE_SQUARES.has(token.position)) {
    gameState.players.forEach((opponent, index) => {
      if (index === playerIndex) return;
      opponent.tokens.forEach((oppToken) => {
        if (oppToken.state === "board" && oppToken.position === token.position) {
          oppToken.state = "yard";
          oppToken.position = -1;
          oppToken.steps = 0;
          oppToken.completed = false;
          captured = true;
        }
      });
    });
  }

  gameState.moveHistory.push({
    playerId: player.id,
    tokenId,
    diceValue,
    captured,
    at: new Date().toISOString(),
  });

  const won = player.tokens.every((t) => t.completed);
  if (won) {
    gameState.winnerId = player.id;
  }

  return { moved: true, extraTurn: diceValue === 6 || captured, captured };
}

function rollDice(random = Math.random) {
  return Math.floor(random() * 6) + 1;
}

function nextTurn(gameState) {
  gameState.currentTurnIndex = (gameState.currentTurnIndex + 1) % gameState.players.length;
}

function chooseAiMove(gameState, aiIndex, difficulty = "basic") {
  const value = gameState.diceValue;
  const valid = listValidMoves(gameState, aiIndex, value);
  if (!valid.length) return null;

  if (difficulty === "basic") return valid[0];

  const player = gameState.players[aiIndex];
  const captures = valid.filter((tokenId) => {
    const token = player.tokens.find((t) => t.id === tokenId);
    if (!token) return false;
    const simulatedPos = token.state === "yard" ? getStartSquare(aiIndex) : (getStartSquare(aiIndex) + token.steps + value - 1) % BOARD_LENGTH;
    return !SAFE_SQUARES.has(simulatedPos) && gameState.players.some((opponent, index) => index !== aiIndex && opponent.tokens.some((t) => t.state === "board" && t.position === simulatedPos));
  });

  return captures[0] || valid.sort((a, b) => {
    const ta = player.tokens.find((t) => t.id === a);
    const tb = player.tokens.find((t) => t.id === b);
    return (tb?.steps || 0) - (ta?.steps || 0);
  })[0];
}

module.exports = {
  createInitialState,
  listValidMoves,
  applyMove,
  rollDice,
  nextTurn,
  chooseAiMove,
  SAFE_SQUARES,
};
