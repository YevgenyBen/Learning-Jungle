import { difficultySettings, type GameDefinition } from "../definition";
import { TigerView } from "./TigerView";
import { createTigerModel, type TigerDifficulty, type TigerState } from "./model";
import { tigerTestDriver } from "./testDriver";

/** The addition Game: an addition Question, and the tiger leaps onto the sum the Player picks. */
export const tigerGame: GameDefinition<TigerState, TigerDifficulty> = {
  id: "addition",
  name: "חיבור",
  icon: "🐯",
  subject: "math",
  createModel: createTigerModel,
  // Difficulty is how big the sums get, automatic by default.
  ...difficultySettings("עד", [
    { difficulty: "automatic", name: "אוטומטי", icon: "✨" },
    { difficulty: "five", name: "5", icon: "5" },
    { difficulty: "ten", name: "10", icon: "10" },
  ]),
  View: TigerView,
  testDriver: tigerTestDriver,
};
