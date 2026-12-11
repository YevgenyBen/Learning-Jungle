/**
 * The word-reading Game's rules: a crow sits on a branch at the right of
 * the scene, where Hebrew reading starts. A Word's Picture is shown, and
 * ahead of the crow, leftward, hang three word signs on three branches:
 * the Choices. One is the pictured Word; the other two are Words that look
 * like it. The Player reads them and picks the right one, and the crow
 * flies there. No drawing, DOM or sound here (see ../contract.ts).
 *
 * Nothing is said when a Picture appears: hearing the Word would give the
 * answer away. A wrong sign is read aloud as it greys out, and the right
 * Word is said in the Celebration.
 *
 * The scene is in logical pixels (SCENE) and y grows downward.
 */
import type { Word } from "@/content";
import { CHIME_SECONDS, type CreateGameModel, type GameModel, type GameRequest, type GameSettings, type GameState } from "../contract";
import { between, shuffled, type Random } from "../random";
import { createWordBag } from "../wordBag";

export const SCENE = {
  width: 900,
  height: 360,
  /** Where the crow sits on its own branch while the Player chooses. */
  home: { x: 800, y: 150 },
} as const;

/** The Choices' branches, in reading order (rightmost first). */
const CHOICE_X = [570, 370, 170] as const;
/** How far a branch may stand from its even spot, so a row never looks ruled. */
const CHOICE_JITTER = 14;
/** Where on a branch the crow lands: always well inside the scene. */
const PERCH_Y = { min: 120, max: 175 };

/** The crow's flight onto the chosen branch. */
export const FLY_SECONDS = 0.8;
/** How far above the higher of the two branches the flight's arc rises. */
const FLY_ARC = 70;
/** After the crow has landed on the right Word, this long passes before it flies home. */
export const CELEBRATION_PAUSE = 2.2; // s
/** The crow flies home and the next Challenge's signs appear in this long. */
export const RETURN_SECONDS = 0.9;
/** The new signs appear over the last part of the return. */
const APPEAR_FROM = 0.4;
/** How long the crow looks puzzled after a wrong Choice. */
const DOUBT_SECONDS = 0.7;

export const CHALLENGES_PER_ROUND = 8;
/** How many word signs the Player picks from. */
export const CHOICE_COUNT = 3;
/** After this many wrong Choices in one Challenge, the Hint highlights the right one. */
const HINT_AFTER_MISTAKES = 2;
/** A Word the Player missed comes back this many Challenges later. */
export const RETRY_AFTER = 3;
/** Automatic moves from easy to hard after this many first-try answers. */
const FIRST_TRIES_TO_HARD = 3;

export const DIFFICULTIES = ["automatic", "easy", "hard"] as const;
export type CrowDifficulty = (typeof DIFFICULTIES)[number];
const isCrowDifficulty = (difficulty: string | undefined): difficulty is CrowDifficulty =>
  (DIFFICULTIES as readonly (string | undefined)[]).includes(difficulty);

/** A word sign on a branch: one Choice. */
export interface WordSign {
  readonly word: Word;
  /** The Word as the sign shows it, with or without Niqqud. */
  readonly text: string;
  /** Where the crow lands on its branch. */
  readonly x: number;
  readonly y: number;
  /** Picked while it was not the pictured Word: it stays, greyed. */
  readonly rejected: boolean;
}

/**
 * - choosing: the Player picks a word sign.
 * - flying: the crow is on its way to the right sign.
 * - celebrating: the crow has landed; the Challenge Celebration runs (and after the last, the Round is over).
 * - returning: the crow flies home and the next Challenge's signs appear.
 */
export type CrowPhase = "choosing" | "flying" | "celebrating" | "returning";

export interface CrowState extends GameState {
  /** Game time in seconds. */
  readonly time: number;
  readonly phase: CrowPhase;
  /** Which Challenge since the model was made (1 for the first): views key their entrances on it. */
  readonly number: number;
  /** The pictured Word: the right Choice. */
  readonly word: Word;
  /** Whether the pictured Word came back because it was missed earlier. */
  readonly retry: boolean;
  /** The word signs in reading order: `pick` counts in this order. */
  readonly choices: readonly WordSign[];
  /** 0 while the signs are hidden, 1 once they have fully appeared. */
  readonly shown: number;
  /** While the crow flies home, the last Challenge's signs, fading out. */
  readonly leaving: readonly WordSign[];
  /** 1 as the leaving signs start to fade, 0 once they are gone. */
  readonly leavingShown: number;
  /** Index into `choices` the keyboard has highlighted, or null before the arrows or Space are used. */
  readonly focused: number | null;
  readonly crow: {
    readonly x: number;
    readonly y: number;
    readonly flying: boolean;
    /** Seconds left of its puzzled look after a wrong Choice. */
    readonly doubt: number;
  };
}

export type CrowModel = GameModel<CrowState>;

const FINAL_FORMS: Readonly<Record<string, string>> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };
const lettersOf = (word: Word) => [...word.plain].map((c) => FINAL_FORMS[c] ?? c);

/** How much `other` looks like `word` on the page: same first letter, shared letters, similar length. */
export function likeness(word: Word, other: Word): number {
  const a = lettersOf(word);
  const b = lettersOf(other);
  const left = b.slice();
  let shared = 0;
  for (const letter of a) {
    const i = left.indexOf(letter);
    if (i >= 0) {
      shared++;
      left.splice(i, 1);
    }
  }
  return (a[0] === b[0] ? 3 : 0) + shared - Math.abs(a.length - b.length);
}

/**
 * Two (or `count`) Words to stand beside `word`. Easy: Words of about the
 * same length that start with another letter, so the first letter is
 * enough. Hard: the Words most like it, usually with the same first letter,
 * so the Player reads past it. Never a Word spelt the same.
 */
export function pickDecoys(word: Word, all: readonly Word[], hard: boolean, random: Random, count = CHOICE_COUNT - 1): Word[] {
  const first = lettersOf(word)[0];
  const others = all.filter((w) => w.plain !== word.plain);
  if (hard) {
    // Words with the same first letter come first, then the ones most like it.
    const ranked = (words: readonly Word[]) => shuffled(random, words).sort((x, y) => likeness(word, y) - likeness(word, x));
    const sameStart = ranked(others.filter((w) => lettersOf(w)[0] === first));
    const otherStart = ranked(others.filter((w) => lettersOf(w)[0] !== first));
    const chosen = shuffled(random, sameStart.slice(0, count + 1)).slice(0, count);
    return [...chosen, ...otherStart.slice(0, count - chosen.length)];
  }
  const otherStart = others.filter((w) => lettersOf(w)[0] !== first);
  const length = lettersOf(word).length;
  for (const reach of [1, 2, Infinity]) {
    const near = otherStart.filter((w) => Math.abs(lettersOf(w).length - length) <= reach);
    if (near.length >= count) return shuffled(random, near).slice(0, count);
  }
  return shuffled(random, otherStart).slice(0, count);
}

type MutableSign = { -readonly [K in keyof WordSign]: WordSign[K] };

const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export const createCrowModel: CreateGameModel<CrowState, CrowDifficulty> = ({ settings, content, random }) => {
  let current: GameSettings<CrowDifficulty> = { niqqud: settings.niqqud, difficulty: settings.difficulty };
  /** Challenges answered right on the first try since the model was made: automatic follows these. */
  let firstTries = 0;
  const hard = () => (current.difficulty === "automatic" ? firstTries >= FIRST_TRIES_TO_HARD : current.difficulty === "hard");
  const all = content.words();
  const bag = createWordBag(all, random);
  /** Missed Words waiting to come back, and the Challenge number they are due at. */
  let retries: { word: Word; due: number }[] = [];

  let time = 0;
  let phase: CrowPhase = "choosing";
  let inPhase = 0;
  let number = 1;
  /** The number of the Round's first Challenge. */
  let roundFirst = 1;
  let completed = 0;
  let roundOver = false;
  let mistakes = 0;
  let focused: number | null = null;
  let doubt = 0;
  let wordSaid = false;
  let requests: GameRequest[] = [];
  const emit = (request: GameRequest) => requests.push(request);

  let word: Word = bag.next();
  let retry = false;
  let choices: MutableSign[] = newChoices();
  let shown = 1;
  let leaving: MutableSign[] = [];
  let leavingShown = 0;
  /** The branch the crow is flying to or has landed on, and where it flew from. */
  let target: MutableSign | null = null;
  let from: { x: number; y: number } = SCENE.home;

  /** The next Word: a missed one that is due, else a fresh one (never the Word just played). */
  function nextWord(): void {
    const last = word;
    const due = retries.findIndex((r) => r.due <= number && r.word.id !== last.id);
    if (due >= 0) {
      word = retries.splice(due, 1)[0].word;
      retry = true;
      return;
    }
    retry = false;
    do word = bag.next();
    while (word.id === last.id && all.length > 1);
    // A fresh Word that is also waiting to come back is played now instead.
    retries = retries.filter((r) => r.word.id !== word.id);
  }

  function newChoices(): MutableSign[] {
    const words = shuffled(random, [word, ...pickDecoys(word, all, hard(), random)]);
    return words.map((w, i) => ({
      word: w,
      text: content.spelling(w, current).text,
      x: CHOICE_X[i] + between(random, -CHOICE_JITTER, CHOICE_JITTER),
      y: between(random, PERCH_Y.min, PERCH_Y.max),
      rejected: false,
    }));
  }

  const live = (i: number) => choices[i] !== undefined && !choices[i].rejected;
  function firstLive(start: number, by: number): number | null {
    for (let i = start; i >= 0 && i < choices.length; i += by) if (live(i)) return i;
    return null;
  }

  function choose(index: number): void {
    if (phase !== "choosing") return;
    const sign = choices[index];
    if (!sign || sign.rejected) return;
    if (sign.word.id !== word.id) {
      sign.rejected = true;
      mistakes++;
      doubt = DOUBT_SECONDS;
      emit({ kind: "sound", effect: "mistake" });
      // The wrong sign is read aloud, so the Player hears what it says.
      emit({ kind: "say", item: sign.word, interrupt: true });
      if (focused === index) focused = firstLive(0, 1);
      return;
    }
    target = sign;
    from = SCENE.home;
    focused = null;
    begin("flying");
    emit({ kind: "sound", effect: "jump" });
  }

  function move(direction: "next" | "previous"): void {
    if (phase !== "choosing") return;
    const by = direction === "next" ? 1 : -1;
    if (focused === null) {
      focused = firstLive(by === 1 ? 0 : choices.length - 1, by);
      return;
    }
    const next = firstLive(focused + by, by);
    if (next !== null) focused = next;
  }

  function begin(next: CrowPhase): void {
    phase = next;
    inPhase = 0;
  }

  function land(): void {
    completed++;
    if (mistakes === 0) firstTries++;
    // A Word the Player struggled with comes back a little later, in this Round if there is room.
    else if (!retries.some((r) => r.word.id === word.id)) {
      // At least one other Word comes between; missed too near the end, it comes early next Round.
      const lastOfRound = roundFirst + CHALLENGES_PER_ROUND - 1;
      const due = number + 2 <= lastOfRound ? Math.min(number + RETRY_AFTER, lastOfRound) : number + RETRY_AFTER;
      retries.push({ word, due });
    }
    mistakes = 0;
    doubt = 0;
    wordSaid = false;
    begin("celebrating");
    emit({ kind: "sound", effect: "challenge-complete" });
    emit({ kind: "celebrate", celebration: "challenge" });
  }

  function startReturn(): void {
    if (target) from = { x: target.x, y: target.y };
    target = null;
    number++;
    nextWord();
    leaving = choices;
    leavingShown = 1;
    choices = newChoices();
    shown = 0;
    focused = null;
    begin("returning");
  }

  function step(dt: number): void {
    time += dt;
    inPhase += dt;
    doubt = Math.max(0, doubt - dt);
    if (phase === "flying" && inPhase >= FLY_SECONDS) land();
    else if (phase === "celebrating" && !wordSaid && inPhase >= CHIME_SECONDS) {
      wordSaid = true;
      emit({ kind: "say", item: word, interrupt: true });
    } else if (phase === "celebrating" && !roundOver && inPhase >= CELEBRATION_PAUSE) {
      if (completed < CHALLENGES_PER_ROUND) startReturn();
      else {
        roundOver = true;
        emit({ kind: "celebrate", celebration: "round" });
        emit({ kind: "sound", effect: "round-complete" });
      }
    } else if (phase === "returning") {
      const t = clamp01(inPhase / RETURN_SECONDS);
      shown = clamp01((t - APPEAR_FROM) / (1 - APPEAR_FROM));
      leavingShown = 1 - clamp01(t / APPEAR_FROM);
      if (t >= 1) {
        leaving = [];
        from = SCENE.home;
        begin("choosing");
      }
    }
  }

  function crowPosition(): { x: number; y: number } {
    if (phase === "celebrating" && target) return { x: target.x, y: target.y };
    const to = phase === "flying" && target ? target : phase === "returning" ? SCENE.home : null;
    if (!to) return { ...SCENE.home };
    const t = easeInOut(clamp01(inPhase / (phase === "flying" ? FLY_SECONDS : RETURN_SECONDS)));
    // An arc through both branches, rising about FLY_ARC above the higher one.
    const arc = FLY_ARC + Math.abs(to.y - from.y) / 2;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t - 4 * arc * t * (1 - t) };
  }

  return {
    state: () => ({
      progress: { completed, total: CHALLENGES_PER_ROUND },
      hint: mistakes >= HINT_AFTER_MISTAKES,
      celebration: roundOver ? "round" : phase === "celebrating" ? "challenge" : null,
      roundOver,
      time,
      phase,
      number,
      word,
      retry,
      choices: choices.map((c) => ({ ...c })),
      shown,
      leaving: leaving.map((c) => ({ ...c })),
      leavingShown,
      focused,
      crow: { ...crowPosition(), flying: phase === "flying" || phase === "returning", doubt },
    }),
    act: (action) => {
      if (action.kind === "pick") choose(action.choice);
      else if (action.kind === "move") move(action.direction);
      else if (action.kind === "main-press" && phase === "choosing") {
        // Space flies to the highlighted sign; the first press only highlights one.
        if (focused === null) focused = firstLive(0, 1);
        else choose(focused);
      }
    },
    advance: (seconds) => {
      let left = seconds;
      while (left > 1e-9) {
        const dt = Math.min(left, 1 / 30);
        step(dt);
        left -= dt;
      }
    },
    takeRequests: () => {
      const taken = requests;
      requests = [];
      return taken;
    },
    nextRound: () => {
      if (!roundOver) return;
      // Missed Words still waiting, and how hard automatic has got, carry on.
      roundOver = false;
      completed = 0;
      startReturn();
      roundFirst = number;
    },
    configure: (changes) => {
      if (changes.niqqud !== undefined) current = { ...current, niqqud: changes.niqqud };
      const { difficulty } = changes;
      if (!isCrowDifficulty(difficulty) || difficulty === current.difficulty) return;
      current = { ...current, difficulty };
      // A change applies at once to a Challenge the Player has not tried yet.
      if (phase === "choosing" && mistakes === 0) {
        choices = newChoices();
        focused = null;
      }
    },
  };
};
