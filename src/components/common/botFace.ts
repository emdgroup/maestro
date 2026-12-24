/**
 * A bot's face, drawn from a seed: its body, what sits on its head, its eyes, mouth and marks are
 * each picked by a small random generator the seed starts, so the same seed always draws the same
 * bot. The seed is the bot's `mascot` field, written once when the bot is made.
 *
 * Everything is SVG markup built from fixed pieces. A seed only chooses between them, which is
 * why the markup can be set as HTML: nothing a user types ever reaches it.
 *
 * The seed picks the body's colour too. The mood changes the eyes and mouth, brings out a
 * blush, and adds a prop (z's, a thought, sparkles) drawn in the current text colour, so the
 * avatar decides how it reads on a light or a dark theme; `bot-avatar.css` animates it. Without a mood
 * the face is still, as it is in a conversation.
 */

export type BotMood = "idle" | "awake" | "working" | "thinking" | "waiting" | "done" | "failed";

export const BOT_MOODS: BotMood[] = [
  "idle",
  "awake",
  "working",
  "thinking",
  "waiting",
  "done",
  "failed",
];

const INK = "#2a2238";
/** Ink on what stands off the body (stalks, hats, propeller), so a dark theme can lighten it. */
const HEAD_INK = `var(--bf-ink, ${INK})`;
const BLUSH = "#ff8fb1";
const GLOW = "#8ff3ff";
const ACCENTS = ["#ff6f9f", "#ffb43d", "#4fc3f7", "#9b7bff", "#3fd69a", "#ff7a59"];

/** A body colour: its fill, and the outline that keeps a light body readable on a light theme. */
interface Paint {
  body: string;
  edge: string;
}

const PAINTS: Paint[] = [
  { body: "#c3b1ff", edge: "#8b6cf0" },
  { body: "#ffbca6", edge: "#e07a5a" },
  { body: "#9fe6c8", edge: "#3fae86" },
  { body: "#b3d1ff", edge: "#5b8fe0" },
  { body: "#ffdf8a", edge: "#d9a520" },
  { body: "#ffb5dc", edge: "#d45d9f" },
];

interface Body {
  shape: string;
  /** Where the head's top edge is, the eyes' line, and how far the body reaches either side. */
  top: number;
  eye: number;
  half: number;
  /** Where an ear or a horn roots on the head's right shoulder: its offset from the middle, and height. */
  ear: [number, number];
}

const BODIES: Record<string, Body> = {
  round: {
    shape: '<circle cx="16" cy="18.5" r="10.5"/>',
    top: 8,
    eye: 17.5,
    half: 10.5,
    ear: [6.8, 10.5],
  },
  box: {
    shape: '<rect x="5" y="9" width="22" height="19.5" rx="7"/>',
    top: 9,
    eye: 17.8,
    half: 11,
    ear: [8.6, 11.2],
  },
  bean: {
    shape: '<ellipse cx="16" cy="19.5" rx="11.5" ry="9"/>',
    top: 10.5,
    eye: 18.5,
    half: 11.5,
    ear: [7.4, 12.6],
  },
  ghost: {
    shape:
      '<path d="M6 18a10 10 0 0 1 20 0v9.5q-1.67 1.8-3.33 0t-3.33 0t-3.34 0t-3.33 0t-3.34 0t-3.33 0z"/>',
    top: 8,
    eye: 17.5,
    half: 10,
    ear: [6.4, 10.4],
  },
  pear: {
    shape: '<path d="M16 8C22 8 25.5 13 26.5 19S23 29 16 29S4.5 25 5.5 19S10 8 16 8Z"/>',
    top: 8,
    eye: 18,
    half: 10.5,
    ear: [5.6, 9.9],
  },
  mochi: {
    shape:
      '<path d="M7 28.5h18a2.5 2.5 0 0 0 2.5-2.5C27.5 15.5 22.5 9 16 9S4.5 15.5 4.5 26a2.5 2.5 0 0 0 2.5 2.5z"/>',
    top: 9,
    eye: 19,
    half: 10.5,
    ear: [6.4, 11.6],
  },
  cloud: {
    shape:
      '<circle cx="10.5" cy="19" r="6"/><circle cx="21.5" cy="19" r="6"/><circle cx="16" cy="15" r="7"/><rect x="4.5" y="18" width="23" height="10.5" rx="5.2"/>',
    top: 8,
    eye: 18.5,
    half: 11,
    ear: [5.4, 10.6],
  },
  slime: {
    shape:
      '<path d="M16 8C22.5 8 25.5 13.5 25.5 19C25.5 22 27.5 23 27.5 25.5C27.5 28 25 28.8 22 28.8H10C7 28.8 4.5 28 4.5 25.5C4.5 23 6.5 22 6.5 19C6.5 13.5 9.5 8 16 8Z"/>',
    top: 8,
    eye: 18,
    half: 9.4,
    ear: [5.6, 10],
  },
  onigiri: {
    shape:
      '<path d="M16 7.5c2 0 3.2 1.2 4.4 3.2l6.2 11c1.9 3.4-.3 6.8-4 6.8H9.4c-3.7 0-5.9-3.4-4-6.8l6.2-11c1.2-2 2.4-3.2 4.4-3.2z"/>',
    top: 7.5,
    eye: 20.5,
    half: 9.6,
    ear: [4.4, 11.8],
  },
};

const TOPS = [
  "antenna",
  "twin",
  "cat",
  "bunny",
  "bear",
  "sprout",
  "curl",
  "propeller",
  "tophat",
  "beanie",
] as const;
/** Head pieces that cover the forehead, where a gem would sit. */
const HATS = new Set(["propeller", "tophat", "beanie"]);
const EYES = ["dot", "big", "oval", "button", "visor", "cyclops"] as const;
const MOUTHS = ["smile", "cat", "o", "grin", "tiny"] as const;
const MARKS = ["none", "freckles", "bolts", "gem", "whiskers"] as const;

export interface Face {
  body: keyof typeof BODIES;
  accent: string;
  top: (typeof TOPS)[number];
  eyes: (typeof EYES)[number];
  /** Half the distance between the eyes. */
  gap: number;
  mouth: (typeof MOUTHS)[number];
  mark: (typeof MARKS)[number];
  /** Where in its cycle the blink starts, so two bots side by side do not blink together. */
  blink: number;
  paint: Paint;
}

/** FNV-1a, then mulberry32: small, and the same on every machine. */
function generator(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function botFace(seed: string): Face {
  const next = generator(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  return {
    body: pick(Object.keys(BODIES)),
    accent: pick(ACCENTS),
    top: pick(TOPS),
    eyes: pick(EYES),
    gap: pick([4.6, 5.4, 6.2]),
    mouth: pick(MOUTHS),
    mark: pick(MARKS),
    blink: Math.round(next() * 46) / 10,
    // Picked last, so adding it left every earlier face's shape as it was.
    paint: pick(PAINTS),
  };
}

/** What tells two bots apart at a glance. Two bots of one project never share it. */
export function faceKey(seed: string): string {
  const f = botFace(seed);
  return `${f.body}.${f.top}.${f.eyes}`;
}

/** A fresh seed whose face no bot in `taken` already wears. */
export function newBotSeed(taken: string[]): string {
  const used = new Set(taken.map(faceKey));
  let seed = "";
  // 540 faces to go round, so this ends long before the cap in any real project.
  for (let i = 0; i < 64; i++) {
    seed = Math.random().toString(36).slice(2, 10);
    if (!used.has(faceKey(seed))) break;
  }
  return seed;
}

/** The seed to draw a bot from. Bots made before faces were drawn fall back on their id. */
export function botSeed(bot: { id?: string; mascot: string }): string {
  return bot.mascot && bot.mascot !== "face" ? bot.mascot : (bot.id ?? "");
}

const r = (n: number) => Math.round(n * 100) / 100;

/**
 * What sits on the head: the part behind it (ears, antennae), then the part on it (hats). Each is
 * one `bf-top` group, which the moods move; ears also twitch on their own as `bf-ear`.
 */
function topPieces(f: Face, b: Body, p: Paint): [string, string] {
  const t = b.top;
  const a = f.accent;
  const [ex, ey] = b.ear;
  const pair = (draw: (s: number) => string) => draw(-1) + draw(1);
  // Drawn upright about its root, then turned outward and mirrored onto the left side.
  const ear = (x: number, y: number, deg: number, inner: string) =>
    pair(
      (s) =>
        `<g class="bf-ear"><g transform="translate(${r(16 + s * x)} ${r(y)}) rotate(${s * deg}) scale(${s} 1)">${inner}</g></g>`,
    );
  // Ears are the body's own skin, outlined like it.
  const skin = `fill="${p.body}" stroke="${p.edge}" stroke-width=".9"`;
  const stalk = (to: number) =>
    `<path d="M16 ${t + 0.5}V${to}" style="stroke:${HEAD_INK}" stroke-width="1.2" stroke-linecap="round"/>`;
  let back = "";
  let front = "";
  switch (f.top) {
    case "antenna":
      back =
        stalk(t - 3.4) + `<circle class="bf-glow" cx="16" cy="${t - 4.6}" r="1.7" fill="${a}"/>`;
      break;
    case "twin":
      back =
        `<path d="M13.6 ${t + 1}L11.6 ${t - 2.6}M18.4 ${t + 1}L20.4 ${t - 2.6}" style="stroke:${HEAD_INK}" stroke-width="1.1" stroke-linecap="round"/>` +
        `<circle class="bf-glow" cx="11.3" cy="${t - 3.4}" r="1.3" fill="${a}"/><circle class="bf-glow" cx="20.7" cy="${t - 3.4}" r="1.3" fill="${a}"/>`;
      break;
    case "cat":
      back = ear(
        ex,
        ey,
        20,
        `<path d="M-3.4 2.5C-3.4-1-2-3.9-.5-4.1C.6-4.2 1.4-3.4 2-2.4C2.8-1 3.3.7 3.4 2.5Z" ${skin}/><path d="M-1.8 1.6C-1.7-.6-1-2.3-.2-2.5C.5-2.6 1.4-1 1.8 1.6Z" fill="${a}" opacity=".55"/>`,
      );
      break;
    case "bunny":
      back = ear(
        ex * 0.55,
        ey,
        12,
        `<ellipse cy="-4" rx="2.2" ry="5.2" ${skin}/><ellipse cy="-3.6" rx="1" ry="3.4" fill="${a}" opacity=".5"/>`,
      );
      break;
    case "bear":
      back = ear(
        ex,
        ey,
        20,
        `<circle cy="-1.4" r="3" ${skin}/><circle cy="-1.4" r="1.6" fill="${a}" opacity=".5"/>`,
      );
      break;
    case "sprout":
      back =
        `<path d="M16 ${t + 0.5}V${t - 2.4}" stroke="#3daa6a" stroke-width="1.1" stroke-linecap="round"/>` +
        `<path d="M16 ${t - 2.4}q-3.2-.4-3.6-3.2q3-.2 3.6 3.2Z" fill="#4cc47e"/>` +
        `<path d="M16 ${t - 2}q2.8-.2 3.4-2.8q-2.8-.4-3.4 2.8Z" fill="#6bd895"/>`;
      break;
    case "curl":
      front = `<path d="M16 ${t + 0.6}c-.2-2 .6-3.6 2.4-3.6c1 0 1.4 1.2.4 1.6" style="stroke:${HEAD_INK}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
      break;
    case "propeller":
      front =
        `<path d="M10.5 ${t + 2}a5.5 4.4 0 0 1 11 0z" fill="${a}"/>` +
        `<path d="M16 ${t - 2.2}v-2.2" style="stroke:${HEAD_INK}" stroke-width="1.1"/>` +
        `<g class="bf-prop"><ellipse cx="16" cy="${t - 4.6}" rx="5.8" ry="1.2" style="fill:${HEAD_INK}"/></g>` +
        `<circle cx="16" cy="${t - 4.6}" r=".9" fill="${a}"/>`;
      break;
    case "tophat":
      front =
        `<g transform="rotate(-8 16 ${t + 1.4})"><rect x="11.8" y="${t - 5.6}" width="8.4" height="7" rx="1.2" style="fill:${HEAD_INK}"/>` +
        `<rect x="11.8" y="${t - 0.4}" width="8.4" height="1.4" fill="${a}"/>` +
        `<ellipse cx="16" cy="${t + 1.4}" rx="6.2" ry="1.3" style="fill:${HEAD_INK}"/></g>`;
      break;
    case "beanie":
      front =
        `<path d="M9.4 ${t + 2.4}a6.6 6.2 0 0 1 13.2 0z" fill="${a}"/>` +
        `<rect x="8.8" y="${t + 1.2}" width="14.4" height="2.4" rx="1.2" fill="${a}"/>` +
        `<rect x="8.8" y="${t + 1.2}" width="14.4" height="2.4" rx="1.2" fill="#fff" opacity=".35"/>` +
        `<circle cx="16" cy="${t - 4.2}" r="1.9" fill="#fff"/>`;
      break;
  }
  const wrap = (s: string) => (s ? `<g class="bf-top">${s}</g>` : "");
  return [wrap(back), wrap(front)];
}

function openEye(f: Face, x: number, y: number): string {
  switch (f.eyes) {
    case "big":
      return `<circle cx="${x}" cy="${y}" r="2.6" fill="${INK}"/><circle cx="${r(x + 0.9)}" cy="${y - 1}" r="1" fill="#fff"/><circle cx="${r(x - 0.8)}" cy="${y + 0.9}" r=".45" fill="#fff"/>`;
    case "oval":
      return `<ellipse cx="${x}" cy="${y}" rx="1.6" ry="2.3" fill="${INK}"/><ellipse cx="${r(x + 0.5)}" cy="${y - 0.9}" rx=".55" ry=".7" fill="#fff"/>`;
    case "button":
      return `<circle cx="${x}" cy="${y}" r="1.35" fill="${INK}"/>`;
    case "visor":
      return `<circle cx="${x}" cy="${y}" r="1.5" fill="${GLOW}"/>`;
    case "cyclops":
      return `<circle cx="${x}" cy="${y}" r="3.3" fill="${INK}"/><circle cx="${r(x + 1.1)}" cy="${y - 1.2}" r="1.2" fill="#fff"/><circle cx="${r(x - 1)}" cy="${y + 1.1}" r=".5" fill="#fff"/>`;
    default:
      return `<circle cx="${x}" cy="${y}" r="1.9" fill="${INK}"/><circle cx="${r(x + 0.6)}" cy="${y - 0.7}" r=".65" fill="#fff"/>`;
  }
}

function eyesAndBrows(f: Face, b: Body, xs: number[], mood: BotMood | null): string {
  const y = b.eye;
  const line = f.eyes === "visor" ? GLOW : INK;
  const stroke = `stroke="${line}" stroke-width="1.15" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  const one = f.eyes === "cyclops";
  const w = one ? 2.6 : 1.7;
  // A visor hides the brows, and one big eye reads better without them.
  const browless = one || f.eyes === "visor";
  const visor =
    f.eyes === "visor"
      ? `<rect x="${r(16 - f.gap - 3.2)}" y="${y - 2.7}" width="${r(2 * f.gap + 6.4)}" height="5.4" rx="2.7" fill="${INK}"/>`
      : "";
  const each = (draw: (x: number) => string) => xs.map(draw).join("");
  const blink = (eyes: string, shift = "") =>
    `<g class="bf-look"${shift}><g class="bf-blink" style="animation-delay:-${f.blink}s">${eyes}</g></g>`;
  const brows = (dy: number, tilt: number) =>
    browless
      ? ""
      : each(
          (x) =>
            `<path d="M${r(x - 1.7)} ${r(y - dy + (x < 16 ? -tilt : tilt))}L${r(x + 1.7)} ${r(y - dy + (x < 16 ? tilt : -tilt))}" stroke="${INK}" stroke-width="1" stroke-linecap="round"/>`,
        );
  switch (mood) {
    case "idle":
      return visor + each((x) => `<path d="M${r(x - w)} ${y}q${w} 1.5 ${r(2 * w)} 0" ${stroke}/>`);
    case "done":
      return (
        visor + each((x) => `<path d="M${r(x - w)} ${y + 0.7}q${w}-2.4 ${r(2 * w)} 0" ${stroke}/>`)
      );
    case "failed":
      return (
        visor +
        (one
          ? `<path d="M${xs[0] - 2} ${y - 2}l4 4m0-4l-4 4" ${stroke} stroke-width="1.4"/>`
          : each((x) => {
              const s = x <= 16 ? 1 : -1;
              return `<path d="M${r(x - s * 1.3)} ${y - 1.5}l${s * 2.3} 1.5l${-s * 2.3} 1.5" ${stroke}/>`;
            })) +
        `<path class="bf-tear" d="M${r(xs[0] - (one ? 2.4 : 1))} ${y + 2}q-1 1.6 0 2.3q1-.7 0-2.3z" fill="#7cc8ff"/>`
      );
    case "waiting":
      return (
        visor +
        blink(
          each(
            (x) =>
              `<g transform="translate(${x} ${y}) scale(1.18) translate(${-x} ${-y})">${openEye(f, x, y)}</g>`,
          ),
        ) +
        (browless
          ? ""
          : each((x) => `<path d="M${r(x - 1.6)} ${y - 3.7}q1.6-1.2 3.2 0" ${stroke}/>`))
      );
    case "awake":
      return visor + blink(each((x) => openEye(f, x, y)));
    case "working":
      return visor + blink(each((x) => openEye(f, x, y + 0.4))) + brows(3.3, 0.5);
    case "thinking":
      return (
        visor +
        blink(
          each((x) => openEye(f, x, y)),
          ' transform="translate(.6 -.7)"',
        )
      );
    default:
      return visor + each((x) => openEye(f, x, y));
  }
}

function mouthOf(f: Face, m: number, mood: BotMood | null): string {
  const stroke = `stroke="${INK}" stroke-width="1.1" fill="none" stroke-linecap="round"`;
  if (mood === "thinking") return `<path d="M15.4 ${m + 0.4}q1.2.5 2.6-.4" ${stroke}/>`;
  if (mood === "waiting")
    return `<ellipse cx="16" cy="${m + 0.3}" rx=".9" ry="1.2" fill="${INK}"/>`;
  if (mood === "failed") return `<path d="M14.4 ${m + 1.1}q1.6-1.4 3.2 0" ${stroke}/>`;
  if (mood === "done" || f.mouth === "grin")
    return (
      `<path d="M14 ${m - 0.4}h4q-.2 2.6-2 2.6t-2-2.6z" fill="${INK}"/>` +
      `<ellipse cx="16" cy="${m + 1.4}" rx=".95" ry=".55" fill="${BLUSH}"/>`
    );
  switch (f.mouth) {
    case "cat":
      // Wide, deep and thin, or at a row's size its two curves blur into a dash.
      return `<path d="M13 ${m}q1.5 2.5 3 0q1.5 2.5 3 0" stroke="${INK}" stroke-width=".8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "o":
      return `<ellipse cx="16" cy="${m + 0.2}" rx=".8" ry=".95" fill="${INK}"/>`;
    case "tiny":
      return `<path d="M15.2 ${m + 0.3}h1.6" ${stroke}/>`;
    default:
      return `<path d="M14.3 ${m}q1.7 1.5 3.4 0" ${stroke}/>`;
  }
}

function moodProp(mood: BotMood | null): string {
  const star = (x: number, y: number, s: number, cls: string) =>
    `<path class="bf-tw ${cls}" d="M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z" fill="currentColor"/>`;
  switch (mood) {
    case "idle":
      return (
        `<text class="bf-z" x="22.6" y="10" font-size="7" font-weight="800" fill="currentColor">z</text>` +
        `<text class="bf-z bf-z2" x="26.6" y="6" font-size="5.5" font-weight="800" fill="currentColor">z</text>`
      );
    case "thinking":
      return (
        `<circle class="bf-d bf-d1" cx="22.8" cy="8.2" r=".8" fill="currentColor"/>` +
        `<circle class="bf-d bf-d2" cx="25.4" cy="5.8" r="1.1" fill="currentColor"/>` +
        `<circle class="bf-d bf-d3" cx="28.6" cy="3.2" r="1.6" fill="currentColor"/>`
      );
    case "done":
      return star(26.5, 6, 2.6, "") + star(5.5, 7, 1.8, "bf-tw2");
    default:
      return "";
  }
}

/** Moods that bring the colour to a bot's cheeks: asking, pleased, or embarrassed. */
const BLUSHING = new Set<BotMood | null>(["waiting", "done", "failed"]);

/** The bot's face as SVG markup, in a 32 by 32 box, for its seed and what it is doing. */
export function botFaceSvg(seed: string, mood: BotMood | null): string {
  const f = botFace(seed);
  const paint = f.paint;
  const b = BODIES[f.body];
  const one = f.eyes === "cyclops";
  const gap = one ? 0 : Math.min(f.gap, b.half - 3.2);
  const xs = one ? [16] : [r(16 - gap), r(16 + gap)];
  const m = b.eye + (one ? 5 : 4.2);
  const [back, front] = topPieces(f, b, paint);
  const cheekX = Math.min(one ? 5.6 : gap + 2.8, b.half - 1.8);
  const cheeks = BLUSHING.has(mood)
    ? [-1, 1]
        .map(
          (s) =>
            `<ellipse class="bf-blush" cx="${r(16 + s * cheekX)}" cy="${b.eye + 2.5}" rx="1.6" ry="1" fill="${BLUSH}" opacity=".6"/>`,
        )
        .join("")
    : "";
  let marks = "";
  let bolts = "";
  const cy = b.eye + 2.5;
  switch (f.mark) {
    case "freckles":
      marks = [-1, 1]
        .map((s) =>
          [0, 1, 2]
            .map(
              (i) =>
                `<circle cx="${r(16 + s * (cheekX - 0.8 + i * 0.8))}" cy="${r(b.eye + 2.3 + (i % 2) * 0.7)}" r=".35" fill="${INK}" opacity=".45"/>`,
            )
            .join(""),
        )
        .join("");
      break;
    case "bolts":
      bolts = [-1, 1]
        .map(
          (s) =>
            `<circle cx="${r(16 + s * b.half)}" cy="${b.eye + 1}" r="1.5" fill="${f.accent}"/>`,
        )
        .join("");
      break;
    case "gem":
      if (!HATS.has(f.top))
        marks = `<path d="M16 ${b.top + 2}l1.3 1.4-1.3 1.4-1.3-1.4z" fill="${f.accent}"/>`;
      break;
    case "whiskers":
      marks = [-1, 1]
        .map(
          (s) =>
            `<path d="M${r(16 + s * (cheekX + 0.6))} ${cy - 0.5}l${s * 3} -.7M${r(16 + s * (cheekX + 0.6))} ${cy + 0.5}l${s * 3} .7" stroke="${INK}" stroke-width=".5" stroke-linecap="round" opacity=".55"/>`,
        )
        .join("");
      break;
  }
  // The shine sits just inside the head's left shoulder, where the light catches it.
  const hx = r(16 - b.ear[0] * 0.85);
  const hy = r(b.ear[1] + 1.6);
  return (
    `<svg viewBox="0 0 32 32" class="bf" xmlns="http://www.w3.org/2000/svg">` +
    `<g class="bf-body">${back}${bolts}<g fill="none" stroke="${paint.edge}" stroke-width="1.6" stroke-linejoin="round">${b.shape}</g><g fill="${paint.body}">${b.shape}</g>` +
    `<ellipse cx="${hx}" cy="${hy}" rx="2.4" ry="1.3" fill="#fff" opacity=".7" transform="rotate(-25 ${hx} ${hy})"/>` +
    `${front}${marks}${cheeks}${eyesAndBrows(f, b, xs, mood)}${mouthOf(f, m, mood)}</g>` +
    `${moodProp(mood)}</svg>`
  );
}
