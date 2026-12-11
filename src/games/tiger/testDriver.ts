import type { GameModel } from "../contract";
import type { TestDriver } from "../definition";
import type { TigerState } from "./model";

const STEP = 1 / 60;
const GIVE_UP_AFTER = 30; // seconds of game time

/**
 * Plays like a careful Player: waits for a new Question, picks the right
 * sum and waits for the tiger to land. Only actions and time.
 */
export const tigerTestDriver: TestDriver<TigerState> = {
  solveStep(model: GameModel<TigerState>) {
    let elapsed = 0;
    const tick = () => {
      if (elapsed > GIVE_UP_AFTER) throw new Error("tiger test driver: the Challenge never came");
      model.advance(STEP);
      elapsed += STEP;
    };

    while (!model.state().roundOver && model.state().phase !== "answering") tick();
    if (model.state().roundOver) throw new Error("tiger test driver: the Round is over");

    const s = model.state();
    model.act({ kind: "pick", choice: s.choices.findIndex((c) => c.value === s.sum) });
    while (model.state().phase === "leaping") tick();
  },
};
