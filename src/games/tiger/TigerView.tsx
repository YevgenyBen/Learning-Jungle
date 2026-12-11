"use client";

import { useEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { useTickSelector, type Ticks } from "@/frame/ticks";
import { RoundProgress } from "@/frame/RoundProgress";
import type { PlayerAction } from "../contract";
import type { GameViewProps } from "../definition";
import { LEAP_SECONDS, type TigerPhase, type TigerState } from "./model";
import styles from "./TigerView.module.css";

/** The scene in logical pixels; y grows downward. */
export const SCENE = { width: 900, height: 360 } as const;

/** Where the tiger waits: its ledge at the left, where the reading eye ends up. */
const HOME = { x: 120, y: 300 } as const;
/** The rocks' middles in reading order (rightmost first), and the height of their tops. */
const ROCK_X = [790, 600, 410] as const;
const ROCK_TOP = 262;

/** The addition Game's drawing: Round progress above the Question sign, the rocks and the tiger. */
export function TigerView({ ticks, act }: GameViewProps<TigerState>) {
  return (
    <div className={styles.view}>
      <div className={styles.top}>
        <RoundProgress ticks={ticks} className={styles.progress} />
      </div>
      <Scene ticks={ticks} act={act} />
    </div>
  );
}

interface SceneView {
  readonly number: number;
  readonly phase: TigerPhase;
  readonly a: number;
  readonly b: number;
  readonly sum: number;
  readonly hint: boolean;
  readonly focused: number | null;
  readonly target: number | null;
  readonly doubting: boolean;
  readonly choices: TigerState["choices"];
}
const selectScene = (s: TigerState): SceneView => ({
  number: s.number,
  phase: s.phase,
  a: s.question.a,
  b: s.question.b,
  sum: s.sum,
  hint: s.hint,
  focused: s.focused,
  target: s.target,
  doubting: s.doubt > 0,
  choices: s.choices,
});
const sceneKey = (v: SceneView) =>
  [
    v.number,
    v.phase,
    v.a,
    v.b,
    v.hint,
    v.focused,
    v.target,
    v.doubting,
    v.choices.map((c) => `${c.value}${c.rejected ? "x" : ""}`).join(","),
  ].join("|");
const sameScene = (a: SceneView, b: SceneView) => sceneKey(a) === sceneKey(b);

/** The jungle clearing, sized to its box in scene proportions; everything on it is placed in scene pixels. */
function Scene({ ticks, act }: { ticks: Ticks<TigerState>; act: (action: PlayerAction) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const view = useTickSelector(ticks, selectScene, sameScene);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => {
      // The observer can still fire once the Game has been left: then there is nothing to size.
      const target = stage.current;
      if (!target || !element.isConnected) return;
      const { width, height } = element.getBoundingClientRect();
      const scale = Math.min(width / SCENE.width, height / SCENE.height);
      target.style.width = `${Math.floor(SCENE.width * scale)}px`;
      target.style.height = `${Math.floor(SCENE.height * scale)}px`;
      element.style.setProperty("--scene-scale", String(scale));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const tigerAt = view.target === null ? HOME : { x: ROCK_X[view.target], y: ROCK_TOP + 8 };
  const solved = view.phase === "celebrating";
  return (
    <div ref={box} className={styles.scene}>
      <div
        ref={stage}
        className={styles.stage}
        data-testid="scene"
        data-phase={view.phase}
        style={{ "--leap": `${LEAP_SECONDS * 1000}ms` } as CSSProperties}
        // A tap on the clearing is not the main action: only a tap on a rock picks.
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className={styles.ledge} aria-hidden="true" />
        <QuestionSign key={view.number} a={view.a} b={view.b} sum={view.sum} solved={solved} hint={view.hint} />
        <div className={styles.rocks} role="group" aria-label="כמה זה?">
          {view.choices.map((choice, i) => (
            <RockButton
              key={`${view.number}-${choice.value}`}
              index={i}
              value={choice.value}
              look={
                solved && choice.value === view.sum
                  ? "right"
                  : choice.rejected
                    ? "rejected"
                    : view.hint && choice.value === view.sum
                      ? "hinted"
                      : "plain"
              }
              focused={view.focused === i}
              act={act}
            />
          ))}
        </div>
        <Tiger
          x={tigerAt.x}
          y={tigerAt.y}
          leaping={view.phase === "leaping"}
          doubting={view.doubting}
          happy={solved}
        />
      </div>
    </div>
  );
}

/**
 * The Question, written left to right as in a math book (3 + 2 = ?), with
 * paw prints under each addend. Under the Hint the paws are counted one by one.
 */
function QuestionSign({ a, b, sum, solved, hint }: { a: number; b: number; sum: number; solved: boolean; hint: boolean }) {
  return (
    <div className={styles.sign} data-testid="question" data-hint={hint} dir="ltr" aria-label={`${a} + ${b}`}>
      <Term value={a} first={1} kind="a" hint={hint} />
      <span className={styles.operator}>+</span>
      <Term value={b} first={a + 1} kind="b" hint={hint} />
      <span className={styles.operator}>=</span>
      <span className={styles.answer} data-testid="answer" data-solved={solved}>
        {solved ? sum : "?"}
      </span>
    </div>
  );
}

function Term({ value, first, kind, hint }: { value: number; first: number; kind: "a" | "b"; hint: boolean }) {
  return (
    <span className={styles.term}>
      <span className={styles.numeral}>{value}</span>
      <span className={styles.paws} data-testid={`paws-${kind}`} data-count={value}>
        {Array.from({ length: value }, (_, i) => (
          <span
            key={i}
            className={styles.paw}
            data-kind={kind}
            style={{ "--order": first - 1 + i } as CSSProperties}
          >
            <Paw />
            {hint && <span className={styles.pawCount}>{first + i}</span>}
          </span>
        ))}
      </span>
    </span>
  );
}

function Paw() {
  return (
    <svg viewBox="0 0 40 40" className={styles.pawPicture} aria-hidden="true">
      <ellipse cx={20} cy={27} rx={11} ry={9} />
      <circle cx={8} cy={15} r={4.5} />
      <circle cx={16} cy={8} r={4.5} />
      <circle cx={25} cy={8} r={4.5} />
      <circle cx={33} cy={15} r={4.5} />
    </svg>
  );
}

/** Calls `pick` on a tap (stopping it from also being the main action) and on keyboard "clicks". */
function pressHandlers(onPress: () => void) {
  return {
    onPointerDown: (event: PointerEvent) => {
      if (!event.isPrimary || event.button > 0) return;
      event.stopPropagation();
      event.preventDefault();
      onPress();
    },
    onClick: (event: MouseEvent) => {
      if (event.detail === 0) onPress();
    },
  };
}

function RockButton({
  index,
  value,
  look,
  focused,
  act,
}: {
  index: number;
  value: number;
  look: "plain" | "rejected" | "hinted" | "right";
  focused: boolean;
  act: (a: PlayerAction) => void;
}) {
  return (
    <button
      type="button"
      className={styles.rock}
      data-testid="choice"
      data-value={value}
      data-look={look}
      data-focused={focused}
      aria-disabled={look === "rejected"}
      tabIndex={-1}
      style={{ "--x": ROCK_X[index] } as CSSProperties}
      {...pressHandlers(() => act({ kind: "pick", choice: index }))}
    >
      {value}
    </button>
  );
}

/** The tiger, facing the rocks on its right. (x, y) is where its feet stand. */
function Tiger({ x, y, leaping, doubting, happy }: { x: number; y: number; leaping: boolean; doubting: boolean; happy: boolean }) {
  return (
    <div
      className={styles.tiger}
      data-testid="tiger"
      data-leaping={leaping}
      data-doubting={doubting}
      data-happy={happy}
      style={{ "--x": x, "--y": y } as CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 160 120" className={styles.tigerPicture}>
        <g className={styles.tigerBody}>
          {/* tail */}
          <path d="M 30 70 Q 2 60 10 30" fill="none" stroke="#e8892b" strokeWidth={9} strokeLinecap="round" />
          <path d="M 12 38 L 6 30" stroke="#2b1d12" strokeWidth={9} strokeLinecap="round" />
          {/* legs */}
          <rect x={36} y={82} width={16} height={34} rx={8} fill="#e8892b" stroke="#2b1d12" strokeWidth={3} />
          <rect x={92} y={82} width={16} height={34} rx={8} fill="#e8892b" stroke="#2b1d12" strokeWidth={3} />
          {/* body */}
          <ellipse cx={70} cy={74} rx={48} ry={26} fill="#f39c3d" stroke="#2b1d12" strokeWidth={3} />
          <ellipse cx={72} cy={86} rx={34} ry={11} fill="#fff3df" />
          <path d="M 52 50 Q 56 62 50 72 M 70 48 Q 74 62 68 74 M 88 50 Q 92 62 86 72" fill="none" stroke="#2b1d12" strokeWidth={5} strokeLinecap="round" />
          {/* head */}
          <g className={styles.tigerHead}>
            <circle cx={112} cy={28} r={9} fill="#f39c3d" stroke="#2b1d12" strokeWidth={3} />
            <circle cx={140} cy={28} r={9} fill="#f39c3d" stroke="#2b1d12" strokeWidth={3} />
            <circle cx={126} cy={50} r={25} fill="#f39c3d" stroke="#2b1d12" strokeWidth={3} />
            <ellipse cx={130} cy={62} rx={15} ry={10} fill="#fff3df" />
            <path d="M 112 30 L 116 40 M 126 26 L 126 36 M 140 30 L 136 40" stroke="#2b1d12" strokeWidth={4} strokeLinecap="round" />
            <circle cx={118} cy={47} r={4} fill="#22302a" />
            <circle cx={136} cy={47} r={4} fill="#22302a" />
            <circle cx={119} cy={45.5} r={1.3} fill="#fff" />
            <circle cx={137} cy={45.5} r={1.3} fill="#fff" />
            <ellipse cx={130} cy={57} rx={4.5} ry={3} fill="#c0504d" />
            <path
              d={happy ? "M 121 63 Q 130 72 139 63" : "M 123 65 Q 130 68 137 65"}
              fill={happy ? "#c0504d" : "none"}
              stroke="#22302a"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}
