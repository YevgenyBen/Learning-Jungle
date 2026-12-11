/**
 * The addition Game's rules: an addition Question (3 + 2 = ?) is shown on
 * a sign, with paw prints under each addend so a Player who can't add yet
 * can count them all. Numeral Choices sit on rocks below, and the tiger
 * waits on a ledge at the left, where the Player's reading eye ends up.
 * The Player taps a Choice and the tiger leaps onto that rock: the right
 * sum and it roars, a wrong one and it hops back with nothing lost. No
 * drawing, DOM or sound here (see ../contract.ts).
 */
import { CHIME_SECONDS, type CreateGameModel, type GameModel, type GameRequest, type GameSettings, type GameState } from "../contract";
import { between, shuffled } from "../random";

/** How long the tiger's leap onto a rock takes, before the pick is judged. */
export const LEAP_SECONDS = 0.55;
/** After the right sum is picked, this long passes before the next Challenge. */
export const CELEBRATION_PAUSE = 2; // s
/** How long the tiger looks puzzled after a wrong sum (it hops back meanwhile). */
const DOUBT_SECONDS = 0.7;

export const CHALLENGES_PER_ROUND = 8;
/** After this many wrong sums in one Challenge, the Hint counts the paws and lights the right sum. */
const HINT_AFTER_MISTAKES = 2;
/** How many numeral Choices the Player picks the sum from. */
export const CHOICE_COUNT = 3;
/** A missed Question comes back after at least this many other Challenges. */
const COME_BACK_AFTER = 2;

/** The sums each Difficulty asks for. Both addends are always at least 1. */
export const RANGES = {
  five: { min: 2, max: 5 },
  ten: { min: 4, max: 10 },
} as const;
const STEPS: readonly (keyof typeof RANGES)[] = ["five", "ten"];
/** Automatic starts at sums up to 5 and moves up after this many first-try answers. */
const FIRST_TRIES_PER_STEP = 3;

export type TigerDifficulty = "automatic" | keyof typeof RANGES;
const isTigerDifficulty = (difficulty: string | undefined): difficulty is TigerDifficulty =>
  difficulty === "automatic" || (difficulty !== undefined && Object.hasOwn(RANGES, difficulty));

/** An addition Question: `a + b`, with `a` written first (left). */
export interface Question {
  readonly a: number;
  readonly b: number;
}

/** A numeral Choice for the sum. */
export interface NumberChoice {
  readonly value: number;
  /** Picked while it was not the sum: it stays, greyed. */
  readonly rejected: boolean;
}

/**
 * - answering: the Question is up; the Player picks a Choice.
 * - leaping: the tiger is in the air towards the picked Choice (`target`).
 * - celebrating: the right sum was picked; the Challenge Celebration runs.
 */
export type TigerPhase = "answering" | "leaping" | "celebrating";

export interface TigerState extends GameState {
  /** Game time in seconds. */
  readonly time: number;
  readonly phase: TigerPhase;
  /** Which Challenge of the Round this is (1 for the first): views key their entrances on it. */
  readonly number: number;
  readonly question: Question;
  /** The right Choice: a + b. */
  readonly sum: number;
  /** Whether this Question was missed earlier in the Round and has come back. */
  readonly again: boolean;
  /** The numeral Choices in reading order. */
  readonly choices: readonly NumberChoice[];
  /** Index into `choices` the tiger is leaping to or standing on, or null when it is on its ledge. */
  readonly target: number | null;
  /** Index into `choices` the keyboard has highlighted, or null. */
  readonly focused: number | null;
  /** Seconds left of the tiger's puzzled look after a wrong sum. */
  readonly doubt: number;
}

export type TigerModel = GameModel<TigerState>;

type MutableChoice = { -readonly [K in keyof NumberChoice]: NumberChoice[K] };

export const createTigerModel: CreateGameModel<TigerState, TigerDifficulty> = ({ settings, content, random }) => {
  let current: GameSettings<TigerDifficulty> = { niqqud: settings.niqqud, difficulty: settings.difficulty };
  /** Challenges answered right on the first try since the model was made: automatic follows these. */
  let firstTries = 0;
  const range = () =>
    RANGES[
      current.difficulty === "automatic"
        ? STEPS[Math.min(STEPS.length - 1, Math.floor(firstTries / FIRST_TRIES_PER_STEP))]
        : current.difficulty
    ];

  let time = 0;
  let phase: TigerPhase = "answering";
  let inPhase = 0;
  let completed = 0;
  let number = 1;
  let roundOver = false;
  let mistakes = 0;
  let doubt = 0;
  let focused: number | null = null;
  let target: number | null = null;
  /** Whether this Celebration has said the sum yet (it waits for the chime). */
  let sumSaid = false;
  let requests: GameRequest[] = [];
  const emit = (request: GameRequest) => requests.push(request);

  let question: Question = { a: 1, b: 1 };
  let again = false;
  let choices: MutableChoice[] = [];
  /** Questions missed this Round, waiting to come back, with the Challenge number they were missed at. */
  let missed: { question: Question; at: number }[] = [];

  const sum = () => question.a + question.b;
  const same = (p: Question, q: Question) => p.a === q.a && p.b === q.b;

  /** A fresh Question in range, never the last one's sum, so two in a row always differ. */
  function freshQuestion(last: Question | null): Question {
    const { min, max } = range();
    for (let tries = 0; ; tries++) {
      const total = Math.floor(between(random, min, max + 1));
      const a = Math.floor(between(random, 1, total));
      const q = { a, b: total - a };
      if (!last || tries > 20 || (total !== last.a + last.b && !same(q, last))) return q;
    }
  }

  function newChallenge(last: Question | null = null): void {
    const due = missed.findIndex((m) => number - m.at > COME_BACK_AFTER);
    // The Round's last Challenge brings back a missed Question even if it was missed only just now.
    const lastChance = number === CHALLENGES_PER_ROUND && missed.length > 0 && !same(missed[0].question, last ?? { a: 0, b: 0 });
    if (due >= 0 || lastChance) {
      const [back] = missed.splice(due >= 0 ? due : 0, 1);
      question = back.question;
      again = true;
    } else {
      question = freshQuestion(last);
      again = false;
    }
    choices = newChoices();
    focused = null;
    target = null;
    mistakes = 0;
    doubt = 0;
    phase = "answering";
    inPhase = 0;
    sayQuestion();
  }

  /** "Three plus two": the first number cuts off whatever was being said, the rest queue behind it. */
  function sayQuestion(): void {
    const a = content.number(question.a);
    const b = content.number(question.b);
    if (!a || !b) return;
    emit({ kind: "say", item: a, interrupt: true });
    emit({ kind: "say", item: content.plus(), interrupt: false });
    emit({ kind: "say", item: b, interrupt: false });
  }

  /** The sum and its two closest neighbours, all at least 1, in a random reading order. */
  function newChoices(): MutableChoice[] {
    const total = sum();
    const near = shuffled(random, [-2, -1, 1, 2].map((d) => total + d).filter((v) => v >= 1));
    // Prefer the closest neighbours: they make the Player count, not guess.
    near.sort((x, y) => Math.abs(x - total) - Math.abs(y - total));
    return shuffled(random, [total, ...near.slice(0, CHOICE_COUNT - 1)]).map((value) => ({ value, rejected: false }));
  }

  function pick(index: number): void {
    if (phase !== "answering") return;
    const choice = choices[index];
    if (!choice || choice.rejected) return;
    target = index;
    focused = null;
    emit({ kind: "sound", effect: "jump" });
    begin("leaping");
  }

  /** The tiger has landed on the picked rock. */
  function land(): void {
    const choice = choices[target!];
    if (choice.value !== sum()) {
      choice.rejected = true;
      // Missed once: it comes back later in the Round (only once on the list).
      if (mistakes === 0 && !missed.some((m) => same(m.question, question))) missed.push({ question, at: number });
      mistakes++;
      doubt = DOUBT_SECONDS;
      target = null;
      emit({ kind: "sound", effect: "mistake" });
      begin("answering");
      return;
    }
    completed++;
    if (mistakes === 0) firstTries++;
    begin("celebrating");
    // The chime rings at once; the sum is said once it has rung out (see step).
    sumSaid = false;
    emit({ kind: "sound", effect: "challenge-complete" });
    emit({ kind: "celebrate", celebration: "challenge" });
  }

  const live = (i: number) => choices[i] !== undefined && !choices[i].rejected;
  function firstLive(from: number, by: number): number | null {
    for (let i = from; i >= 0 && i < choices.length; i += by) if (live(i)) return i;
    return null;
  }
  function move(direction: "next" | "previous"): void {
    if (phase !== "answering") return;
    const by = direction === "next" ? 1 : -1;
    if (focused === null) {
      focused = firstLive(by === 1 ? 0 : choices.length - 1, by);
      return;
    }
    const next = firstLive(focused + by, by);
    if (next !== null) focused = next;
  }

  function begin(next: TigerPhase): void {
    phase = next;
    inPhase = 0;
  }

  function step(dt: number): void {
    time += dt;
    inPhase += dt;
    doubt = Math.max(0, doubt - dt);
    if (phase === "leaping" && inPhase >= LEAP_SECONDS) land();
    else if (phase === "celebrating") {
      if (!sumSaid && inPhase >= CHIME_SECONDS) {
        sumSaid = true;
        const spoken = content.number(sum());
        if (spoken) emit({ kind: "say", item: spoken, interrupt: true });
      }
      if (!roundOver && inPhase >= CELEBRATION_PAUSE) {
        if (completed < CHALLENGES_PER_ROUND) {
          const last = question;
          number++;
          newChallenge(last);
        } else {
          roundOver = true;
          emit({ kind: "celebrate", celebration: "round" });
          emit({ kind: "sound", effect: "round-complete" });
        }
      }
    }
  }

  newChallenge();

  return {
    state: () => ({
      progress: { completed, total: CHALLENGES_PER_ROUND },
      hint: mistakes >= HINT_AFTER_MISTAKES,
      celebration: roundOver ? "round" : phase === "celebrating" ? "challenge" : null,
      roundOver,
      time,
      phase,
      number,
      question: { ...question },
      sum: sum(),
      again,
      choices: choices.map((c) => ({ ...c })),
      target,
      focused,
      doubt,
    }),
    act: (action) => {
      if (action.kind === "pick") pick(action.choice);
      else if (action.kind === "move") move(action.direction);
      else if (action.kind === "main-press" && phase === "answering") {
        // The first press highlights a Choice and the next picks it.
        if (focused === null) focused = firstLive(0, 1);
        else pick(focused);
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
      const last = question;
      roundOver = false;
      completed = 0;
      number = 1;
      missed = [];
      newChallenge(last);
    },
    configure: (changes) => {
      if (changes.niqqud !== undefined) current = { ...current, niqqud: changes.niqqud };
      const { difficulty } = changes;
      if (!isTigerDifficulty(difficulty) || difficulty === current.difficulty) return;
      current = { ...current, difficulty };
      // A change applies at once to a Challenge not yet tried; one under way is left alone.
      if (phase === "answering" && mistakes === 0) newChallenge(question);
    },
  };
};
