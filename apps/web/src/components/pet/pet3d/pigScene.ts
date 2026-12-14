import { PET_REACTION_MOTION, type PetReaction } from "@zoption/shared";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { grinMesh, liveWave, waveFold } from "./liveWave";
import { mountPigScene as mountGrownScene } from "./panda/pigScene";
import { dressPig } from "./pigOutfit";
import { pigModel, type PigModel, type PigStage } from "./pigShape";

// PROTOTYPE: the pig at every stage as a real 3D figure, modeled on a soft clay toy (the
// shapes are in pigShape.ts): one seamless, smoothly blended body in matte pastel peach with a soft
// velvet sheen, a deeper snout with deep nostrils, rose-brown split hooves, round soles or trotters,
// wide-set glossy brown eyes with one highlight, a thin smile, and soft blush, lit like a bright
// white studio product shot. The other species and health looks still draw the SVG figure (PetFigure.tsx)
// until this is approved and rolled out.

interface Palette {
  body: string;
  snout: string;
  nostril: string;
  hoof: string;
  blush: string;
}

const mix = (a: string, b: string, t: number) =>
  `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

/** The pig's original pastel peach, before a pet color tints it. */
export const PIG_BODY = "#EEBDAE";

/**
 * The creases between the parts, shaded as light failing to reach into a fold rather than painted
 * on: they darken the light falling there (all the bounced and scattered light, `direct` of the
 * direct light) instead of the color, so a crease the key light shines into stays lighter than one
 * turned from it, as on the toy. Each fades out from the seam with no edge: a tight core
 * (`core` wide, `coreDark` deep) where the parts meet, and a soft shadow that reaches `under` into
 * the part pressed on (the body under an arm, the head under an ear) and only `over` up the part
 * pressing. `color` is a warm shadow, so a fold deepens the pink toward rose instead of grey.
 */
const CREASE = {
  core: 0.008,
  coreDark: 0.6,
  under: 0.05,
  underDark: 0.6,
  over: 0.02,
  overDark: 0.35,
  direct: 0.7,
  // A little of the fold's shade everywhere, the soft material's own depth. (It once came from a
  // hoof-edge term whose zero-width smoothstep is undefined off the hooves; where the hoof field
  // varied, just past each hoof cap, the shade dropped out and left a pale band.)
  base: 0.3,
  color: [0.6, 0.4, 0.38] as const,
};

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
 * A raised arm shades the skin just behind it, the head or the body it passes in front of, the
 * way it blocks the light around it there (each bone of the arm an occluding capsule), so from the
 * side it reads as a limb held off the head rather than pressed flat on it. The shade is a deeper
 * tone of the skin's own color, never grey, `strength` strong and darkening at most `cap` of the
 * brightness, and it fades in softly, so from the front it leaves no band beside the arm. The
 * arm's own surface faces away from its axis, so it never shades itself.
 */
const ARM_SHADE = { strength: 0.32, cap: 0.12, upperR: 0.4, foreR: 0.36 };
const ARM_SHADE_GLSL = `uniform vec3 armA;
uniform vec3 armB;
uniform vec3 armC;
uniform float armShade;
float armCapsule( vec3 p, vec3 n, vec3 a, vec3 b, float r ) {
	vec3 ab = b - a;
	vec3 v = a + ab * clamp( dot( p - a, ab ) / dot( ab, ab ), 0.0, 1.0 ) - p;
	float d = max( length( v ), r );
	return saturate( dot( n, v / d ) ) * r * r / ( d * d );
}
vec3 armShading( vec3 p, vec3 n, vec3 color ) {
	if ( armShade <= 0.0 ) return vec3( 1.0 );
	float o = armCapsule( p, n, armA, armB, ${ARM_SHADE.upperR.toFixed(3)} ) + armCapsule( p, n, armB, armC, ${ARM_SHADE.foreR.toFixed(3)} );
	float drop = min( armShade * smoothstep( 0.0, 1.0, saturate( o ) ), ${ARM_SHADE.cap.toFixed(3)} );
	// Deepen toward the skin's own hue, then scale so the brightness falls by exactly \`drop\`.
	const vec3 luma = vec3( 0.2126, 0.7152, 0.0722 );
	float lum = max( dot( color, luma ), 1e-4 );
	vec3 tint = mix( vec3( 1.0 ), color / lum, 0.35 * drop / ${ARM_SHADE.cap.toFixed(3)} );
	return tint * ( 1.0 - drop ) * lum / max( dot( color * tint, luma ), 1e-4 );
}`;
/** The uniforms that place a raised arm's shade: its shoulder, elbow, and wrist, and strength. */
const armShadeUniforms = () => ({
  armA: { value: new THREE.Vector3() },
  armB: { value: new THREE.Vector3() },
  armC: { value: new THREE.Vector3() },
  armShade: { value: 0 },
});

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
  // A raised arm's shade on what lies just behind it (see `ARM_SHADE`): its shoulder, elbow, and
  // wrist in view space, and how strongly it shades (0 while the arm rests).
  const armShade = armShadeUniforms();
  material.userData.armShade = armShade;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, armShade);
    // The hoof caps and soles: the hoof color cut at the hoof field's 0.5 level, antialiased over
    // one pixel, so the edge is as crisp as the eyes' however coarse the mesh is there. Where an
    // arm or a leg meets the body, an ear meets the head, and the head sits on the body, and down
    // the groove where the toes part, the fold shades the light reaching it (see `CREASE`), so the
    // parts read as separate pieces pressed together.
    shader.uniforms.hoofColor = { value: new THREE.Color(o.hoof) };
    shader.uniforms.creaseColor = { value: new THREE.Color(...CREASE.color) };
    shader.defines = {
      ...shader.defines,
      CREASE_CORE: CREASE.core.toFixed(4),
      CREASE_CORE_DARK: CREASE.coreDark.toFixed(3),
      CREASE_UNDER: CREASE.under.toFixed(4),
      CREASE_UNDER_DARK: CREASE.underDark.toFixed(3),
      CREASE_OVER: CREASE.over.toFixed(4),
      CREASE_OVER_DARK: CREASE.overDark.toFixed(3),
      CREASE_DIRECT: CREASE.direct.toFixed(3),
      CREASE_BASE: CREASE.base.toFixed(3),
    };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 hoof;\nattribute vec3 crease;\nvarying vec3 vHoof;\nvarying vec3 vCrease;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\n\tvHoof = hoof;\n\tvCrease = crease;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform vec3 hoofColor;\nuniform vec3 creaseColor;\nvarying vec3 vHoof;\nvarying vec3 vCrease;\n${ARM_SHADE_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n\tfloat hoofEdge = fwidth( vHoof.x ) * 0.75;\n\tfloat onHoof = smoothstep( 0.5 - hoofEdge, 0.5 + hoofEdge, vHoof.x );\n\tfloat split = exp( -abs( vHoof.y ) / 0.01 ) * smoothstep( 0.1, 0.9, vHoof.z ) * onHoof;\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, hoofColor, onHoof );\n\tfloat creaseReach = vCrease.x < 0.0 ? CREASE_UNDER : CREASE_OVER;\n\tfloat creaseDepth = vCrease.x < 0.0 ? CREASE_UNDER_DARK : CREASE_OVER_DARK;\n\tfloat creaseDark = CREASE_CORE_DARK * exp( -abs( vCrease.x ) / CREASE_CORE ) * vCrease.y + creaseDepth * exp( -abs( vCrease.x ) / creaseReach ) * vCrease.z + CREASE_BASE;\n\tvec3 creaseOcclusion = mix( vec3( 1.0 ), creaseColor, clamp( creaseDark, 0.0, 1.0 ) ) * ( 1.0 - 0.75 * split );",
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      "outgoingLight *= armShading( -vViewPosition, normal, diffuseColor.rgb );\n\t#include <opaque_fragment>",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.08 + diffuseColor.rgb * diffuseColor.rgb * 0.56;",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <aomap_fragment>",
      "#include <aomap_fragment>\n\treflectedLight.indirectDiffuse *= creaseOcclusion;\n\treflectedLight.indirectSpecular *= creaseOcclusion;\n\treflectedLight.directDiffuse *= mix( vec3( 1.0 ), creaseOcclusion, CREASE_DIRECT );\n\treflectedLight.directSpecular *= creaseOcclusion;\n\ttotalEmissiveRadiance *= creaseOcclusion;",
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

/** Orients `object` so its +z faces along `normal`. */
function facing(object: THREE.Object3D, normal: readonly [number, number, number]) {
  object.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(...normal).normalize(),
  );
}

/**
 * An eye: a glossy dark-brown bead with a lighter brown rim, set into the face along its surface
 * normal, with one bright highlight to the upper right, sized with the head. The bead scales on y to
 * blink. Shut tight with joy it gives way to an arch of the `lid` color, so a happy squint reads as
 * ^ ^ rather than as a sleepy, flattened bead.
 */
function eye(side: number, model: PigModel, head: THREE.Object3D, headAt: THREE.Vector3) {
  const { face } = model;
  const size = face.scale;
  const lid = "#3A1A14";
  const { point, normal } = model.onSurface(side * face.eye.x, face.eye.y);
  const group = new THREE.Group();
  group.position.set(point[0], point[1], point[2]).sub(headAt);
  group.position.addScaledVector(new THREE.Vector3(...normal), -0.03 * face.scale);
  facing(group, normal);
  const glossy = (color: string) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.25,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
  const iris = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), glossy("#4B2418"));
  iris.scale.set(0.2, 0.21, 0.075);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), glossy("#140907"));
  pupil.scale.set(0.176, 0.186, 0.073);
  pupil.position.z = 0.008;
  const spark = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 10),
    new THREE.MeshBasicMaterial({ color: "#ffffff" }),
  );
  spark.scale.set(0.05, 0.054, 0.02);
  spark.position.set(0.06, 0.068, 0.075);
  const bead = new THREE.Group();
  bead.scale.setScalar(size);
  bead.add(iris, pupil, spark);
  // The arch hugs the front of the bead, highest in the middle.
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i += 1) {
    const x = -0.19 + (0.38 * i) / 8;
    const u = x / 0.19;
    const z = 0.075 * Math.sqrt(Math.max(0, 1 - (x / 0.21) ** 2)) + 0.012;
    points.push(new THREE.Vector3(x, 0.06 * (1 - u * u) - 0.02, z));
  }
  const arch = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, 0.034, 8, false),
    new THREE.MeshStandardMaterial({ color: lid, roughness: 0.5 }),
  );
  arch.scale.setScalar(size);
  arch.visible = false;
  group.add(bead, arch);
  head.add(group);
  return { bead, spark, arch, size };
}

/** The mouth: a thin U smile that gives way to an open, happy mouth (with a tongue) on a tap. */
function mouth(model: PigModel, head: THREE.Object3D, headAt: THREE.Vector3) {
  const { scale } = model.face;
  const { y, halfWidth } = model.face.smile;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i += 1) {
    const x = -halfWidth + (2 * halfWidth * i) / 8;
    const u = x / halfWidth;
    const { point, normal } = model.onSurface(x, y - 0.034 * scale * (1 - u * u));
    points.push(
      new THREE.Vector3(...point).addScaledVector(new THREE.Vector3(...normal), 0.004).sub(headAt),
    );
  }
  const smile = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.012 * scale, 8, false),
    new THREE.MeshStandardMaterial({ color: "#6E3029", roughness: 0.7 }),
  );
  head.add(smile);

  const { point, normal } = model.onSurface(0, y - 0.03 * scale);
  const open = new THREE.Group();
  open.position.set(point[0], point[1], point[2]).sub(headAt);
  facing(open, normal);
  const throat = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.MeshStandardMaterial({ color: "#5a1f2b", roughness: 0.7 }),
  );
  throat.scale.set(0.15, 0.075, 0.04);
  const tongue = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 12),
    new THREE.MeshStandardMaterial({ color: "#f07c90", roughness: 0.6 }),
  );
  tongue.scale.set(0.1, 0.035, 0.03);
  tongue.position.set(0, -0.03, 0.02);
  const inside = new THREE.Group();
  inside.scale.setScalar(scale);
  inside.add(throat, tongue);
  open.add(inside);
  open.scale.setScalar(0.001);
  head.add(open);
  const grin = grinMesh(
    (x, y) => model.onSurface(x, y),
    model.face.smile,
    scale,
    headAt,
    "#5a1f2b",
  );
  head.add(grin);
  return { smile, open, grin };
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
  const material = softSkin(o, model.waves);
  const skin = new THREE.SkinnedMesh(geometry, material);
  // It casts the floor shadow but takes none itself: a shadow map speckles a curved surface, and
  // the crease shading (`CREASE`) already darkens the folds more softly.
  skin.castShadow = true;
  // The hop and the dance carry the pig past its rest bounds; never cull it.
  skin.frustumCulled = false;
  skin.add(bones[0]!);
  skin.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton(bones));
  root.add(skin);
  const bone = (name: string) => bones[model.bones.findIndex((b) => b.name === name)]!;

  const head = bone("head");
  const headAt = new THREE.Vector3(...model.bones[2]!.at);
  const eyes = [eye(-1, model, head, headAt), eye(1, model, head, headAt)];
  const { smile, open, grin } = mouth(model, head, headAt);

  return {
    root,
    body: bone("body"),
    head,
    ears: [bone("earL"), bone("earR")],
    snout: bone("snout"),
    arms: [bone("armL"), bone("armR")],
    forearms: [bone("foreL"), bone("foreR")],
    legs: [bone("legL"), bone("legR")],
    eyes,
    smile,
    open,
    grin,
    armShade: material.userData.armShade as ReturnType<typeof armShadeUniforms>,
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
 * The wave, a child's two-handed hello. Each arm turns about the ball at its root (see `waves` in
 * pigShape.ts) the shortest way from hanging to raised, so it sweeps out and up beside the body:
 * raised, it leans out from upright by its stage's `wavePose` and tips `ahead` forward, so the paws
 * come up wide of the face, its forearm curling back in by the pose's curl. Raised, the whole arm
 * sways out and in by `sway`, `rate` times a second, the elbow held.
 */
export const WAVE_POSE = {
  ahead: 0.05,
  sway: 0.2,
  rate: 2.6,
  // How far (seconds) a lively wave's forearm trails its shoulder's sway.
  lag: 0.045,
} as const;

/**
 * A waving arm's raised turn, and the turn that sets its forearm on the upper arm's line curled by
 * the pose's curl, both in the arm's own frame: its rest bend is taken out as it lifts, the curl
 * put in, and the elbow holds through the wag.
 */
function waveArm(model: PigModel, i: number) {
  const side = i === 0 ? -1 : 1;
  const shoulder = new THREE.Vector3(...model.bones[6 + i]!.at);
  const elbow = new THREE.Vector3(
    ...model.bones.find((b) => b.name === (i === 0 ? "foreL" : "foreR"))!.at,
  );
  const upper = elbow.clone().sub(shoulder).normalize();
  const forearm = new THREE.Vector3(...model.hands[i]!.wrist).sub(elbow).normalize();
  const { lean, curl, ahead, flex } = model.wavePose ?? {
    lean: 1.1,
    curl: 0,
    ahead: WAVE_POSE.ahead,
    reach: 0,
    twist: 0,
    flex: 0,
    grow: 0,
    slim: 0,
  };
  const up = new THREE.Vector3(side * Math.sin(lean), Math.cos(lean), ahead).normalize();
  const raised = new THREE.Quaternion().setFromUnitVectors(upper, up);
  // The curl turns the raised arm's line on toward upright, about an axis taken back into the
  // arm's rest frame.
  const axis = up
    .clone()
    .cross(new THREE.Vector3(0, 1, 0))
    .normalize();
  const back = raised.clone().invert();
  const curled = upper.clone().applyAxisAngle(axis.applyQuaternion(back), curl);
  // The forearm then tips toward the viewer by `flex`, so the hoof's sole faces the camera.
  const flexed = curled
    .clone()
    .applyQuaternion(raised)
    .add(new THREE.Vector3(0, 0, flex))
    .normalize()
    .applyQuaternion(back);
  return {
    raised,
    forearm,
    straight: new THREE.Quaternion().setFromUnitVectors(forearm, flexed),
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
  { body, still, stage }: { body: string; still: boolean; stage: PigStage },
): PigScene {
  // The Adult is modeled and rigged like the grown panda (pigGrown.ts), so it runs in the panda's
  // scene. The Legend still draws here.
  if (stage === "adult") return mountGrownScene(canvas, { body, still, stage });
  const model = pigModel(stage);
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
  // back and up in proportion, so it fills the canvas the same way.
  const camera = new THREE.PerspectiveCamera(25, canvas.clientWidth / canvas.clientHeight, 0.1, 50);
  camera.position.set(0, 2.0 * model.view, 9.4 * model.view);
  camera.lookAt(0, 1.66 * model.view, 0.2);
  camera.updateMatrixWorld();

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

  const pet = buildPig(model, pigPalette(body));
  scene.add(pet.root);
  if (model.outfit) dressPig(model, { head: pet.head, body: pet.body }, scene.environment);
  const waveArms = model.waves
    ? [waveArm(model, 0), model.oneHand ? undefined : waveArm(model, 1)]
    : [];
  // Where each elbow rests along its upper arm; a raised arm reaches by sliding it out.
  const elbowAt = pet.forearms.map((forearm) => forearm.position.clone());
  // Each wrist in its forearm's frame, for the raised arm's shade.
  const wristFromElbow = model.hands.map(({ wrist }, i) =>
    new THREE.Vector3(...wrist).sub(new THREE.Vector3(...model.bones[10 + i]!.at)),
  );
  // A lively wave's arms follow their own path (liveWave.ts) instead of blending a raised pose in.
  const live = model.wavePose?.live;
  const liveArms = waveArms.map((waving, i) => {
    if (!waving || !live) return undefined;
    return liveWave(
      i === 0 ? -1 : 1,
      new THREE.Vector3(...model.bones[6 + i]!.at),
      new THREE.Vector3(...model.bones[10 + i]!.at),
      new THREE.Vector3(...model.hands[i]!.wrist),
      new THREE.Vector3(...model.hands[i]!.front),
      live,
    );
  });
  const armTurn = new THREE.Quaternion();
  const foreTurn = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const swayAxis = new THREE.Vector3();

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
    const [bx, by, bz] = model.breath;
    pet.body.scale.set(1 + breath * bx, 1 + breath * by, 1 + breath * bz);
    // The shoulders ride the breath with the body: held still while it swells, they would sink
    // into it and pop back out with every breath.
    pet.arms.forEach((arm, i) => arm.position.copy(armAt[i]!).multiply(pet.body.scale));

    // The head rides a touch behind the breath, wanders slowly, and nods as the body moves.
    const nod = nodSpring.step(-rise * 0.05, dt);
    pet.head.position.y = headY + Math.sin((t / BREATH) * Math.PI * 2 - 0.5) * 0.012;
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
    // after a happy tap instead: they spring up to the raised pose, wag, and come back down. All of it is 0 outside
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
    const { bodyLean = 0 } = model.wavePose ?? {};
    // A lively wave leans the body and tilts the head toward the waving arm as it rises, the head
    // a little further and a moment later, and bobs the body down a touch on each swing; the
    // turn is about the feet, so they stay planted.
    if (bodyLean) {
      const toward = waveArms[0] ? -1 : 1;
      const eased = THREE.MathUtils.smootherstep(Math.min(up, 1), 0, 1);
      pet.root.rotation.z += -toward * bodyLean * eased;
      pet.head.rotation.z += -toward * bodyLean * 1.4 * eased;
      pet.root.position.y -= bodyLean * 0.12 * eased * Math.abs(wag);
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
      // The arm turns to its raised pose, straightening as it goes, and sways with the wag.
      arm.quaternion.premultiply(turn.identity().slerp(waveArm.raised, up));
      arm.quaternion.premultiply(
        turn.setFromAxisAngle(swayAxis.set(0, 0, side), wag * WAVE_POSE.sway),
      );
      // Raised, the upper arm stretches by the pose's `reach`, so a short arm's hoof clears the
      // head, and the wrist turns about the forearm by its `twist`, so the hoof faces the viewer.
      const { reach = 0, twist = 0, grow = 0, slim = 0 } = model.wavePose ?? {};
      const raised = Math.min(up, 1);
      // A raised arm slims by `slim`, so the thick root it swings out of the body shows no ball,
      // and its forearm swells by `grow` past that, so the two read as one even limb and the hoof
      // reads. The elbow is set back out by the slimming, so the arm keeps its length.
      const thin = 1 - slim * raised;
      arm.scale.setScalar(thin);
      pet.forearms[i]!.position.copy(elbowAt[i]!).multiplyScalar((1 + reach * raised) / thin);
      pet.forearms[i]!.scale.setScalar((1 + grow * raised) / thin);
      pet.forearms[i]!.quaternion.identity().slerp(waveArm.straight, raised);
      pet.forearms[i]!.quaternion.multiply(
        turn.setFromAxisAngle(waveArm.forearm, -side * twist * raised),
      );
    });

    // A raised arm shades what lies just behind it, in view space, fading in as it rises.
    const shading = waveArms.findIndex((waving) => waving);
    const raisedBy = shading >= 0 && live ? Math.min(lastUp, 1) : 0;
    pet.armShade.armShade.value = ARM_SHADE.strength * raisedBy;
    if (raisedBy > 0) {
      pet.root.updateMatrixWorld(true);
      const view = camera.matrixWorldInverse;
      const fore = pet.forearms[shading]!;
      pet.arms[shading]!.getWorldPosition(pet.armShade.armA.value).applyMatrix4(view);
      fore.getWorldPosition(pet.armShade.armB.value).applyMatrix4(view);
      fore.localToWorld(pet.armShade.armC.value.copy(wristFromElbow[shading]!)).applyMatrix4(view);
    }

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
