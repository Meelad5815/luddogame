const test = require("node:test");
const assert = require("node:assert");
const { createInitialState, listValidMoves, applyMove } = require("../server/gameEngine");

test("token can leave yard only with 6", () => {
  const game = createInitialState("ABC123", [{ id: "1", name: "P1" }, { id: "2", name: "P2" }]);
  const movesFive = listValidMoves(game, 0, 5);
  const movesSix = listValidMoves(game, 0, 6);
  assert.equal(movesFive.length, 0);
  assert.equal(movesSix.length, 4);
});

test("capture sends opponent token to yard", () => {
  const game = createInitialState("ABC123", [{ id: "1", name: "P1" }, { id: "2", name: "P2" }]);
  applyMove(game, 0, "red-0", 6);
  game.players[0].tokens[0].position = 1;
  game.players[0].tokens[0].steps = 2;

  game.players[1].tokens[0].state = "board";
  game.players[1].tokens[0].position = 2;
  game.players[1].tokens[0].steps = 42;

  const out = applyMove(game, 0, "red-0", 1);
  assert.equal(out.captured, true);
  assert.equal(game.players[1].tokens[0].state, "yard");
});
