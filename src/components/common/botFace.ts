/**
 * A bot's face, drawn from a seed: its body, what sits on its head, its eyes, mouth and marks are
 * each picked by a small random generator the seed starts, so the same seed always draws the same
 * bot. The seed is the bot's `mascot` field, written once when the bot is made.
 *
 * Everything is SVG markup built from fixed pieces. A seed only chooses between them, which is
 * why the markup can be set as HTML: nothing a user types ever reaches it.
 *
 * The mood changes the eyes and mouth and adds a prop (z's, a thought, a "!"), and
 * `bot-avatar.css` animates it. Without a mood the face is still, as it is in a conversation.
 */

export type BotMood = "idle" | "working" | "thinking" | "waiting" | "done" | "failed";

export const BOT_MOODS: BotMood[] = ["idle", "working", "thinking", "waiting", "done", "failed"];

const INK = "#2a2238";
const BLUSH = "#ff8fb1";
const GLOW = "#8ff3ff";
const TINTS = ["#fffaf2", "#effff7", "#f5efff", "#fff0ea", "#edf5ff", "#fffbe3"];
const ACCENTS = ["#ff6f9f", "#ffb43d", "#4fc3f7", "#9b7bff", "#3fd69a", "#ff7a59"];

interface Body {
  shape: string;
  /** Where the head's top edge is, the eyes' line, and how far the body reaches either side. */
  top: number;
  eye: number;
  half: number;
}

const BODIES: Record<string, Body> = {
  round: { shape: '<circle cx="16" cy="18.5" r="10.5"/>', top: 8, eye: 17.5, half: 10.5 },
  box: {
    shape: '<rect x="5" y="9" width="22" height="19.5" rx="7"/>',
    top: 9,
    eye: 17.8,
    half: 11,
  },
  bean: {
    shape: '<ellipse cx="16" cy="19.5" rx="11.5" ry="9"/>',
    top: 10.5,
    eye: 18.5,
    half: 11.5,
  },
  tall: {
    shape: '<rect x="7.5" y="7" width="17" height="22" rx="8.5"/>',
    top: 7,
    eye: 16.5,
    half: 8.5,
  },
  ghost: {
    shape:
      '<path d="M6 18a10 10 0 0 1 20 0v9.5q-1.67 1.8-3.33 0t-3.33 0t-3.34 0t-3.33 0t-3.34 0t-3.33 0z"/>',
    top: 8,
    eye: 17.5,
    half: 10,
  },
  pear: {
    shape: '<path d="M16 8C22 8 25.5 13 26.5 19S23 29 16 29S4.5 25 5.5 19S10 8 16 8Z"/>',
    top: 8,
    eye: 18,
    half: 10.5,
  },
};

const TOPS = [
  "none",
  "antenna",
  "heart",
  "twin",
  "cat",
  "bunny",
  "sprout",
  "bow",
  "curl",
  "propeller",
] as const;
const EYES = ["dot", "big", "oval", "button", "visor", "cyclops"] as const;
const MOUTHS = ["smile", "cat", "o", "grin", "fang", "tiny"] as const;
const MARKS = ["none", "freckles", "bolts", "gem"] as const;

export interface Face {
  body: keyof typeof BODIES;
  tint: string;
  accent: string;
  top: (typeof TOPS)[number];
  eyes: (typeof EYES)[number];
  /** Half the distance between the eyes. */
  gap: number;
  mouth: (typeof MOUTHS)[number];
  cheeks: boolean;
  mark: (typeof MARKS)[number];
  /** Where in its cycle the blink starts, so two bots side by side do not blink together. */
  blink: number;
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
    tint: pick(TINTS),
    accent: pick(ACCENTS),
    top: pick(TOPS),
    eyes: pick(EYES),
    gap: pick([4.6, 5.4, 6.2]),
    mouth: pick(MOUTHS),
    cheeks: next() < 0.6,
    mark: pick(MARKS),
    blink: Math.round(next() * 46) / 10,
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
  // 360 faces to go round, so this ends long before the cap in any real project.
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

/** Ears, antennae and the like: what is behind the head, then what is on it. */
function topPieces(f: Face, b: Body): [string, string] {
  const t = b.top;
  const h = b.half;
  const a = f.accent;
  const stalk = (to: number) =>
    `<path d="M16 ${t + 0.5}V${to}" stroke="${INK}" stroke-width="1.2" stroke-linecap="round"/>`;
  switch (f.top) {
    case "antenna":
      return [
        stalk(t - 3.4) + `<circle class="bf-glow" cx="16" cy="${t - 4.6}" r="1.7" fill="${a}"/>`,
        "",
      ];
    case "heart": {
      const y = t - 5;
      return [
        stalk(t - 3.4) +
          `<path class="bf-glow" d="M16 ${y + 1.9}C13 ${y} 13.6 ${y - 2.5} 16 ${y - 1}C18.4 ${y - 2.5} 19 ${y} 16 ${y + 1.9}Z" fill="${a}"/>`,
        "",
      ];
    }
    case "twin":
      return [
        `<path d="M13.6 ${t + 1}L11.6 ${t - 2.6}M18.4 ${t + 1}L20.4 ${t - 2.6}" stroke="${INK}" stroke-width="1.1" stroke-linecap="round"/>` +
          `<circle class="bf-glow" cx="11.3" cy="${t - 3.4}" r="1.3" fill="${a}"/><circle class="bf-glow" cx="20.7" cy="${t - 3.4}" r="1.3" fill="${a}"/>`,
        "",
      ];
    case "cat": {
      const ear = (s: number) =>
        `<path d="M${r(16 + s * h * 0.9)} ${t + 5}L${r(16 + s * h * 0.72)} ${t - 3}L${r(16 + s * h * 0.15)} ${t + 1.5}Z" fill="${f.tint}"/>` +
        `<path d="M${r(16 + s * h * 0.74)} ${t + 3}L${r(16 + s * h * 0.68)} ${t - 1}L${r(16 + s * h * 0.38)} ${t + 1.8}Z" fill="${a}" opacity=".55"/>`;
      return [ear(-1) + ear(1), ""];
    }
    case "bunny": {
      const ear = (s: number) => {
        const x = 16 + s * 3.6;
        const rot = `transform="rotate(${s * 10} ${x} ${t - 2})"`;
        return (
          `<ellipse cx="${x}" cy="${t - 2}" rx="2.3" ry="5" fill="${f.tint}" ${rot}/>` +
          `<ellipse cx="${x}" cy="${t - 1.6}" rx="1" ry="3.3" fill="${a}" opacity=".5" ${rot}/>`
        );
      };
      return [ear(-1) + ear(1), ""];
    }
    case "sprout":
      return [
        `<path d="M16 ${t + 0.5}V${t - 2.4}" stroke="#3daa6a" stroke-width="1.1" stroke-linecap="round"/>` +
          `<path d="M16 ${t - 2.4}q-3.2-.4-3.6-3.2q3-.2 3.6 3.2Z" fill="#4cc47e"/>` +
          `<path d="M16 ${t - 2}q2.8-.2 3.4-2.8q-2.8-.4-3.4 2.8Z" fill="#6bd895"/>`,
        "",
      ];
    case "bow": {
      const x = r(16 + h * 0.5);
      const y = t + 2.4;
      return [
        "",
        `<path d="M${x} ${y}l-3-1.8v3.6zM${x} ${y}l3-1.8v3.6z" fill="${a}"/><circle cx="${x}" cy="${y}" r="1" fill="${a}"/>`,
      ];
    }
    case "curl":
      return [
        "",
        `<path d="M16 ${t + 0.6}c-.2-2 .6-3.6 2.4-3.6c1 0 1.4 1.2.4 1.6" stroke="${INK}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`,
      ];
    case "propeller":
      return [
        "",
        `<path d="M12 ${t + 1.8}a4 3.4 0 0 1 8 0z" fill="${a}"/>` +
          `<path d="M16 ${t - 1.4}v-1.4" stroke="${INK}" stroke-width="1"/>` +
          `<g class="bf-prop"><ellipse cx="16" cy="${t - 3}" rx="3.4" ry=".8" fill="${INK}"/></g>`,
      ];
    default:
      return ["", ""];
  }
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
  const w = f.eyes === "cyclops" ? 2.6 : 1.7;
  const visor =
    f.eyes === "visor"
      ? `<rect x="${r(16 - f.gap - 3.2)}" y="${y - 2.7}" width="${r(2 * f.gap + 6.4)}" height="5.4" rx="2.7" fill="${INK}"/>`
      : "";
  const each = (draw: (x: number) => string) => xs.map(draw).join("");
  const blink = (eyes: string, shift = "") =>
    `<g class="bf-look"${shift}><g class="bf-blink" style="animation-delay:-${f.blink}s">${eyes}</g></g>`;
  const brows = (dy: number, tilt: number) =>
    f.eyes === "visor"
      ? ""
      : each(
          (x) =>
            `<path d="M${r(x - 1.7)} ${r(y - dy + (x < 16 || xs.length === 1 ? -tilt : tilt))}L${r(x + 1.7)} ${r(y - dy + (x < 16 || xs.length === 1 ? tilt : -tilt))}" stroke="${INK}" stroke-width="1" stroke-linecap="round"/>`,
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
        each((x) => {
          const s = x <= 16 ? 1 : -1;
          return `<path d="M${r(x - s * 1.3)} ${y - 1.5}l${s * 2.3} 1.5l${-s * 2.3} 1.5" ${stroke}/>`;
        }) +
        `<path class="bf-tear" d="M${r(xs[0] - 1)} ${y + 2}q-1 1.6 0 2.3q1-.7 0-2.3z" fill="#7cc8ff"/>`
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
        (f.eyes === "visor"
          ? ""
          : each((x) => `<path d="M${r(x - 1.6)} ${y - 3.7}q1.6-1.2 3.2 0" ${stroke}/>`))
      );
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
      return `<path d="M14 ${m}q1 1.1 2 0q1 1.1 2 0" ${stroke}/>`;
    case "o":
      return `<ellipse cx="16" cy="${m + 0.2}" rx=".8" ry=".95" fill="${INK}"/>`;
    case "fang":
      return (
        `<path d="M14.3 ${m}q1.7 1.5 3.4 0" ${stroke}/>` +
        `<path d="M14.9 ${m + 0.55}l.5 1 .5-.75z" fill="#fff" stroke="${INK}" stroke-width=".35"/>`
      );
    case "tiny":
      return `<path d="M15.2 ${m + 0.3}h1.6" ${stroke}/>`;
    default:
      return `<path d="M14.3 ${m}q1.7 1.5 3.4 0" ${stroke}/>`;
  }
}

function moodProp(mood: BotMood | null): string {
  const star = (x: number, y: number, s: number, cls: string) =>
    `<path class="bf-tw ${cls}" d="M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z" fill="#fff"/>`;
  switch (mood) {
    case "idle":
      return (
        `<text class="bf-z" x="22.6" y="10" font-size="7" font-weight="800" fill="#fff">z</text>` +
        `<text class="bf-z bf-z2" x="26.6" y="6" font-size="5.5" font-weight="800" fill="#fff">z</text>`
      );
    case "working":
      return `<g class="bf-gear"><circle cx="26.6" cy="5.4" r="2.9" fill="none" stroke="#fff" stroke-width="1.8" stroke-dasharray="1.52 1.52"/><circle cx="26.6" cy="5.4" r="2.1" fill="#fff"/><circle cx="26.6" cy="5.4" r=".9" fill="#6b5aa6"/></g>`;
    case "thinking":
      return (
        `<circle class="bf-d bf-d1" cx="22.8" cy="8.2" r=".8" fill="#fff"/>` +
        `<circle class="bf-d bf-d2" cx="25.4" cy="5.8" r="1.1" fill="#fff"/>` +
        `<circle class="bf-d bf-d3" cx="28.6" cy="3.2" r="1.6" fill="#fff"/>`
      );
    case "waiting":
      return `<g class="bf-bang"><circle cx="27" cy="5" r="3.6" fill="#ffb43d" stroke="#fff" stroke-width=".8"/><path d="M27 3.1v2.5" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/><circle cx="27" cy="7.2" r=".75" fill="#fff"/></g>`;
    case "done":
      return star(26.5, 6, 2.6, "") + star(5.5, 7, 1.8, "bf-tw2");
    default:
      return "";
  }
}

/** The bot's face as SVG markup, in a 32 by 32 box, for its seed and what it is doing. */
export function botFaceSvg(seed: string, mood: BotMood | null): string {
  const f = botFace(seed);
  const b = BODIES[f.body];
  const gap = f.eyes === "cyclops" ? 0 : Math.min(f.gap, b.half - 3.2);
  const xs = f.eyes === "cyclops" ? [16] : [r(16 - gap), r(16 + gap)];
  const m = b.eye + (f.eyes === "cyclops" ? 5 : 4.2);
  const [back, front] = topPieces(f, b);
  const cheekX = Math.min(gap + 2.8, b.half - 1.8);
  const cheeks =
    f.cheeks && f.eyes !== "cyclops"
      ? [-1, 1]
          .map(
            (s) =>
              `<ellipse cx="${r(16 + s * cheekX)}" cy="${b.eye + 2.5}" rx="1.6" ry="1" fill="${BLUSH}" opacity=".55"/>`,
          )
          .join("")
      : "";
  let marks = "";
  let bolts = "";
  if (f.mark === "freckles")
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
  if (f.mark === "bolts")
    bolts = [-1, 1]
      .map(
        (s) => `<circle cx="${r(16 + s * b.half)}" cy="${b.eye + 1}" r="1.5" fill="${f.accent}"/>`,
      )
      .join("");
  if (f.mark === "gem" && f.top !== "propeller")
    marks = `<path d="M16 ${b.top + 2}l1.3 1.4-1.3 1.4-1.3-1.4z" fill="${f.accent}"/>`;
  return (
    `<svg viewBox="0 0 32 32" class="bf" xmlns="http://www.w3.org/2000/svg">` +
    `<g class="bf-body">${back}${bolts}<g fill="${f.tint}">${b.shape}</g>` +
    `<ellipse cx="${r(16 - b.half * 0.45)}" cy="${b.top + 3.4}" rx="2.4" ry="1.3" fill="#fff" opacity=".7" transform="rotate(-25 ${r(16 - b.half * 0.45)} ${b.top + 3.4})"/>` +
    `${front}${cheeks}${marks}${eyesAndBrows(f, b, xs, mood)}${mouthOf(f, m, mood)}</g>` +
    `${moodProp(mood)}</svg>`
  );
}
