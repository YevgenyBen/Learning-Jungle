import { describe, expect, it } from "vitest";
import { contentBank } from "@/content";
import { CHIME_SECONDS, type GameRequest, type GameSettings } from "../contract";
import { seededRandom } from "../random";
import {
  CELEBRATION_PAUSE,
  CHALLENGES_PER_ROUND,
  CHOICE_COUNT,
  createTigerModel,
  LEAP_SECONDS,
  RANGES,
  type TigerDifficulty,
  type TigerModel,
} from "./model";
import { tigerTestDriver } from "./testDriver";

// The addition Game Model, driven only by Player actions and time.

const STEP = 1 / 60;

function create(seed = 1, settings: Partial<GameSettings<TigerDifficulty>> = {}): TigerModel {
  return createTigerModel({
    settings: { niqqud: true, difficulty: "automatic", ...settings },
    content: contentBank,
    random: seededRandom(seed),
  });
}

function run(model: TigerModel, seconds: number, requests: GameRequest[] = []): GameRequest[] {
  for (let t = 0; t < seconds; t += STEP) {
    model.advance(STEP);
    requests.push(...model.takeRequests());
  }
  return requests;
}

const says = (requests: GameRequest[]) => requests.flatMap((r) => (r.kind === "say" ? [r.item.id] : []));
const sounds = (requests: GameRequest[]) => requests.flatMap((r) => (r.kind === "sound" ? [r.effect] : []));
const rightChoice = (model: TigerModel) => model.state().choices.findIndex((c) => c.value === model.state().sum);
const wrongChoice = (model: TigerModel) =>
  model.state().choices.findIndex((c) => c.value !== model.state().sum && !c.rejected);

/** Picks a Choice and lets the tiger land. */
function leapTo(model: TigerModel, choice: number, requests: GameRequest[] = []): GameRequest[] {
  model.act({ kind: "pick", choice });
  return run(model, LEAP_SECONDS + 0.05, requests);
}
function solve(model: TigerModel): void {
  leapTo(model, rightChoice(model));
  run(model, CELEBRATION_PAUSE);
}

describe("the addition Game's Question", () => {
  it("adds two numbers of at least 1 whose sum is in range", () => {
    for (const difficulty of ["five", "ten"] as const) {
      for (let seed = 1; seed <= 30; seed++) {
        const s = create(seed, { difficulty }).state();
        expect(s.question.a).toBeGreaterThanOrEqual(1);
        expect(s.question.b).toBeGreaterThanOrEqual(1);
        expect(s.sum).toBe(s.question.a + s.question.b);
        expect(s.sum).toBeGreaterThanOrEqual(RANGES[difficulty].min);
        expect(s.sum).toBeLessThanOrEqual(RANGES[difficulty].max);
      }
    }
  });

  it("offers the sum and close neighbours, all different and at least 1", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = create(seed).state();
      const values = s.choices.map((c) => c.value);
      expect(values).toHaveLength(CHOICE_COUNT);
      expect(new Set(values).size).toBe(CHOICE_COUNT);
      expect(values).toContain(s.sum);
      for (const v of values) {
        expect(v).toBeGreaterThanOrEqual(1);
        expect(Math.abs(v - s.sum)).toBeLessThanOrEqual(2);
      }
    }
  });

  it("is read aloud as it appears: the first number, 'plus', the second", () => {
    const model = create(3);
    const { a, b } = model.state().question;
    const requests = model.takeRequests();
    expect(says(requests)).toEqual([`number-${a}`, "math-plus", `number-${b}`]);
    const interrupts = requests.flatMap((r) => (r.kind === "say" ? [r.interrupt] : []));
    expect(interrupts).toEqual([true, false, false]);
  });

  it("never has the same sum twice in a row", () => {
    const model = create(5, { difficulty: "five" });
    let last = model.state().sum;
    for (let i = 0; i < CHALLENGES_PER_ROUND - 1; i++) {
      solve(model);
      expect(model.state().sum).not.toBe(last);
      last = model.state().sum;
    }
  });
});

describe("picking a Choice", () => {
  it("sends the tiger leaping to it, and judges it once it lands", () => {
    const model = create(1);
    model.takeRequests();
    model.act({ kind: "pick", choice: rightChoice(model) });
    expect(model.state().phase).toBe("leaping");
    expect(model.state().target).toBe(rightChoice(model));
    expect(sounds(model.takeRequests())).toEqual(["jump"]);
    // Nothing else can be picked mid-air.
    model.act({ kind: "pick", choice: wrongChoice(model) });
    expect(model.state().target).toBe(rightChoice(model));
    expect(model.state().progress.completed).toBe(0);

    run(model, LEAP_SECONDS + 0.05);
    expect(model.state().phase).toBe("celebrating");
    expect(model.state().progress.completed).toBe(1);
  });

  it("the right sum: the chime, then the sum said after the chime", () => {
    const model = create(2);
    model.takeRequests();
    const requests = leapTo(model, rightChoice(model));
    expect(sounds(requests)).toContain("challenge-complete");
    expect(requests).toContainEqual({ kind: "celebrate", celebration: "challenge" });
    expect(says(requests)).toEqual([]);
    const later = run(model, CHIME_SECONDS + 0.05);
    expect(says(later)).toEqual([`number-${model.state().sum}`]);
  });

  it("a wrong sum costs nothing: it greys out, the tiger comes back, and the Player tries again", () => {
    const model = create(4);
    model.takeRequests();
    const wrong = wrongChoice(model);
    const requests = leapTo(model, wrong);
    expect(sounds(requests)).toEqual(["jump", "mistake"]);
    const s = model.state();
    expect(s.phase).toBe("answering");
    expect(s.target).toBeNull();
    expect(s.choices[wrong].rejected).toBe(true);
    expect(s.doubt).toBeGreaterThan(0);
    expect(s.progress.completed).toBe(0);

    // A greyed Choice does nothing.
    model.act({ kind: "pick", choice: wrong });
    expect(model.state().phase).toBe("answering");

    leapTo(model, rightChoice(model));
    expect(model.state().progress.completed).toBe(1);
  });

  it("shows the Hint after two wrong sums, not before", () => {
    const model = create(6, { difficulty: "ten" });
    // Ten has at least 2 wrong Choices.
    leapTo(model, wrongChoice(model));
    expect(model.state().hint).toBe(false);
    leapTo(model, wrongChoice(model));
    expect(model.state().hint).toBe(true);
    solve(model);
    expect(model.state().hint).toBe(false);
  });

  it("Space highlights a Choice, the arrows move it, and Space picks it", () => {
    const model = create(7);
    model.act({ kind: "main-press" });
    expect(model.state().focused).toBe(0);
    model.act({ kind: "move", direction: "next" });
    expect(model.state().focused).toBe(1);
    model.act({ kind: "main-press" });
    expect(model.state().phase).toBe("leaping");
    expect(model.state().target).toBe(1);
  });
});

describe("the Round", () => {
  it("has eight Challenges, then the Round Celebration", () => {
    const model = create(8);
    const requests: GameRequest[] = [];
    for (let i = 1; i <= CHALLENGES_PER_ROUND; i++) {
      expect(model.state().number).toBe(i);
      leapTo(model, rightChoice(model), requests);
      run(model, CELEBRATION_PAUSE, requests);
    }
    expect(model.state().roundOver).toBe(true);
    expect(model.state().progress).toEqual({ completed: CHALLENGES_PER_ROUND, total: CHALLENGES_PER_ROUND });
    expect(requests).toContainEqual({ kind: "celebrate", celebration: "round" });
    model.nextRound();
    expect(model.state().roundOver).toBe(false);
    expect(model.state().progress.completed).toBe(0);
  });

  it("brings a missed Question back later in the Round", () => {
    const model = create(9);
    const missed = model.state().question;
    leapTo(model, wrongChoice(model));
    solve(model);
    const seen = [];
    for (let i = 2; i <= CHALLENGES_PER_ROUND; i++) {
      seen.push({ ...model.state().question, again: model.state().again });
      solve(model);
    }
    const back = seen.filter((q) => q.again);
    expect(back).toEqual([{ ...missed, again: true }]);
    // Not straight away: at least two other Questions come first.
    expect(seen.findIndex((q) => q.again)).toBeGreaterThanOrEqual(2);
  });

  it("brings back a Question missed late in the Round as its last Challenge, but never straight after itself", () => {
    const model = create(10);
    for (let i = 1; i < CHALLENGES_PER_ROUND - 2; i++) solve(model);
    const missed = model.state().question;
    leapTo(model, wrongChoice(model));
    solve(model);
    expect(model.state().again).toBe(false);
    solve(model);
    expect(model.state().number).toBe(CHALLENGES_PER_ROUND);
    expect(model.state().again).toBe(true);
    expect(model.state().question).toEqual(missed);
  });

  it("automatic moves up to sums up to 10 after a few first-try answers", () => {
    const model = create(11);
    const sums: number[] = [];
    for (let i = 0; i < CHALLENGES_PER_ROUND; i++) {
      sums.push(model.state().sum);
      solve(model);
    }
    expect(sums.slice(0, 3).every((s) => s <= RANGES.five.max)).toBe(true);
    expect(sums.slice(3).every((s) => s >= RANGES.ten.min)).toBe(true);
  });

  it("a Difficulty change applies at once to an untried Question", () => {
    const model = create(12, { difficulty: "five" });
    model.configure({ difficulty: "ten" });
    for (let i = 0; i < 5; i++) {
      expect(model.state().sum).toBeGreaterThanOrEqual(RANGES.ten.min);
      solve(model);
    }
  });

  it("the test driver solves a whole Round", () => {
    const model = create(13);
    for (let i = 0; i < CHALLENGES_PER_ROUND; i++) tigerTestDriver.solveStep(model);
    run(model, CELEBRATION_PAUSE + 0.1);
    expect(model.state().roundOver).toBe(true);
  });
});
