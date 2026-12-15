import type { PetColor, PetSpecies } from "../pet";

import { tintPetHex } from "./colors";

import {
  blob,
  dot,
  groundShadow,
  line,
  OUTLINE,
  oval,
  type PetArt,
  type PetLayer,
  type PetShape,
} from "./shapes";

const EGG =
  "M100 16 C142 16 170 78 170 118 C170 160 140 188 100 188 C60 188 30 160 30 118 C30 78 58 16 100 16 Z";

const shell = (fill: string): PetShape => ({ kind: "path", d: EGG, fill });
// A thin warm outline and soft lighting, so the egg sits beside the vinyl figures it hatches into.
const outline: PetShape = {
  kind: "path",
  d: EGG,
  stroke: "#5A3A3A",
  strokeWidth: 2.5,
  opacity: 0.55,
};
/** Light from the upper left over a shaded lower right, laid over the pattern. */
const shading: PetShape = {
  kind: "path",
  d: EGG,
  fill: {
    cx: 0.44,
    cy: 0.4,
    r: 0.7,
    fx: 0.34,
    fy: 0.22,
    stops: [
      { offset: 0, color: "#FFFFFF", opacity: 0.5 },
      { offset: 0.42, color: "#FFFFFF", opacity: 0 },
      { offset: 0.84, color: "#2A1626", opacity: 0.2 },
      { offset: 1, color: "#2A1626", opacity: 0.3 },
    ],
  },
};
const shine: PetShape = {
  kind: "ellipse",
  cx: 72,
  cy: 62,
  rx: 10,
  ry: 20,
  rotate: 24,
  fill: {
    cx: 0.5,
    cy: 0.5,
    r: 0.5,
    stops: [
      { offset: 0, color: "#FFFFFF", opacity: 0.8 },
      { offset: 1, color: "#FFFFFF", opacity: 0 },
    ],
  },
};

const patterns: Record<PetSpecies, PetShape[]> = {
  pig: [
    shell("#F6A9B8"),
    dot(70, 70, 10, "#E98AA0"),
    dot(128, 92, 13, "#E98AA0"),
    dot(84, 132, 9, "#E98AA0"),
    dot(124, 154, 8, "#E98AA0"),
    dot(62, 160, 6, "#E98AA0"),
    line("M140 122 c0 -12 16 -12 16 0 c0 9 -11 9 -11 2", "#C9607A", 4),
  ],
  panda: [
    shell("#FAFAF5"),
    {
      kind: "path",
      d: "M50 72 C46 44 80 30 96 44 C106 54 92 78 74 82 C62 84 52 80 50 72 Z",
      fill: "#24242C",
    },
    {
      kind: "path",
      d: "M152 110 C168 104 172 130 164 146 C156 160 136 156 138 140 C140 126 142 114 152 110 Z",
      fill: "#24242C",
    },
    oval(84, 162, 14, 10, "#24242C", { strokeWidth: 0 }),
    blob("M112 66 C128 42 156 40 164 48 C150 60 132 72 112 66 Z", "#6CBF45"),
    line("M115 65 C130 56 146 50 160 48", "#3F8A2A", 2),
  ],
};

/** The zigzag crack, revealed a little more each consecutive day toward hatching. */
const CRACK_POINTS = [
  [118, 30],
  [110, 44],
  [122, 54],
  [108, 68],
  [120, 80],
  [104, 94],
  [116, 106],
  [100, 118],
];
const SIDE_CRACK = "M44 104 L56 100 L52 112 L66 110 L62 122";

/** Cracks that spread from the main one as a ready egg is tapped, one more every two taps. */
const TAP_CRACKS = [
  "M120 84 L132 92 L128 104 L142 110",
  "M100 118 L90 128 L98 138 L86 148",
  "M86 40 L94 52 L84 60 L92 70",
  "M138 130 L150 126 L146 140 L158 144",
  "M60 140 L72 136 L70 150 L82 154",
];

/** The cracks for `days` of streak and, once the egg is ready, `taps` toward breaking it open. */
export function eggCracks(days: number, taps = 0): PetShape[] {
  if (days <= 0) return [];
  const visible = CRACK_POINTS.slice(0, Math.min(days, 7) + 1);
  const d = visible.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`).join(" ");
  const cracks = [line(d, OUTLINE, 3)];
  if (days >= 5) cracks.push(line(SIDE_CRACK, OUTLINE, 3));
  for (const crack of TAP_CRACKS.slice(0, Math.ceil(taps / 2)))
    cracks.push(line(crack, OUTLINE, 3));
  return cracks;
}

// The fills that are the egg's body, which a pet color tints; the rest (bellies, seeds, water,
// bamboo) keeps its color, like the pictures' body masks.
const bodyFills: Record<PetSpecies, string[]> = {
  pig: ["#F6A9B8", "#E98AA0"],
  panda: ["#24242C"],
};

function tinted(species: PetSpecies, color: PetColor): PetShape[] {
  if (color === "original") return patterns[species];
  const body = bodyFills[species];
  return patterns[species].map((shape) =>
    typeof shape.fill === "string" && body.includes(shape.fill)
      ? { ...shape, fill: tintPetHex(shape.fill, color) }
      : shape,
  );
}

/**
 * An egg of each species in its pet color, with the crack for `days` consecutive login days and
 * `taps` to hatch.
 */
export function eggArt(
  species: PetSpecies,
  days = 0,
  taps = 0,
  color: PetColor = "original",
): PetArt {
  return [
    groundShadow(56),
    { clip: EGG, shapes: [...tinted(species, color), shading] },
    { shapes: [shine, outline, ...eggCracks(days, taps)] },
  ];
}

const SHINE = "#FFF1A8";

/** The light that bursts out of a cracking egg: a warm glow with rays, centered on the shell. */
export function hatchShineLayer(): PetLayer {
  const rays = Array.from({ length: 12 }, (_, index): PetShape => {
    const angle = (index * Math.PI) / 6;
    const [inner, outer] = index % 2 === 0 ? [52, 96] : [56, 82];
    const point = (radius: number) =>
      `${Math.round(100 + Math.cos(angle) * radius)} ${Math.round(112 + Math.sin(angle) * radius)}`;
    return line(`M${point(inner)} L${point(outer)}`, SHINE, 7);
  });
  return {
    shapes: [{ kind: "circle", cx: 100, cy: 112, r: 50, fill: SHINE, opacity: 0.85 }, ...rays],
  };
}
