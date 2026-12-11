import type { GameModel } from "../contract";
import type { TestDriver } from "../definition";
import type { CrowState } from "./model";

const STEP = 1 / 60;
const GIVE_UP_AFTER = 30; // seconds of game time

/**
 * Plays like a careful Player: waits until the signs are up, picks the one
 * with the pictured Word and waits for the crow to land on it. Only actions
 * and time.
 */
export const crowTestDriver: TestDriver<CrowState> = {
  solveStep(model: GameModel<CrowState>) {
    let elapsed = 0;
    const tick = () => {
      if (elapsed > GIVE_UP_AFTER) throw new Error("crow test driver: the signs never came");
      model.advance(STEP);
      elapsed += STEP;
    };

    while (!model.state().roundOver && model.state().phase !== "choosing") tick();
    if (model.state().roundOver) throw new Error("crow test driver: the Round is over");

    const s = model.state();
    model.act({ kind: "pick", choice: s.choices.findIndex((c) => c.word.id === s.word.id) });
    while (model.state().phase === "flying") tick();
  },
};
