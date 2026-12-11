"use client";

import { useEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { WordPicture } from "@/content/WordPicture";
import { useTickSelector, type Ticks } from "@/frame/ticks";
import { RoundProgress } from "@/frame/RoundProgress";
import type { PlayerAction } from "../contract";
import type { GameViewProps } from "../definition";
import { SCENE, type CrowPhase, type CrowState, type WordSign } from "./model";
import styles from "./CrowView.module.css";

/** The word-reading Game's drawing: the Word's Picture and Round progress above the scene. */
export function CrowView({ ticks, act }: GameViewProps<CrowState>) {
  return (
    <div className={styles.view}>
      <div className={styles.top}>
        <PictureCard ticks={ticks} />
        <RoundProgress ticks={ticks} className={styles.progress} />
      </div>
      <Scene ticks={ticks} act={act} />
    </div>
  );
}

const selectWord = (s: CrowState) => s.word;
const sameWord = (a: CrowState["word"], b: CrowState["word"]) => a.id === b.id;

/** The Word's Picture, and only its Picture: the Player finds its name among the signs. */
function PictureCard({ ticks }: { ticks: Ticks<CrowState> }) {
  const word = useTickSelector(ticks, selectWord, sameWord);
  return (
    <div className={styles.pictureCard} data-testid="picture-card" data-word={word.id}>
      <WordPicture key={word.id} word={word} className={styles.picture} />
    </div>
  );
}

interface SceneView {
  readonly number: number;
  readonly phase: CrowPhase;
  readonly word: CrowState["word"];
  readonly hint: boolean;
  readonly focused: number | null;
  readonly doubting: boolean;
  readonly choices: readonly WordSign[];
  readonly leaving: readonly WordSign[];
}
const selectScene = (s: CrowState): SceneView => ({
  number: s.number,
  phase: s.phase,
  word: s.word,
  hint: s.hint,
  focused: s.focused,
  doubting: s.crow.doubt > 0,
  choices: s.choices,
  leaving: s.leaving,
});
const signsKey = (signs: readonly WordSign[]) => signs.map((c) => `${c.word.id}${c.rejected ? "x" : ""}${c.text}`).join(",");
const sceneKey = (v: SceneView) =>
  [v.number, v.phase, v.word.id, v.hint, v.focused, v.doubting, signsKey(v.choices), signsKey(v.leaving)].join("|");
const sameScene = (a: SceneView, b: SceneView) => sceneKey(a) === sceneKey(b);

type Look = "plain" | "rejected" | "hinted" | "right";

/** The sky, the crow's tree and the branches with their word signs; everything is placed in scene pixels. */
function Scene({ ticks, act }: { ticks: Ticks<CrowState>; act: (action: PlayerAction) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const view = useTickSelector(ticks, selectScene, sameScene);

  // Size the stage to its box, and move the crow and fade the signs on every tick, outside React.
  useEffect(() => {
    const element = box.current;
    const surface = stage.current;
    if (!element || !surface) return;
    const fit = () => {
      const { width, height } = element.getBoundingClientRect();
      const scale = Math.min(width / SCENE.width, height / SCENE.height);
      surface.style.width = `${Math.floor(SCENE.width * scale)}px`;
      surface.style.height = `${Math.floor(SCENE.height * scale)}px`;
      element.style.setProperty("--scene-scale", String(scale));
    };
    const place = (s: CrowState) => {
      surface.style.setProperty("--crow-x", String(s.crow.x));
      surface.style.setProperty("--crow-y", String(s.crow.y));
      surface.style.setProperty("--shown", String(s.shown));
      surface.style.setProperty("--leaving-shown", String(s.leavingShown));
    };
    fit();
    place(ticks.current());
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    const unsubscribe = ticks.subscribe(place);
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [ticks]);

  const lookOf = (sign: WordSign): Look => {
    const right = sign.word.id === view.word.id;
    if (sign.rejected) return "rejected";
    if (right && (view.phase === "flying" || view.phase === "celebrating")) return "right";
    if (right && view.hint) return "hinted";
    return "plain";
  };
  const landedX = view.choices.find((c) => c.word.id === view.word.id)?.x ?? SCENE.home.x;

  return (
    <div ref={box} className={styles.scene}>
      <div
        ref={stage}
        className={styles.stage}
        data-testid="scene"
        data-phase={view.phase}
        // A tap on the sky is not the main action: only a tap on a sign picks.
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Backdrop />
        <div className={styles.branches} data-leaving="true" aria-hidden="true">
          {view.leaving.map((sign) => (
            <Branch key={`${view.number - 1}-${sign.word.id}`} sign={sign} look={sign.rejected ? "rejected" : "plain"} />
          ))}
        </div>
        <div className={styles.branches} role="group" aria-label="מילים">
          {view.choices.map((sign, i) => (
            <Branch
              key={`${view.number}-${sign.word.id}`}
              sign={sign}
              look={lookOf(sign)}
              index={i}
              focused={view.focused === i}
              act={act}
            />
          ))}
        </div>
        <Crow phase={view.phase} doubting={view.doubting} />
        {view.phase === "celebrating" && (
          <div
            key={view.number}
            className={styles.celebration}
            style={{ "--x": landedX < SCENE.width / 2 ? SCENE.width * 0.68 : SCENE.width * 0.3 } as CSSProperties}
            data-testid="celebration-sign"
          >
            <WordPicture word={view.word} className={styles.celebrationPicture} />
            <span className={styles.celebrationWord}>{view.choices.find((c) => c.word.id === view.word.id)?.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Calls `onPress` on a tap (stopping it from also being the main action) and on keyboard "clicks". */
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

/** A tree with a branch the crow can land on, and a word sign hanging from it. */
/** The sign's text size in scene pixels: smaller for long Words, so neighbouring signs never touch. */
const HEBREW_LETTER = /[\u05d0-\u05ea]/g;
const signFontSize = (text: string) => Math.min(40, 170 / (0.62 * Math.max(1, text.match(HEBREW_LETTER)?.length ?? 1)));

function Branch({
  sign,
  look,
  index,
  focused = false,
  act,
}: {
  sign: WordSign;
  look: Look;
  /** Its index for `pick`; none for a sign on its way out. */
  index?: number;
  focused?: boolean;
  act?: (a: PlayerAction) => void;
}) {
  return (
    <div className={styles.branch} style={{ "--x": sign.x, "--y": sign.y, "--font": signFontSize(sign.text) } as CSSProperties}>
      <svg className={styles.tree} viewBox="-80 0 160 260" aria-hidden="true">
        <path d="M -9 260 L -6 10 L 6 10 L 9 260 Z" fill="#7a5233" />
        <path d="M -70 6 Q 0 -6 70 6 L 70 14 Q 0 4 -70 14 Z" fill="#7a5233" />
        <ellipse cx={-62} cy={2} rx={16} ry={10} fill="#5f9c4a" />
        <ellipse cx={64} cy={0} rx={14} ry={9} fill="#6fae57" />
      </svg>
      {index !== undefined && act ? (
        <button
          type="button"
          className={styles.sign}
          data-testid="choice"
          data-word={sign.word.id}
          data-look={look}
          data-focused={focused}
          aria-label={sign.text}
          aria-disabled={look === "rejected"}
          tabIndex={-1}
          {...pressHandlers(() => act({ kind: "pick", choice: index }))}
        >
          {sign.text}
        </button>
      ) : (
        <span className={styles.sign} data-look={look}>
          {sign.text}
        </span>
      )}
    </div>
  );
}

/** The sky, the hills and the crow's own tree at the right. */
function Backdrop() {
  const { x, y } = SCENE.home;
  return (
    <svg className={styles.backdrop} viewBox={`0 0 ${SCENE.width} ${SCENE.height}`} aria-hidden="true">
      <circle cx={90} cy={60} r={30} fill="var(--color-sun)" />
      <path d={`M 0 300 Q 200 250 420 290 T 900 280 L 900 360 L 0 360 Z`} fill="#b8e09a" />
      <path d={`M 0 330 Q 300 305 600 325 T 900 320 L 900 360 L 0 360 Z`} fill="#8fcb6e" />
      <path d={`M ${x + 40} 360 L ${x + 46} ${y - 60} L ${x + 74} ${y - 60} L ${x + 84} 360 Z`} fill="#6b4630" />
      <path d={`M ${x - 40} ${y + 2} Q ${x + 20} ${y - 6} ${x + 60} ${y - 2} L ${x + 60} ${y + 8} Q ${x + 20} ${y + 6} ${x - 40} ${y + 12} Z`} fill="#6b4630" />
      <ellipse cx={x + 62} cy={y - 90} rx={70} ry={50} fill="#5f9c4a" />
      <ellipse cx={x + 20} cy={y - 70} rx={40} ry={30} fill="#6fae57" />
    </svg>
  );
}

/** The crow, its feet at (--crow-x, --crow-y), facing leftward the way it reads. */
function Crow({ phase, doubting }: { phase: CrowPhase; doubting: boolean }) {
  return (
    <div className={styles.crow} data-testid="crow" data-phase={phase} data-doubting={doubting} aria-hidden="true">
      <svg viewBox="-60 -90 120 95" className={styles.crowBody}>
        {/* Legs */}
        <path d="M -4 -14 L -8 0 M 8 -14 L 6 0" stroke="#e0a040" strokeWidth={4} strokeLinecap="round" fill="none" />
        {/* Tail */}
        <path d="M 22 -34 L 56 -22 L 52 -12 L 20 -20 Z" fill="#1f2333" />
        {/* Body */}
        <ellipse cx={4} cy={-34} rx={30} ry={22} fill="#2b2f45" />
        {/* Wing */}
        <g className={styles.wing}>
          <path d="M -6 -44 Q 24 -54 40 -30 Q 18 -24 -2 -28 Z" fill="#1f2333" />
        </g>
        <g className={styles.head}>
          <circle cx={-24} cy={-58} r={18} fill="#2b2f45" />
          {/* Beak */}
          <path d="M -38 -64 L -60 -56 L -38 -50 Z" fill="#f0b84a" stroke="#c48a22" strokeWidth={1.5} strokeLinejoin="round" />
          <circle cx={-27} cy={-62} r={6} fill="#fff" />
          <circle cx={-29} cy={-62} r={3} fill="#111" />
          <circle cx={-30} cy={-63.5} r={1} fill="#fff" />
        </g>
      </svg>
    </div>
  );
}
