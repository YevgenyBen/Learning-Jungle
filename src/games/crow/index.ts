import { difficultySettings, type GameDefinition } from "../definition";
import { CrowView } from "./CrowView";
import { createCrowModel, type CrowDifficulty, type CrowState } from "./model";
import { crowTestDriver } from "./testDriver";

/** The word-reading Game: the crow flies to the sign with the pictured Word. */
export const crowGame: GameDefinition<CrowState, CrowDifficulty> = {
  id: "reading-crow",
  name: "עורב קורא",
  icon: "🐦‍⬛",
  subject: "hebrew",
  createModel: createCrowModel,
  // Difficulty is how alike the Words on the signs are, automatic by default.
  ...difficultySettings("מילים", [
    { difficulty: "automatic", name: "אוטומטי", icon: "✨" },
    { difficulty: "easy", name: "קל", icon: "🌱" },
    { difficulty: "hard", name: "קשה", icon: "🌳" },
  ]),
  View: CrowView,
  testDriver: crowTestDriver,
};
