import { describe, expect, it } from "vitest";
import { contentBank } from "@/content";
import { CHIME_SECONDS, type GameRequest, type GameSettings } from "../contract";
import { seededRandom } from "../random";
import {
  CELEBRATION_PAUSE,
  CHALLENGES_PER_ROUND,
  CHOICE_COUNT,
  createCrowModel,
  FLY_SECONDS,
  pickDecoys,
  RETRY_AFTER,
  RETURN_SECONDS,
  SCENE,
  type CrowDifficulty,
  type CrowModel,
} from "./model";
import { crowTestDriver } from "./testDriver";

// The word-reading Game Model, driven only by Player actions and time.

const STEP = 1 / 60;

function create(seed = 1, settings: Partial<GameSettings<CrowDifficulty>> = {}): CrowModel {
  return createCrowModel({
    settings: { niqqud: true, difficulty: "automatic", ...settings },
    content: contentBank,
    random: seededRandom(seed),
  });
}

function run(model: CrowModel, seconds: number, requests: GameRequest[] = []): GameRequest[] {
  for (let t = 0; t < seconds; t += STEP) {
    model.advance(STEP);
    requests.push(...model.takeRequests());
  }
  return requests;
}

const says = (requests: GameRequest[]) => requests.flatMap((r) => (r.kind === "say" ? [r.item.id] : []));
const sounds = (requests: GameRequest[]) => requests.flatMap((r) => (r.kind === "sound" ? [r.effect] : []));
const right = (model: CrowModel) => model.state().choices.findIndex((c) => c.word.id === model.state().word.id);
const wrong = (model: CrowModel) =>
  model.state().choices.findIndex((c) => c.word.id !== model.state().word.id && !c.rejected);
/** Until the next Challenge's signs are up. */
function toNextChallenge(model: CrowModel, requests: GameRequest[] = []): GameRequest[] {
  run(model, FLY_SECONDS + CELEBRATION_PAUSE + RETURN_SECONDS + 0.2, requests);
  return requests;
}

const firstLetter = (plain: string) => plain[0];

describe("the word-reading Game's Challenge", () => {
  it("shows three different Words, the pictured one once, in branches leftward of the crow", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = create(seed).state();
      expect(s.phase).toBe("choosing");
      expect(s.choices).toHaveLength(CHOICE_COUNT);
      expect(new Set(s.choices.map((c) => c.word.plain)).size).toBe(CHOICE_COUNT);
      expect(s.choices.filter((c) => c.word.id === s.word.id)).toHaveLength(1);
      // Reading order: rightmost first, all left of the crow and inside the scene.
      for (let i = 1; i < s.choices.length; i++) expect(s.choices[i].x).toBeLessThan(s.choices[i - 1].x);
      for (const c of s.choices) {
        expect(c.x).toBeLessThan(SCENE.home.x - 100);
        expect(c.x).toBeGreaterThan(80);
        expect(c.y).toBeGreaterThan(80);
        expect(c.y).toBeLessThan(SCENE.height - 150);
      }
    }
  });

  it("says nothing when a Picture appears, so hearing it never gives the answer away", () => {
    const model = create(2);
    expect(says(model.takeRequests())).toEqual([]);
    crowTestDriver.solveStep(model);
    const requests = toNextChallenge(model);
    const word = model.state().word.id;
    // The last Word is said in its Celebration; the new one is not.
    expect(says(requests)).not.toContain(word);
  });

  it("writes the signs with Niqqud or without, as set", () => {
    const voweled = create(3, { niqqud: true }).state();
    for (const c of voweled.choices) expect(c.text).toBe(c.word.voweled);
    const plain = create(3, { niqqud: false }).state();
    for (const c of plain.choices) expect(c.text).toBe(c.word.plain);
  });

  it("a wrong Word greys out, is read aloud and costs nothing", () => {
    const model = create(4);
    const index = wrong(model);
    const said = model.state().choices[index].word.id;
    model.act({ kind: "pick", choice: index });
    const requests = model.takeRequests();
    expect(sounds(requests)).toEqual(["mistake"]);
    expect(says(requests)).toEqual([said]);
    const s = model.state();
    expect(s.choices[index].rejected).toBe(true);
    expect(s.phase).toBe("choosing");
    expect(s.progress.completed).toBe(0);
    expect(s.crow.doubt).toBeGreaterThan(0);
    // Picking it again does nothing.
    model.act({ kind: "pick", choice: index });
    expect(model.takeRequests()).toEqual([]);
  });

  it("gives the Hint after two wrong Words", () => {
    const model = create(5);
    model.act({ kind: "pick", choice: wrong(model) });
    expect(model.state().hint).toBe(false);
    model.act({ kind: "pick", choice: wrong(model) });
    expect(model.state().hint).toBe(true);
  });

  it("the right Word sends the crow flying there; it lands, celebrates and says the Word after the chime", () => {
    const model = create(6);
    const index = right(model);
    const target = model.state().choices[index];
    model.act({ kind: "pick", choice: index });
    expect(sounds(model.takeRequests())).toEqual(["jump"]);
    expect(model.state().phase).toBe("flying");
    run(model, FLY_SECONDS / 2);
    const mid = model.state().crow;
    expect(mid.flying).toBe(true);
    expect(mid.x).toBeLessThan(SCENE.home.x);
    expect(mid.x).toBeGreaterThan(target.x);

    const landing = run(model, FLY_SECONDS / 2 + 0.05);
    expect(model.state().phase).toBe("celebrating");
    expect(model.state().crow).toMatchObject({ x: target.x, y: target.y, flying: false });
    expect(sounds(landing)).toEqual(["challenge-complete"]);
    expect(says(landing)).toEqual([]);
    expect(model.state().progress.completed).toBe(1);

    const after = run(model, CHIME_SECONDS);
    expect(says(after)).toEqual([target.word.id]);
  });

  it("after the Celebration, the crow flies home and new signs appear", () => {
    const model = create(7);
    const first = model.state().word.id;
    crowTestDriver.solveStep(model);
    run(model, CELEBRATION_PAUSE + 0.05);
    const s = model.state();
    expect(s.phase).toBe("returning");
    expect(s.word.id).not.toBe(first);
    expect(s.leaving).toHaveLength(CHOICE_COUNT);
    run(model, RETURN_SECONDS);
    const back = model.state();
    expect(back.phase).toBe("choosing");
    expect(back.crow).toMatchObject({ x: SCENE.home.x, y: SCENE.home.y });
    expect(back.shown).toBe(1);
    expect(back.leaving).toEqual([]);
  });

  it("Space highlights a Word first, the arrows move the highlight, and the next Space picks it", () => {
    const model = create(8);
    model.act({ kind: "main-press" });
    expect(model.state().focused).toBe(0);
    for (let i = 0; i < right(model); i++) model.act({ kind: "move", direction: "next" });
    expect(model.state().focused).toBe(right(model));
    model.act({ kind: "main-press" });
    expect(model.state().phase).toBe("flying");
  });
});

describe("the word-reading Game's similar Words", () => {
  const all = contentBank.words();

  it("easy: other first letters, about the same length", () => {
    for (const word of all) {
      const decoys = pickDecoys(word, all, false, seededRandom(word.plain.length));
      expect(decoys).toHaveLength(CHOICE_COUNT - 1);
      for (const d of decoys) {
        expect(firstLetter(d.plain)).not.toBe(firstLetter(word.plain));
        expect(Math.abs(d.plain.length - word.plain.length)).toBeLessThanOrEqual(2);
      }
    }
  });

  it("hard: mostly the same first letter, so the Player reads past it", () => {
    let same = 0;
    let total = 0;
    for (const word of all) {
      const decoys = pickDecoys(word, all, true, seededRandom(3));
      expect(decoys).toHaveLength(CHOICE_COUNT - 1);
      expect(new Set(decoys.map((d) => d.plain)).size).toBe(decoys.length);
      for (const d of decoys) {
        expect(d.plain).not.toBe(word.plain);
        total++;
        if (firstLetter(d.plain) === firstLetter(word.plain)) same++;
      }
    }
    expect(same / total).toBeGreaterThan(0.5);
  });

  it("automatic starts easy and turns hard after a few first-try answers", () => {
    const model = create(9);
    const startsAlike = () => {
      const s = model.state();
      return s.choices.filter((c) => c.word.id !== s.word.id && firstLetter(c.word.plain) === firstLetter(s.word.plain)).length;
    };
    expect(startsAlike()).toBe(0);
    for (let i = 0; i < 3; i++) {
      crowTestDriver.solveStep(model);
      toNextChallenge(model);
    }
    let alike = 0;
    for (let i = 0; i < 4; i++) {
      alike += startsAlike();
      crowTestDriver.solveStep(model);
      toNextChallenge(model);
    }
    expect(alike).toBeGreaterThan(0);
  });

  it("a Difficulty change applies at once to an untried Challenge", () => {
    const model = create(10, { difficulty: "easy" });
    const word = model.state().word.id;
    model.configure({ difficulty: "hard" });
    expect(model.state().word.id).toBe(word);
    expect(model.state().choices.filter((c) => c.word.id === word)).toHaveLength(1);
  });
});

describe("the word-reading Game's Round", () => {
  it("a missed Word comes back a few Challenges later", () => {
    const model = create(11);
    const missed = model.state().word.id;
    model.act({ kind: "pick", choice: wrong(model) });
    crowTestDriver.solveStep(model);
    const seen: string[] = [];
    for (let i = 0; i < RETRY_AFTER; i++) {
      toNextChallenge(model);
      seen.push(model.state().word.id);
      if (i < RETRY_AFTER - 1) crowTestDriver.solveStep(model);
    }
    expect(seen.slice(0, -1)).not.toContain(missed);
    expect(seen.at(-1)).toBe(missed);
    expect(model.state().retry).toBe(true);
  });

  it("a Word missed near the end comes back before the Round is over", () => {
    const model = create(12);
    // The third Challenge from the end.
    for (let i = 0; i < CHALLENGES_PER_ROUND - 3; i++) {
      crowTestDriver.solveStep(model);
      toNextChallenge(model);
    }
    const missed = model.state().word.id;
    model.act({ kind: "pick", choice: wrong(model) });
    crowTestDriver.solveStep(model);
    toNextChallenge(model);
    expect(model.state().word.id).not.toBe(missed);
    crowTestDriver.solveStep(model);
    toNextChallenge(model);
    expect(model.state().word.id).toBe(missed);
    expect(model.state().progress.completed).toBe(CHALLENGES_PER_ROUND - 1);
  });

  it(`ends after ${CHALLENGES_PER_ROUND} Challenges with a Round Celebration, and another Round can start`, () => {
    const model = create(13);
    const requests: GameRequest[] = [];
    for (let i = 0; i < CHALLENGES_PER_ROUND; i++) {
      crowTestDriver.solveStep(model);
      if (i < CHALLENGES_PER_ROUND - 1) toNextChallenge(model, requests);
    }
    run(model, CELEBRATION_PAUSE + 0.1, requests);
    expect(model.state().roundOver).toBe(true);
    expect(model.state().celebration).toBe("round");
    expect(sounds(requests)).toContain("round-complete");
    model.nextRound();
    expect(model.state().roundOver).toBe(false);
    expect(model.state().progress).toEqual({ completed: 0, total: CHALLENGES_PER_ROUND });
    run(model, RETURN_SECONDS + 0.1);
    expect(model.state().phase).toBe("choosing");
  });

  it("two Challenges in a row never show the same Picture", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const model = create(seed);
      let last = model.state().word.id;
      for (let i = 0; i < CHALLENGES_PER_ROUND - 1; i++) {
        crowTestDriver.solveStep(model);
        toNextChallenge(model);
        expect(model.state().word.id).not.toBe(last);
        last = model.state().word.id;
      }
    }
  });
});
