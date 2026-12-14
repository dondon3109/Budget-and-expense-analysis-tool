import { PET_REACTION_MOTION, type PetHatchedStage, type PetReaction } from "@zoption/shared";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { liveWave, waveFold } from "../liveWave";
import { foldNormals } from "./foldNormals";
import { dressDetails } from "./pandaDetails";
import { eye, mouth } from "./pandaFace";
import { dressPanda } from "./pandaOutfit";
import { pandaModel } from "./pandaShape";
import { pigModel, type PigModel, type PigStage } from "./pigShape";

// PROTOTYPE: the Baby and Juvenile pig as a real 3D figure, modeled on a soft clay toy (the
// shapes are in pigShape.ts): one seamless, smoothly blended body in matte pastel peach with a soft
// velvet sheen, a deeper snout with deep nostrils, rose-brown split hooves, round soles or trotters,
// wide-set glossy brown eyes with one highlight, a thin smile, and soft blush, lit like a bright
// white studio product shot. The other species, stages, and health looks still draw the SVG figure (PetFigure.tsx)
// until this is approved and rolled out.

export interface Palette {
  body: string;
  snout: string;
  nostril: string;
  hoof: string;
  blush: string;
  /** The creases' warm shadow (see `CREASE`), as linear RGB. */
  crease: readonly [number, number, number];
  /**
   * Whether the hoof color's edge is a groove (the pig's hoof caps, set into the skin) rather than
   * just a change of color (the panda's black fur).
   */
  groove: boolean;
  /**
   * How much of the velvet sheen the hoof color keeps (1 all of it). The sheen is the body's pale
   * glow, so on the panda's black fur it would turn any patch facing the light silver grey.
   */
  hoofSheen: number;
  /**
   * How much of the shine the hoof color keeps, from the key light and the room's reflections alike
   * (1 all of it). On black fur the shine is all the light there is, so a limb turned to the key
   * light washed out to pale grey, and the reflections streaked it like patent leather.
   */
  hoofGloss: number;
  /**
   * How much of the direct light's diffuse glow the hoof color keeps (1 all of it). Black fur lit
   * head on by the strong key light otherwise reads as mid grey, as if it were another material.
   */
  hoofMatte: number;
  /**
   * How much the hoof color lifts where a surface turns away from the viewer or up to the sky (0
   * none): the soft fill light that lets a matte black limb read as round instead of a flat cut-out.
   */
  hoofRim: number;
  /**
   * How soft the edge of the hoof color is, in the color field's own units (0 a crisp cut). The
   * panda's black fur fades into the white over a short soft edge, like flocked fur.
   */
  hoofSoft: number;
  /** How much of its own color the material adds back as scattered light: plain, and squared. */
  scatter: readonly [number, number];
  /** The eyes' iris color and size (1 is the pig's). */
  iris: string;
  eyeSize: number;
  /** The color of a happy, shut eye's arch: dark on the pig, light on the panda's black patch. */
  lid: string;
  /** The closed smile's color. */
  mouthLine: string;
  /**
   * How much the fur ruffles the surface's shading (0 none): a fine, soft variation of its normal,
   * so a panda's white and black fur read as flocked fur rather than smooth plastic. It changes
   * only the light, never the outline.
   */
  fur: number;
}

/** The 3D species. */
export type Species3D = "pig" | "panda";

const mix = (a: string, b: string, t: number) =>
  `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

/** The pig's original pastel peach, before a pet color tints it. */
export const PIG_BODY = "#EEBDAE";

/** The panda's original white fur and black patches, before a pet color tints them. */
export const PANDA_BODY = "#F2EFEA";
export const PANDA_PATCH = "#2E2B2F";

/**
 * The creases between the parts, shaded as light failing to reach into a fold rather than painted
 * on: they darken the light falling there (all the bounced and scattered light, `direct` of the
 * direct light) instead of the color, so a crease the key light shines into stays lighter than one
 * turned from it, as on the toy. Each fades out from the seam with no edge: a tight core
 * (`core` wide, `coreDark` deep) where the parts meet, and a soft shadow that reaches `under` into
 * the part pressed on (the body under an arm, the head under an ear) and only `over` up the part
 * pressing. Its color is the palette's `crease`: a warm shadow on the pig, so a fold deepens the
 * pink toward rose instead of grey, and a neutral one on the panda's white fur.
 */
const CREASE = {
  core: 0.008,
  coreDark: 0.6,
  under: 0.05,
  underDark: 0.6,
  over: 0.02,
  overDark: 0.35,
  direct: 0.7,
};

/**
 * The fur's ruffle (see the palette's `fur`): soft value noise in the rest pose's space, so it sticks
 * to the surface as it moves, tilting the normal by up to `fur`. On the black fur it is soft tufts
 * about `FUR_TUFT` across; on the white fur, where tufts that size show as blotches, only a fine
 * grain about `FUR_GRAIN` across (two pixels at full size). Each fades out where it would cover
 * less than about a pixel, so it never sparkles when small.
 */
const FUR_TUFT = 0.05;
const FUR_GRAIN = 0.016;
/** How strong the white fur's grain is, as a share of the black fur's tufts. */
const FUR_GRAIN_AMOUNT = 0.4;
const FUR_GLSL = `float furHash( vec3 p ) {
	return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 );
}
float furNoise( vec3 p ) {
	vec3 i = floor( p );
	vec3 f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix(
		mix( mix( furHash( i ), furHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( furHash( i + vec3( 0, 1, 0 ) ), furHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( furHash( i + vec3( 0, 0, 1 ) ), furHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( furHash( i + vec3( 0, 1, 1 ) ), furHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
		f.z );
}
vec3 furTilt( vec3 q ) {
	return vec3( furNoise( q ), furNoise( q + 17.3 ), furNoise( q + 41.9 ) ) - 0.5;
}
vec3 furNormal( vec3 n, vec3 rest, float black ) {
	if ( FUR <= 0.0 ) return n;
	// The black fur's tufts: two octaves, the finer turned off the grid, so no square cells show.
	vec3 q = rest / ${FUR_TUFT.toFixed(3)};
	vec3 r = mat3( 0.8, 0.36, -0.48, -0.6, 0.48, -0.64, 0.0, 0.8, 0.6 ) * q * 2.1;
	vec3 tufts = ( 0.6 * furTilt( q ) + 0.4 * furTilt( r ) ) * ( 1.0 - smoothstep( 0.25, 0.5, length( fwidth( q ) ) ) );
	// The white fur's grain.
	vec3 p = rest / ${FUR_GRAIN.toFixed(3)};
	vec3 grain = furTilt( p ) * ( 1.0 - smoothstep( 0.6, 1.0, length( fwidth( p ) ) ) ) * FUR_GRAIN_AMOUNT;
	vec3 g = mix( grain, tufts, black );
	g -= n * dot( g, n );
	return normalize( n + g * FUR * 2.0 );
}`;
/**
 * The pig's palette from its (tinted) body color. Each part keeps the same relation to the body as
 * on the reference clay toy: a slightly deeper snout, deep rose nostrils and blush, and rose-brown
 * hooves, so a tinted pig stays consistent.
 */
export function pigPalette(body: string): Palette {
  return {
    body,
    snout: mix(body, "#EE7C68", 0.7),
    nostril: mix(body, "#A3302A", 0.85),
    hoof: mix(body, "#8A3326", 0.9),
    blush: mix(body, "#E8685A", 0.75),
    crease: [0.6, 0.4, 0.38],
    groove: true,
    hoofSheen: 1,
    hoofGloss: 1,
    hoofMatte: 1,
    hoofRim: 0,
    hoofSoft: 0,
    scatter: [0.08, 0.56],
    iris: "#4B2418",
    eyeSize: 1,
    lid: "#3A1A14",
    mouthLine: "#6E3029",
    fur: 0,
  };
}

/**
 * The panda's palette from its (tinted) fur and patch colors: a creamy muzzle, a nose a little
 * darker than the patches, soft pink blush and paw pads, and a neutral grey crease shadow, since
 * a warm one turns white fur pink. White already scatters near full brightness, so it adds back
 * less of its color than the pig, or it glows.
 */
export function pandaPalette(body: string, patch: string): Palette {
  return {
    body,
    snout: mix(body, "#FFF6E8", 0.5),
    nostril: mix(patch, "#000000", 0.4),
    hoof: patch,
    // A faint blush, just warming the cheek, like the fur toy's.
    blush: mix(body, "#F08C96", 0.4),
    crease: [0.5, 0.48, 0.5],
    groove: false,
    hoofSheen: 0.15,
    hoofGloss: 0.06,
    hoofMatte: 0.25,
    hoofRim: 0,
    hoofSoft: 0.3,
    scatter: [0.04, 0.22],
    // Smaller and darker, so each eye sits inside its patch with black showing all round.
    iris: "#40200F",
    eyeSize: 0.85,
    lid: body,
    // A fine dark line, like the stitched mouth of a plush bear, rather than a red lip.
    mouthLine: mix(patch, "#000000", 0.2),
    fur: 0.12,
  };
}

/**
 * Per-vertex colors from the mesh's regions (snout, nostril, blush) in this palette. The hooves
 * are painted by the material (softSkin), which keeps their edges sharp.
 */
function pigColors(regions: Float32Array, o: Palette) {
  const body = new THREE.Color(o.body);
  const snout = new THREE.Color(o.snout);
  const nostril = new THREE.Color(o.nostril);
  const blush = new THREE.Color(o.blush);
  const colors = new Float32Array(regions.length);
  const c = new THREE.Color();
  for (let v = 0; v < regions.length / 3; v += 1) {
    c.copy(body)
      .lerp(blush, regions[v * 3 + 2]! * 0.85)
      .lerp(snout, regions[v * 3]!)
      .lerp(nostril, regions[v * 3 + 1]!);
    colors.set([c.r, c.g, c.b], v * 3);
  }
  return colors;
}

/**
 * Soft matte clay with a velvet sheen, like a flocked vinyl toy: light rolls off its edges in a
 * pale glow instead of a shine, and some of the surface color is added back everywhere, as light
 * scattering inside soft material would. The squared term adds back more of the color's own hue
 * than of its lightness, so the shadows stay a warm, saturated pink and never go grey.
 */
function softSkin(o: Palette, waves: boolean) {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0,
    sheen: 0.25,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(mix(o.body, "#FFF4EE", 0.6)),
  });
  material.onBeforeCompile = (shader) => {
    // The hoof caps and soles: the hoof color cut at the hoof field's 0.5 level, antialiased over
    // one pixel, so the edge is as crisp as the eyes' however coarse the mesh is there. Where an
    // arm or a leg meets the body, an ear meets the head, and the head sits on the body, round
    // each hoof cap and sole, and down the groove where the toes part, the fold shades the light
    // reaching it (see `CREASE`), so the parts read as separate pieces pressed together.
    shader.uniforms.hoofColor = { value: new THREE.Color(o.hoof) };
    shader.uniforms.creaseColor = { value: new THREE.Color(...o.crease) };
    shader.defines = {
      ...shader.defines,
      CREASE_CORE: CREASE.core.toFixed(4),
      CREASE_CORE_DARK: CREASE.coreDark.toFixed(3),
      CREASE_UNDER: CREASE.under.toFixed(4),
      CREASE_UNDER_DARK: CREASE.underDark.toFixed(3),
      CREASE_OVER: CREASE.over.toFixed(4),
      CREASE_OVER_DARK: CREASE.overDark.toFixed(3),
      CREASE_DIRECT: CREASE.direct.toFixed(3),
      HOOF_GROOVE: o.groove ? "0.3" : "0.0",
      HOOF_SHEEN: o.hoofSheen.toFixed(3),
      HOOF_GLOSS: o.hoofGloss.toFixed(3),
      HOOF_MATTE: o.hoofMatte.toFixed(3),
      HOOF_RIM: o.hoofRim.toFixed(3),
      HOOF_SOFT: o.hoofSoft.toFixed(3),
      FUR: o.fur.toFixed(3),
      FUR_GRAIN_AMOUNT: FUR_GRAIN_AMOUNT.toFixed(3),
      SCATTER: o.scatter[0].toFixed(3),
      SCATTER_SQUARED: o.scatter[1].toFixed(3),
    };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 hoof;\nattribute vec3 crease;\nvarying vec3 vHoof;\nvarying vec3 vCrease;\nvarying vec3 vRest;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\n\tvHoof = hoof;\n\tvCrease = crease;\n\tvRest = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform vec3 hoofColor;\nuniform vec3 creaseColor;\nvarying vec3 vHoof;\nvarying vec3 vCrease;\nvarying vec3 vRest;\n${FUR_GLSL}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\n\tnormal = furNormal( normal, vRest, onHoof );",
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n\tfloat hoofEdge = max( fwidth( vHoof.x ) * 0.75, HOOF_SOFT );\n\tfloat onHoof = smoothstep( 0.5 - hoofEdge, 0.5 + hoofEdge, vHoof.x );\n\tfloat split = exp( -abs( vHoof.y ) / 0.01 ) * smoothstep( 0.1, 0.9, vHoof.z ) * onHoof;\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, hoofColor, onHoof );\n\tfloat rim = 1.0 - smoothstep( 0.0, hoofEdge * 4.0, abs( vHoof.x - 0.5 ) );\n\tfloat creaseReach = vCrease.x < 0.0 ? CREASE_UNDER : CREASE_OVER;\n\tfloat creaseDepth = vCrease.x < 0.0 ? CREASE_UNDER_DARK : CREASE_OVER_DARK;\n\tfloat creaseDark = CREASE_CORE_DARK * exp( -abs( vCrease.x ) / CREASE_CORE ) * vCrease.y + creaseDepth * exp( -abs( vCrease.x ) / creaseReach ) * vCrease.z + HOOF_GROOVE * rim;\n\tvec3 creaseOcclusion = mix( vec3( 1.0 ), creaseColor, clamp( creaseDark, 0.0, 1.0 ) ) * ( 1.0 - 0.75 * split );",
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_fragment>",
      "#include <lights_physical_fragment>\n\tmaterial.sheenColor *= mix( 1.0, HOOF_SHEEN, onHoof );",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * SCATTER + diffuseColor.rgb * diffuseColor.rgb * SCATTER_SQUARED;\n\tfloat hoofFill = 0.65 * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.0 ) + 0.35 * saturate( normal.y );\n\ttotalEmissiveRadiance += ( diffuseColor.rgb + 0.04 ) * hoofFill * onHoof * HOOF_RIM;",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <aomap_fragment>",
      "#include <aomap_fragment>\n\treflectedLight.indirectDiffuse *= creaseOcclusion;\n\treflectedLight.indirectSpecular *= creaseOcclusion * mix( 1.0, HOOF_GLOSS, onHoof );\n\treflectedLight.directDiffuse *= mix( vec3( 1.0 ), creaseOcclusion, CREASE_DIRECT ) * mix( 1.0, HOOF_MATTE, onHoof );\n\treflectedLight.directSpecular *= creaseOcclusion * mix( 1.0, HOOF_GLOSS, onHoof );\n\ttotalEmissiveRadiance *= creaseOcclusion;",
    );
    // Wrapped light: each light reaches a little past the side facing it and fades out flat, the
    // way it scatters into soft material, so its edge never draws a hard line across a curve. On a
    // pig whose arms wave, the shine takes only the light that truly reaches the surface: just past
    // an edge the wrapped light meets a shine with no falloff there, which draws a thin white line
    // round an arm held up in front of the body or the head.
    const wrapped = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      "float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",
      "float lit = saturate( ( dot( geometryNormal, directLight.direction ) + 0.12 ) / 1.12 );\n\tfloat dotNL = lit * lit;",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_pars_fragment>",
      waves
        ? wrapped
            .replace(
              "vec3 irradiance = dotNL * directLight.color;",
              "vec3 irradiance = dotNL * directLight.color;\n\tvec3 reaching = saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color;",
            )
            .replace("irradiance * BRDF_GGX(", "reaching * BRDF_GGX(")
        : wrapped,
    );
  };
  return material;
}

/** A soft round shadow on the floor under the pet, `width` by `depth`, `z` forward. */
function contactShadow([width, depth, z]: readonly [number, number, number]) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(90,60,56,0.42)");
  g.addColorStop(0.45, "rgba(90,60,56,0.18)");
  g.addColorStop(1, "rgba(90,60,56,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  // Read as sRGB; as linear data the dark shadow brightens into a pink haze on the white card.
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.002, z);
  return mesh;
}

function buildPig(model: PigModel, o: Palette) {
  const root = new THREE.Group();
  const shape = model.mesh();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(shape.positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(shape.normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(pigColors(shape.regions, o), 3));
  geometry.setAttribute("hoof", new THREE.BufferAttribute(shape.hoofs, 3));
  geometry.setAttribute("crease", new THREE.BufferAttribute(shape.creases, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(shape.skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(shape.skinWeight, 4));
  geometry.setIndex(new THREE.BufferAttribute(shape.indices, 1));

  // The rig: every bone at its pivot, so turning one swings its part around the joint.
  const bones = model.bones.map(() => new THREE.Bone());
  model.bones.forEach(({ at, parent }, i) => {
    const from = model.bones[parent]?.at ?? [0, 0, 0];
    bones[i]!.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    if (parent >= 0) bones[parent]!.add(bones[i]!);
  });
  const skin = new THREE.SkinnedMesh(geometry, softSkin(o, model.waves));
  // It casts the floor shadow but takes none itself: a shadow map speckles a curved surface, and
  // the crease shading (`CREASE`) already darkens the folds more softly.
  skin.castShadow = true;
  // The hop and the dance carry the pig past its rest bounds; never cull it.
  skin.frustumCulled = false;
  skin.add(bones[0]!);
  skin.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton(bones));
  root.add(skin);
  const boneAt = (name: string) => model.bones.findIndex((b) => b.name === name);
  const bone = (name: string) => bones[boneAt(name)]!;
  const armpits = foldNormals(skin, [
    [boneAt("armL"), boneAt("foreL")],
    [boneAt("armR"), boneAt("foreR")],
  ]);

  const head = bone("head");
  const headAt = new THREE.Vector3(...model.bones[2]!.at);
  const eyes = [eye(-1, model, head, headAt, o), eye(1, model, head, headAt, o)];
  const { smile, open, grin } = mouth(model, head, headAt, o.mouthLine);

  return {
    root,
    body: bone("body"),
    head,
    ears: [bone("earL"), bone("earR")],
    snout: bone("snout"),
    arms: [bone("armL"), bone("armR")],
    forearms: [bone("foreL"), bone("foreR")],
    legs: [bone("legL"), bone("legR")],
    bones,
    armpits,
    eyes,
    smile,
    open,
    grin,
  };
}

/** A running pig scene: `react` plays a tap's reaction, `dispose` frees the GPU resources. */
export interface PigScene {
  react(reaction: PetReaction): void;
  dispose(): void;
}

/**
 * A damped spring chasing a moving target. Parts on springs (ears, legs, snout, head) follow the
 * body a beat late and settle with a small wobble, which is what makes the motion read as alive
 * rather than a rigid toy being moved.
 */
class Spring {
  value = 0;
  velocity = 0;
  constructor(
    private stiffness: number,
    private damping: number,
  ) {}
  step(target: number, dt: number) {
    this.velocity += (this.stiffness * (target - this.value) - this.damping * this.velocity) * dt;
    this.value += this.velocity * dt;
    return this.value;
  }
}

/** A reaction's keyed value at progress `p`, eased between keys so the motion has no corners. */
function keyed(at: number[], values: number[], p: number) {
  for (let i = 1; i < at.length; i += 1) {
    if (p > at[i]!) continue;
    const q = (p - at[i - 1]!) / (at[i]! - at[i - 1]! || 1);
    const eased = q * q * (3 - 2 * q);
    return values[i - 1]! + (values[i]! - values[i - 1]!) * eased;
  }
  return values[values.length - 1]!;
}

// A reaction's hop is a fraction of the figure's height (the Baby's, scaled with the view), as in
// the SVG figure's CSS.
const FIGURE_HEIGHT = 3;

// How long a happy tap's wave lasts, in seconds: the hands swing up, wag, and come back down.
const WAVE = 1.6;

/**
 * The wave, a child's two-handed hello. Each arm stays as stiff as a plush toy's: the upper arm
 * turns at the shoulder until it points out to the side `lift` (radians) above level and a little
 * forward (`forward`), while the forearm swings round the elbow, keeping its bend, from hanging
 * down through pointing at the viewer to standing up, so the hands come up in front of the body
 * and end beside the head with the hooves facing the viewer. Raised, the whole arm sways about the
 * shoulder in the picture's plane by `sway` either way, `rate` times a second, and the elbow wags
 * the forearm with it by `wag`.
 */
export const WAVE_POSE = {
  lift: 0.45,
  forward: 0.4,
  sway: 0.2,
  wag: 0.2,
  rate: 2.6,
  // How far (seconds) a lively wave's forearm trails its shoulder's sway.
  lag: 0.045,
} as const;

/**
 * A waving arm, from its rest pose: the turn that raises its upper arm, and its elbow (the forearm's
 * hinge and bend, in the upper arm's frame). Raised, the forearm bends the other way from how it
 * hangs, about the same hinge turned to face the viewer, so the hoof faces the viewer too.
 */
function waveArm(model: PigModel, i: number) {
  const side = i === 0 ? -1 : 1;
  const at = (name: string) => new THREE.Vector3(...model.bones.find((b) => b.name === name)!.at);
  const elbow = at(i === 0 ? "foreL" : "foreR");
  const upper = elbow
    .clone()
    .sub(at(i === 0 ? "armL" : "armR"))
    .normalize();
  const forearm = new THREE.Vector3(...model.hands[i]!.wrist).sub(elbow).normalize();
  const hinge = upper.clone().cross(forearm).normalize();
  const basis = (a: THREE.Vector3, b: THREE.Vector3) => {
    const z = a.clone().cross(b).normalize();
    return new THREE.Matrix4().makeBasis(a, z.clone().cross(a), z);
  };
  // A straight wave raises the whole arm (shoulder to wrist) higher; the folding wave raises the
  // upper arm with its curl facing down, to be folded over.
  const straight = model.straightWave === true;
  const pose = model.straightPose ?? { lift: 0.55, curl: 0, reach: 0, twist: 0 };
  const lift = straight ? pose.lift : WAVE_POSE.lift;
  const lifted = new THREE.Vector3(
    side * Math.cos(lift),
    Math.sin(lift),
    straight ? (pose.ahead ?? WAVE_POSE.forward) : WAVE_POSE.forward,
  ).normalize();
  // A curled straight arm's forearm, in the arm's rest frame: its upper arm's line turned on up
  // toward the head by `curl`, about the axis that tips the raised arm toward the vertical.
  const tip = lifted
    .clone()
    .cross(new THREE.Vector3(0, 1, 0))
    .normalize();
  const rest = new THREE.Quaternion().setFromUnitVectors(upper, lifted).invert();
  const curled = upper.clone().applyAxisAngle(tip.applyQuaternion(rest), pose.curl);
  return {
    side,
    upper,
    hinge,
    forearm,
    bend: upper.angleTo(forearm),
    unbent: new THREE.Quaternion().setFromAxisAngle(hinge, -upper.angleTo(forearm)),
    // A straight arm's forearm turns onto its upper arm's line as it rises, curled on up by the
    // pose's `curl`, so it waves as one soft limb.
    straighten: new THREE.Quaternion().setFromUnitVectors(forearm, curled),
    // A straight arm swings the shortest way from its rest line up to the raised one, out to the
    // side, so on the way up and down it never turns toward the viewer.
    raised: straight
      ? new THREE.Quaternion().setFromUnitVectors(upper, lifted)
      : new THREE.Quaternion().setFromRotationMatrix(
          basis(lifted, new THREE.Vector3(0, 0, -side)).multiply(basis(upper, hinge).transpose()),
        ),
  };
}

/**
 * How far a waving arm is lifted (0 at rest, about 1 up), `waving` seconds into the wave: it
 * springs up like a soft limb with some weight (a damped spring's response to a step, which starts
 * still, overshoots by under a tenth, and settles), and eases back down over the last `fall` seconds
 * of a wave `length` seconds long.
 */
function lifted(waving: number, fall: number, length: number) {
  const decay = 6.5;
  const ring = 9;
  const spring = Math.exp(-decay * waving);
  const rise = 1 - spring * (Math.cos(ring * waving) + (decay / ring) * Math.sin(ring * waving));
  return rise * (1 - THREE.MathUtils.smoothstep(waving, length - fall, length));
}

/**
 * Renders the `stage` pig into `canvas` and animates it unless `still`: an idle life (breathing, a
 * head that wanders, ears that sway and now and then flick, a nose that twitches, a blink), and
 * each tap's reaction played inside the scene so the whole body follows through.
 */
export function mountPigScene(
  canvas: HTMLCanvasElement,
  {
    species = "pig",
    body,
    patch = PANDA_PATCH,
    still,
    stage,
  }: { species?: Species3D; body: string; patch?: string; still: boolean; stage: PetHatchedStage },
): PigScene {
  // The panda draws at every stage; the pig only at the stages `pigModel` has (PetModel.tsx).
  const panda = species === "panda" ? pandaModel(stage) : null;
  const model = panda ?? pigModel(stage as PigStage);
  // Where the head and snout bones rest; the idle breath and twitch move them around these.
  const headY = model.bones[2]!.at[1];
  const snoutY = model.bones[5]!.at[1] - headY;
  // Where the arms' shoulder pivots rest; the breath carries them with the body.
  const armAt = [6, 7].map((i) => new THREE.Vector3(...model.bones[i]!.at));

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  // Neutral tone mapping keeps the clay's peach hue; ACES drains its saturation toward grey.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.15;

  // Framed with headroom above the ears for the hop and the dance; a taller pig's camera stands
  // back and up in proportion, so it fills the canvas the same way. A big panda's camera also
  // rises a little (`frameUp`), keeping its headroom while the figure fills more of the canvas.
  const camera = new THREE.PerspectiveCamera(25, canvas.clientWidth / canvas.clientHeight, 0.1, 50);
  const frameUp = panda?.frameUp ?? 0;
  camera.position.set(0, 2.0 * model.view + frameUp, 9.4 * model.view);
  camera.lookAt(0, 1.66 * model.view + frameUp, 0.2);

  // Bright white studio lighting like a product shot: a strong key low from the right that leaves
  // the left side in warm shade, a rim behind, a glow along the right edge, and a little bounce
  // from the floor. There is no fill: the material's scattered
  // light (softSkin) keeps the shaded side pastel instead.
  const key = new THREE.DirectionalLight("#ffffff", 11.5);
  key.position.set(10, 3.5, 2.5);
  scene.add(key);
  // The floor shadow comes from a faint light high above instead, so it stays a short soft pool
  // inside the frame: from the low key it would stretch past the canvas edge and end in a line.
  const caster = new THREE.DirectionalLight("#ffffff", 0.01);
  caster.position.set(1.6, 6, 2.4);
  caster.castShadow = true;
  caster.shadow.mapSize.set(1024, 1024);
  caster.shadow.radius = 10;
  caster.shadow.camera.left = -3;
  caster.shadow.camera.right = 2;
  caster.shadow.camera.top = 3.4;
  caster.shadow.camera.bottom = -1;
  caster.shadow.bias = -0.0005;
  caster.shadow.normalBias = 0.05;
  scene.add(caster);
  const rim = new THREE.DirectionalLight("#ffffff", 0.6);
  rim.position.set(0, 3, -4);
  scene.add(rim);
  // The edge glow sits far enough behind that it only rims the right side: from the side it would
  // shine through the body (nothing casts shadows on the figure) onto the inside of the left arm.
  const edge = new THREE.DirectionalLight("#fff8f4", 3.25);
  edge.position.set(3, 1.5, -3);
  scene.add(edge);
  const bounce = new THREE.DirectionalLight("#ffece4", 0.5);
  bounce.position.set(0, -1, 4);
  scene.add(bounce);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.ShadowMaterial({ opacity: 0.035 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const shadow = contactShadow(model.shadow);
  scene.add(shadow);

  // A grown panda's big black limbs take more light and a soft velvet sheen, so each reads as a
  // round limb against the black yoke instead of a flat dark shape.
  const palette = !panda
    ? pigPalette(body)
    : panda.teeth
      ? {
          ...pandaPalette(body, patch),
          hoofSheen: 0.2,
          hoofMatte: 0.85,
          hoofGloss: 0.03,
          hoofRim: 1.5,
          fur: 0.08,
        }
      : pandaPalette(body, patch);
  const pet = buildPig(model, palette);
  scene.add(pet.root);
  // A grown panda's claws, nose line, and teeth (pandaDetails.ts); the teeth ride the open mouth.
  if (panda) dressDetails(panda, { open: pet.open, bones: pet.bones }, palette.mouthLine);
  const outfit = panda?.outfit
    ? dressPanda(
        panda,
        { head: pet.head, body: pet.body, forearm: pet.forearms[1]! },
        scene.environment,
      )
    : null;
  // A grown panda waves only its left hand: two raised arms read as hands up, and the Legend's
  // other fist keeps its staff upright, which a raised, turned fist could not hold along its grip.
  const waveArms = model.waves
    ? [waveArm(model, 0), model.oneHand ? undefined : waveArm(model, 1)]
    : [];
  // Where each elbow rests along its upper arm; a straight wave reaches by sliding it out.
  const elbowAt = pet.forearms.map((forearm) => forearm.position.clone());
  // A lively wave's arms follow their own path (liveWave.ts) instead of blending a raised pose in.
  const live = model.straightPose?.live;
  const liveArms = waveArms.map((waving, i) => {
    if (!waving || !live) return undefined;
    return liveWave(
      i === 0 ? -1 : 1,
      new THREE.Vector3(...model.bones[6 + i]!.at),
      new THREE.Vector3(...model.bones[10 + i]!.at),
      new THREE.Vector3(...model.hands[i]!.wrist),
      new THREE.Vector3(...model.hands[i]!.palm),
      live,
    );
  });
  const armTurn = new THREE.Quaternion();
  const foreTurn = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const hinge = new THREE.Vector3();
  const swayAxis = new THREE.Vector3();
  const bodyTurn = new THREE.Quaternion();

  // Springs for the parts that follow the body. Ears are loose and wobbly, legs a little firmer.
  const earSprings = [new Spring(140, 6), new Spring(140, 6)];
  const legSpring = new Spring(160, 12);
  const armSpring = new Spring(160, 12);
  const snoutSpring = new Spring(260, 9);
  const nodSpring = new Spring(90, 9);

  const BREATH = 3.6;
  let reaction: { kind: PetReaction; start: number } | null = null;
  let waveStart = -Infinity;
  // How long the current wave lasts (a tap mid-wave extends it), and how high the arms were when
  // a tap restarted a wave that was already coming down, so it rises again from there.
  let waveLength = WAVE;
  let upFrom = 0;
  let lastUp = 0;
  let foldFrom = 0;
  let lastFold = 0;
  // How high the pet was when a tap restarted its hop, so it hops on from there, not the floor.
  let liftFrom = 0;
  let lastLift = 0;
  let lastTime = 0;
  // Idle moments, each scheduled a few seconds apart so the pet never loops like a machine.
  let twitchAt = 1.5;
  let blinkAt = 2;
  let flickAt = 3;

  function pose(t: number) {
    const dt = Math.min(Math.max(t - lastTime, 0), 1 / 30);
    lastTime = t;

    // A tap's reaction: the hop, tilt, and squash keys the SVG figure uses, plus a joy curve that
    // opens the mouth and squints the eyes for a happy one.
    let lift = 0;
    let tilt = 0;
    let squash = 0;
    let joy = 0;
    if (reaction) {
      const motion = PET_REACTION_MOTION[reaction.kind];
      const p = (t - reaction.start) / (motion.ms / 1000);
      if (p >= 1) reaction = null;
      else {
        // A lively wave keeps its feet planted: it leans into the wave instead of hopping.
        const hops = !(live && reaction.kind === "happy");
        lift = hops ? -keyed(motion.at, motion.hop, p) * FIGURE_HEIGHT * model.view : 0;
        lift += liftFrom * (1 - THREE.MathUtils.smoothstep(p, 0, 0.35));
        tilt = hops ? (keyed(motion.at, motion.tilt, p) * Math.PI) / 180 : 0;
        squash = hops ? keyed(motion.at, motion.squash, p) : 0;
        if (reaction.kind === "happy" || reaction.kind === "combo") joy = Math.sin(Math.PI * p);
      }
    }
    const rise = dt > 0 ? (lift - lastLift) / dt : 0;
    lastLift = lift;

    const breath = Math.sin((t / BREATH) * Math.PI * 2);
    pet.root.position.y = lift;
    pet.root.rotation.z = tilt;
    const sy = 1 + squash;
    pet.root.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
    const [bx, by, bz] = model.breath ?? [0.012, 0.02, 0.012];
    pet.body.scale.set(1 + breath * bx, 1 + breath * by, 1 + breath * bz);
    // The shoulders ride the breath with the body: held still while it swells, they would sink
    // into it and pop back out with every breath.
    pet.arms.forEach((arm, i) => arm.position.copy(armAt[i]!).multiply(pet.body.scale));

    // The head rides a touch behind the breath, wanders slowly, and nods as the body moves.
    const nod = nodSpring.step(-rise * 0.05, dt);
    pet.head.position.y =
      headY + Math.sin((t / BREATH) * Math.PI * 2 - 0.5) * (model.headBob ?? 0.012);
    pet.head.rotation.x = Math.sin(t * 0.5) * 0.03 + nod;
    pet.head.rotation.z = Math.sin(t * 0.7) * 0.05 + Math.sin(t * 0.23) * 0.03;
    pet.head.rotation.y = Math.sin(t * 0.31) * 0.08;

    // Ears trail the body: rising swings them down, falling flicks them up, then they wobble.
    if (t > flickAt) {
      const ear = earSprings[Math.random() < 0.5 ? 0 : 1]!;
      ear.velocity -= 3.5;
      flickAt = t + 4 + Math.random() * 5;
    }
    pet.ears.forEach((ear, i) => {
      const side = i === 0 ? -1 : 1;
      const droop = earSprings[i]!.step(rise * 0.09, dt);
      ear.rotation.z = side * -droop * 0.8 + Math.sin(t * 1.4 + i * 1.7) * 0.04;
      ear.rotation.x = droop * 0.5;
    });

    // Legs lift while airborne and paddle during a dance.
    const tuck = legSpring.step(lift * 1.4, dt);
    const flap = armSpring.step(lift * 1.2, dt);
    const paddle = reaction?.kind === "combo" ? Math.sin(t * 22) * 0.25 * Math.min(lift * 4, 1) : 0;
    pet.legs.forEach((leg, i) => {
      leg.rotation.x = -tuck + (i === 0 ? paddle : -paddle) + Math.sin(t * 0.8 + i) * 0.02;
    });
    // Arms lift off the belly while airborne and paddle during a dance. Arms that hang free wave
    // after a happy tap instead: they spring up through the halfway pose (hands coming up in front
    // of the body) to the raised one, wag, and come back down the same way. All of it is 0 outside
    // a wave; the sine is never taken of an unbounded time, whose NaN would collapse every vertex
    // the arm bones touch, even at zero weight.
    const waving = t - waveStart;
    let up = 0;
    let wag = 0;
    let follow = 0;
    let hold = 0;
    let cheer = 0;
    let fold = 0;
    if (waving < waveLength) {
      const { smoothstep } = THREE.MathUtils;
      up = Math.max(lifted(waving, 0.5, waveLength), upFrom * (1 - smoothstep(waving, 0, 0.3)));
      fold = waveFold(waving, waveLength, foldFrom);
      const wagging =
        smoothstep(waving, 0.3, 0.55) *
        (1 - smoothstep(waving, waveLength - 0.6, waveLength - 0.35));
      wag = wagging * Math.sin((waving - 0.3) * Math.PI * 2 * WAVE_POSE.rate);
      // A lively wave's forearm swings a beat behind its upper arm, so the hand trails each swing.
      follow = wagging * Math.sin((waving - 0.3 - WAVE_POSE.lag) * Math.PI * 2 * WAVE_POSE.rate);
      // Its eyes squint shut happily as the arm comes up and stay so until it starts down.
      hold = live
        ? smoothstep(waving, 0.05, 0.15) *
          (1 - smoothstep(waving, waveLength - 0.4, waveLength - 0.1))
        : 0;
      // The pet keeps smiling while it waves, not only for the hop.
      cheer =
        smoothstep(waving, 0, 0.12) * (1 - smoothstep(waving, waveLength - 0.45, waveLength - 0.1));
    }
    lastUp = up;
    lastFold = fold;
    const { bodyLean = 0 } = model.straightPose ?? {};
    // A lively wave leans the body and tilts the head toward the waving arm as it rises, the head
    // a little further, and bobs the body down a touch on each swing; the turn is about the feet,
    // so they stay planted.
    if (bodyLean) {
      const toward = waveArms[0] ? -1 : 1;
      const eased = THREE.MathUtils.smootherstep(Math.min(up, 1), 0, 1);
      pet.root.rotation.z += -toward * bodyLean * eased;
      pet.head.rotation.z += -toward * bodyLean * 1.4 * eased;
      pet.root.position.y -= bodyLean * 0.12 * eased * Math.abs(wag);
    }
    // The Legend's hat brim shows its underside past a thin edge once the head tips more than about
    // 4 degrees, so its head (with the body's lean) never tips further either way.
    if (outfit) {
      const { clamp } = THREE.MathUtils;
      const tip = 0.07;
      pet.head.rotation.x = clamp(pet.head.rotation.x, -tip, tip);
      const roll = clamp(pet.root.rotation.z + pet.head.rotation.z, -tip, tip);
      pet.head.rotation.z = roll - pet.root.rotation.z;
    }
    pet.arms.forEach((arm, i) => {
      const side = i === 0 ? -1 : 1;
      // Set whole: the wave's turn below leaves the arm turned about y, which must not carry over.
      // Only arms resting on the belly drift with the idle: a standing pet's arm turns about its
      // shoulder ball, and any idle swing there pushes the shoulder forward out of the body.
      arm.rotation.set(
        model.waves ? 0 : Math.sin(t * 0.9 + i * 2) * 0.03,
        0,
        side * (flap * 0.7 + Math.abs(paddle) * 0.6) * (1 - Math.min(up, 1)),
      );
      const waveArm = waveArms[i];
      if (!waveArm) return;
      const liveArm = liveArms[i];
      if (liveArm) {
        const raised = Math.min(liveArm(up, wag, follow, fold, armTurn, foreTurn), 1);
        arm.quaternion.premultiply(armTurn);
        arm.scale.setScalar(1);
        arm.position.y += live!.lift * raised;
        pet.forearms[i]!.position.copy(elbowAt[i]!).multiplyScalar(1 + live!.reach * raised);
        pet.forearms[i]!.scale.setScalar(1);
        pet.forearms[i]!.quaternion.copy(foreTurn);
        return;
      }
      // The upper arm turns the shortest way to its raised pose and sways with the wag. The
      // forearm's hinge turns round the upper arm, half a turn by the time it is raised, so the
      // forearm swings round the elbow keeping its bend and ends bent the other way, its hoof
      // facing the viewer. Raised, the elbow has turned through twice its rest bend, which is why
      // the arms rest nearly straight (`restOver` in `pigShape.ts`). The spring's overshoot
      // carries only the shoulder on.
      arm.quaternion.premultiply(turn.identity().slerp(waveArm.raised, up));
      arm.quaternion.premultiply(
        turn.setFromAxisAngle(swayAxis.set(0, 0, side), wag * WAVE_POSE.sway),
      );
      if (model.straightWave) {
        // The whole arm rises as one, straightening as it goes, and the elbow stays straight. Its
        // upper arm stretches by the pose's `reach` on the way up, so a short arm's paw clears
        // the head instead of stopping beside the cheek.
        const { reach: stretch = 0, twist = 0 } = model.straightPose ?? {};
        const reach = 1 + stretch * Math.min(up, 1);
        pet.forearms[i]!.position.copy(elbowAt[i]!).multiplyScalar(reach);
        pet.forearms[i]!.quaternion.identity().slerp(waveArm.straighten, Math.min(up, 1));
        // The wrist turns about the forearm as it rises, so the palm faces the viewer.
        pet.forearms[i]!.quaternion.multiply(
          turn.setFromAxisAngle(waveArm.forearm, -side * twist * Math.min(up, 1)),
        );
        return;
      }
      hinge.copy(waveArm.hinge).applyAxisAngle(waveArm.upper, -side * Math.PI * Math.min(up, 1));
      pet.forearms[i]!.quaternion.setFromAxisAngle(
        hinge,
        waveArm.bend + wag * WAVE_POSE.wag,
      ).multiply(waveArm.unbent);
    });

    // The snout squishes on landing and twitches on its own every few seconds.
    if (t > twitchAt + 0.45) twitchAt = t + 2.5 + Math.random() * 4;
    const twitching = t > twitchAt ? Math.sin(((t - twitchAt) / 0.45) * Math.PI * 4) : 0;
    const squish = snoutSpring.step(-rise * 0.03, dt);
    pet.snout.scale.set(1 - squish * 0.5 + twitching * 0.04, 1 + squish - twitching * 0.05, 1);
    pet.snout.position.y = snoutY + twitching * 0.012;
    pet.snout.rotation.z = twitching * 0.05;

    // The mouth opens into a happy smile with the joy curve. A lively wave grins instead (see
    // `grinMesh`), its top edge taking over from the smile line.
    const openness = Math.max(joy, cheer * 0.8, 0);
    const grin = live ? openness : 0;
    const open = live ? 0 : openness;
    pet.open.scale.set(open, open, open || 0.001);
    pet.grin.visible = grin > 0.02;
    pet.grin.morphTargetInfluences![0] = 1 - grin;
    pet.smile.scale.setScalar(1 - Math.max(open, grin) * 0.9);

    // The shadow shrinks while the pet is up.
    const s = 1 - lift * 0.9;
    shadow.scale.set(s, s, s);
    shadow.material.opacity = 0.5 + 0.5 * s;

    // Eyes blink every few seconds, eased shut and open again, and never on a beat. Joy squints them
    // shut into happy arches; the highlight goes with the open eye.
    if (t > blinkAt + 0.16) blinkAt = t + 2.5 + Math.random() * 3.5;
    const blink = t > blinkAt ? Math.sin(Math.PI * Math.min((t - blinkAt) / 0.16, 1)) : 0;
    // A lively wave holds the happy squint while its arm is up (`hold`), easing open after.
    const squint = Math.max(joy, hold);
    const eyeOpen = Math.max(0.02, Math.min(1 - blink * 0.88, 1 - squint * 1.6));
    const arched = THREE.MathUtils.smoothstep(squint, 0.3, 0.6);
    for (const eye of pet.eyes) {
      eye.bead.scale.y = eye.size * eyeOpen;
      eye.spark.visible = eyeOpen > 0.45;
      eye.arch.visible = arched > 0;
      eye.arch.scale.y = eye.size * arched;
    }

    // The staff rides the paw but stays upright with the body, so a hop never tips it.
    if (outfit) {
      pet.root.updateMatrixWorld(true);
      pet.body.getWorldQuaternion(bodyTurn);
      pet.forearms[1]!.getWorldQuaternion(outfit.staff.quaternion);
      outfit.staff.quaternion.invert().multiply(bodyTurn);
    }
  }

  const dispose = () => {
    renderer.setAnimationLoop(null);
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
      mesh.geometry.dispose();
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose();
        material.dispose();
      }
    });
    scene.environment?.dispose();
    pmrem.dispose();
    renderer.dispose();
  };
  if (still) {
    pose(0);
    renderer.render(scene, camera);
    return { react: () => {}, dispose };
  }
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    pose(clock.getElapsedTime());
    scene.updateMatrixWorld();
    pet.armpits.update();
    renderer.render(scene, camera);
  });
  return {
    react(kind) {
      const now = clock.getElapsedTime();
      liftFrom = reaction ? lastLift : 0;
      reaction = { kind, start: now };
      if (!model.waves || (kind !== "happy" && kind !== "combo")) return;
      // A tap while the arms are up keeps them waving; one while they come down raises them again
      // from where they are, so neither snaps them back to rest.
      const waving = now - waveStart;
      if (waving < waveLength - 0.5) waveLength = waving + WAVE - 0.3;
      else {
        upFrom = waving < waveLength ? lastUp : 0;
        foldFrom = waving < waveLength ? lastFold : 0;
        waveStart = now;
        waveLength = WAVE;
      }
    },
    dispose,
  };
}
