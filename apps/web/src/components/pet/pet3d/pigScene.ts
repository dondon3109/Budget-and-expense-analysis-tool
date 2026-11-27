import { PET_REACTION_MOTION, type PetReaction } from "@zoption/shared";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { pigModel, type PigModel, type PigStage } from "./pigShape";

// PROTOTYPE: the Baby and Juvenile pig as a real 3D figure, modeled on a soft clay toy (the
// shapes are in pigShape.ts): one seamless, smoothly blended body in matte pastel peach with a soft
// velvet sheen, a deeper snout with deep nostrils, rose-brown split hooves, round soles or trotters,
// wide-set glossy brown eyes with one highlight, a thin smile, and soft blush, lit like a bright
// white studio product shot. The other species, stages, and health looks still draw the SVG figure (PetFigure.tsx)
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
 * Soft matte clay with a velvet sheen, like a flocked vinyl toy: light rolls off its edges in a
 * pale glow instead of a shine, and some of the surface color is added back everywhere, as light
 * scattering inside soft material would. The squared term adds back more of the color's own hue
 * than of its lightness, so the shadows stay a warm, saturated pink and never go grey.
 */
function softSkin(o: Palette, dual: DualSkin | null) {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0,
    sheen: 0.25,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(mix(o.body, "#FFF4EE", 0.6)),
  });
  material.onBeforeCompile = (shader) => {
    dual?.patch(shader);
    // The hoof caps and soles: the hoof color cut at the hoof field's 0.5 level, antialiased over
    // one pixel, so the edge is as crisp as the eyes' however coarse the mesh is there. Where an
    // arm or a leg meets the body, an ear meets the head, and the head sits on the body, round
    // each hoof cap and sole, and down the groove where the toes part, the fold shades the light
    // reaching it (see `CREASE`), so the parts read as separate pieces pressed together.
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
        "#include <common>\nuniform vec3 hoofColor;\nuniform vec3 creaseColor;\nvarying vec3 vHoof;\nvarying vec3 vCrease;",
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n\tfloat hoofEdge = fwidth( vHoof.x ) * 0.75;\n\tfloat onHoof = smoothstep( 0.5 - hoofEdge, 0.5 + hoofEdge, vHoof.x );\n\tfloat split = exp( -abs( vHoof.y ) / 0.01 ) * smoothstep( 0.1, 0.9, vHoof.z ) * onHoof;\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, hoofColor, onHoof );\n\tfloat rim = 1.0 - smoothstep( 0.0, hoofEdge * 4.0, abs( vHoof.x - 0.5 ) );\n\tfloat creaseReach = vCrease.x < 0.0 ? CREASE_UNDER : CREASE_OVER;\n\tfloat creaseDepth = vCrease.x < 0.0 ? CREASE_UNDER_DARK : CREASE_OVER_DARK;\n\tfloat creaseDark = CREASE_CORE_DARK * exp( -abs( vCrease.x ) / CREASE_CORE ) * vCrease.y + creaseDepth * exp( -abs( vCrease.x ) / creaseReach ) * vCrease.z + 0.3 * rim;\n\tvec3 creaseOcclusion = mix( vec3( 1.0 ), creaseColor, clamp( creaseDark, 0.0, 1.0 ) ) * ( 1.0 - 0.75 * split );",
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
      dual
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

/**
 * Dual quaternion skinning, for a pig whose arms wave. Linear skinning averages the bones'
 * matrices, which pinches a far bend thin: a waving arm's elbow knots and its armpit folds to a
 * point. This blends each bone's turn and move as a dual quaternion instead, so a bend keeps its
 * thickness and rounds like a soft toy's. Whatever else a bone does (the breath's stretch, the
 * snout's squish) still blends linearly, so a vertex on one bone moves exactly as before.
 */
const DUAL_SKIN = /* glsl */ `
uniform vec4 boneTurn[ DUAL_BONES ];
uniform vec4 boneMove[ DUAL_BONES ];
vec3 turnedBy( vec4 q, vec3 v ) { return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
vec3 movedBy( vec4 q, vec4 d ) { return 2.0 * ( q.w * d.xyz - d.w * q.xyz + cross( q.xyz, d.xyz ) ); }
// What to add to linear skinning's result for the dual quaternion one; point is 0 for a direction.
vec3 dualGap( vec3 v, float point ) {
	ivec4 bone = ivec4( skinIndex );
	vec4 turn = vec4( 0.0 );
	vec4 move = vec4( 0.0 );
	vec3 linear = vec3( 0.0 );
	for ( int i = 0; i < 4; i ++ ) {
		vec4 q = boneTurn[ bone[ i ] ];
		vec4 d = boneMove[ bone[ i ] ];
		linear += skinWeight[ i ] * ( turnedBy( q, v ) + point * movedBy( q, d ) );
		// q and -q are the same turn: blend each on the first bone's side.
		float w = dot( q, boneTurn[ bone.x ] ) < 0.0 ? - skinWeight[ i ] : skinWeight[ i ];
		turn += w * q;
		move += w * d;
	}
	move /= length( turn );
	turn /= length( turn );
	return turnedBy( turn, v ) + point * movedBy( turn, move ) - linear;
}
`;

type DualSkin = ReturnType<typeof dualSkin>;

/** The uniforms, shader patch, and per-frame update for `DUAL_SKIN` over `count` bones. */
function dualSkin(count: number) {
  const boneTurn = { value: Array.from({ length: count }, () => new THREE.Vector4(0, 0, 0, 1)) };
  const boneMove = { value: Array.from({ length: count }, () => new THREE.Vector4()) };
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const move = new THREE.Vector3();
  const stretch = new THREE.Vector3();
  return {
    patch(shader: THREE.WebGLProgramParametersWithUniforms) {
      Object.assign(shader.uniforms, { boneTurn, boneMove });
      shader.defines = { ...shader.defines, DUAL_BONES: count };
      shader.vertexShader = shader.vertexShader
        .replace("#include <skinning_pars_vertex>", `#include <skinning_pars_vertex>\n${DUAL_SKIN}`)
        .replace(
          "#include <skinnormal_vertex>",
          "vec3 unskinnedNormal = objectNormal;\n#include <skinnormal_vertex>\nobjectNormal += dualGap( unskinnedNormal, 0.0 );",
        )
        .replace(
          "#include <skinning_vertex>",
          "vec3 unskinned = transformed;\n#include <skinning_vertex>\ntransformed += dualGap( unskinned, 1.0 );",
        );
    },
    /** Reads each bone's turn and move since the bind, as a dual quaternion, into the uniforms. */
    update(skin: THREE.SkinnedMesh) {
      skin.updateMatrixWorld(true);
      const { bones, boneInverses } = skin.skeleton;
      bones.forEach((bone, i) => {
        matrix.multiplyMatrices(skin.bindMatrixInverse, bone.matrixWorld);
        matrix.multiply(boneInverses[i]!).multiply(skin.bindMatrix).decompose(move, turn, stretch);
        const { x, y, z, w } = turn.normalize();
        boneTurn.value[i]!.set(x, y, z, w);
        // Half the move times the turn.
        boneMove.value[i]!.set(
          0.5 * (w * move.x + move.y * z - move.z * y),
          0.5 * (w * move.y + move.z * x - move.x * z),
          0.5 * (w * move.z + move.x * y - move.y * x),
          -0.5 * (move.x * x + move.y * y + move.z * z),
        );
      });
    },
  };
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
 * normal, with one bright highlight to the upper right, sized with the head. Its group scales on y
 * to blink.
 */
function eye(side: number, model: PigModel, head: THREE.Object3D, headAt: THREE.Vector3) {
  const { face } = model;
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
  bead.scale.setScalar(face.scale);
  bead.add(iris, pupil, spark);
  group.add(bead);
  head.add(group);
  return group;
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
  throat.scale.set(0.09, 0.07, 0.04);
  const tongue = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 12),
    new THREE.MeshStandardMaterial({ color: "#f07c90", roughness: 0.6 }),
  );
  tongue.scale.set(0.06, 0.035, 0.03);
  tongue.position.set(0, -0.03, 0.02);
  const inside = new THREE.Group();
  inside.scale.setScalar(scale);
  inside.add(throat, tongue);
  open.add(inside);
  open.scale.setScalar(0.001);
  head.add(open);
  return { smile, open };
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
  const dual = model.waves ? dualSkin(bones.length) : null;
  const skin = new THREE.SkinnedMesh(geometry, softSkin(o, dual));
  // It casts the floor shadow but takes none itself: a shadow map speckles a curved surface, and
  // the crease shading (`CREASE`) already darkens the folds more softly.
  skin.castShadow = true;
  if (dual) {
    skin.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
    });
    skin.customDepthMaterial.onBeforeCompile = (shader) => dual.patch(shader);
  }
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
  const { smile, open } = mouth(model, head, headAt);

  return {
    root,
    body: bone("body"),
    head,
    ears: [bone("earL"), bone("earR")],
    snout: bone("snout"),
    arms: [bone("armL"), bone("armR")],
    forearms: [bone("foreL"), bone("foreR")],
    // The pieces of each arm between its elbow joints, from the shoulder out (waving stages only).
    bends: ["L", "R"].map((side) =>
      bones.filter((_, i) => model.bones[i]!.name.startsWith(`bend${side}`)),
    ),
    legs: [bone("legL"), bone("legR")],
    // Called once the bones are posed, before each frame is drawn.
    skinned: () => dual?.update(skin),
    eyes,
    smile,
    open,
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
 * The wave, a child's two-handed hello. Raised, each hoof faces the viewer beside the head, on a
 * forearm standing `tilt` (radians) out from upright, far enough that the hoof stays clear of the
 * cheek as it wags. The elbow wags it from side to side in the picture's plane by `wag` either way,
 * `rate` times a second, and the whole arm sways with it about the shoulder by `sway`. Each of the
 * elbow's joints turns about a point `inset` inside the bend. `bend` is how far the elbow swings
 * the forearm up from where the raised upper arm leaves it, which sets how high the upper arm
 * lifts. Halfway up, the upper arm has turned `lift` of the way and the forearm points up and
 * forward along `rising`, so the hands come up in front of the body rather than out to the sides.
 */
const WAVE_POSE = {
  tilt: 0.45,
  bend: 1.2,
  wag: 0.3,
  sway: 0.2,
  rate: 2.6,
  inset: 0.2,
  lift: 0.15,
  rising: [0, 1, 0.8],
} as const;

/**
 * A waving arm's poses, from where it hangs: how the upper arm turns, and which way the forearm
 * then points in the upper arm's own frame (`dir`). Raised, the upper arm turns so the hoof faces
 * the viewer and the forearm lies across the picture, and the elbow bends the forearm up about the
 * hinge that turn leaves pointing at the viewer (`hinge`), so the wag swings it in the picture's
 * plane, which is what makes it read from the front. That bends the elbow the other way from how
 * it rests, so the arm cannot get there by bending the resting elbow further; halfway, the forearm
 * already points up and forward.
 */
function waveArm(model: PigModel, i: number) {
  const side = i === 0 ? -1 : 1;
  const elbowName = i === 0 ? "foreL" : "foreR";
  const elbow = new THREE.Vector3(...model.bones.find((b) => b.name === elbowName)!.at);
  const { wrist, front } = model.hands[i]!;
  const forearm = new THREE.Vector3(...wrist).sub(elbow).normalize();
  const facing = new THREE.Vector3(...front).projectOnPlane(forearm).normalize();
  // A direction in the picture's plane, `angle` up from pointing straight out to this side.
  const across = (angle: number) => new THREE.Vector3(side * Math.cos(angle), Math.sin(angle), 0);
  const upright = across(Math.PI / 2 - WAVE_POSE.tilt);
  const laid = across(Math.PI / 2 - WAVE_POSE.tilt - WAVE_POSE.bend);
  const basis = (a: THREE.Vector3, b: THREE.Vector3) =>
    new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b));
  // The raised upper arm's turn alone leaves the forearm along `laid`, its hoof facing the viewer.
  const raised = new THREE.Quaternion().setFromRotationMatrix(
    basis(laid, new THREE.Vector3(0, 0, 1)).multiply(basis(forearm, facing).transpose()),
  );
  const halfway = new THREE.Quaternion().slerp(raised, WAVE_POSE.lift);
  const rising = new THREE.Vector3(...WAVE_POSE.rising)
    .normalize()
    .applyQuaternion(halfway.clone().invert());
  const toUpperArm = raised.clone().invert();
  return {
    forearm,
    hinge: laid.cross(upright).normalize().applyQuaternion(toUpperArm),
    poses: [
      { upper: new THREE.Quaternion(), dir: forearm },
      { upper: halfway, dir: rising },
      { upper: raised, dir: upright.clone().applyQuaternion(toUpperArm) },
    ],
  };
}

/**
 * How far a waving arm is lifted (0 at rest, about 1 up), `waving` seconds into the wave: it
 * springs up like a soft limb with some weight (a damped spring's response to a step, which starts
 * still, overshoots by under a tenth, and settles), and eases back down over the wave's last
 * `fall` seconds.
 */
function lifted(waving: number, fall: number) {
  const decay = 6.5;
  const ring = 9;
  const spring = Math.exp(-decay * waving);
  const rise = 1 - spring * (Math.cos(ring * waving) + (decay / ring) * Math.sin(ring * waving));
  return rise * (1 - THREE.MathUtils.smoothstep(waving, WAVE - fall, WAVE));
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
  const model = pigModel(stage);
  // Where the head and snout bones rest; the idle breath and twitch move them around these.
  const headY = model.bones[2]!.at[1];
  const snoutY = model.bones[5]!.at[1] - headY;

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
  const waveArms = model.waves ? [waveArm(model, 0), waveArm(model, 1)] : [];
  // Each waving arm's pieces past the shoulder, from its elbow joints out to the forearm, and the
  // point each turns about (where it sits at rest).
  const pieces = pet.bends.map((bends, i) => [...bends, pet.forearms[i]!]);
  const pivots = pieces.map((arm) => arm.map((piece) => piece.position.clone()));
  const step = new THREE.Quaternion();
  const rolled = new THREE.Quaternion();
  const shift = new THREE.Vector3();
  const moved = new THREE.Vector3();
  const pivot = new THREE.Vector3();
  const inside = new THREE.Vector3();
  const unturned = new THREE.Quaternion();
  const upperTurn = new THREE.Quaternion();
  const sweep = new THREE.Quaternion();
  const fullSweep = new THREE.Quaternion();
  const reach = new THREE.Vector3();
  const wagTurn = new THREE.Quaternion();
  const swayAxis = new THREE.Vector3();

  // Springs for the parts that follow the body. Ears are loose and wobbly, legs a little firmer.
  const earSprings = [new Spring(140, 6), new Spring(140, 6)];
  const legSpring = new Spring(160, 12);
  const armSpring = new Spring(160, 12);
  const snoutSpring = new Spring(260, 9);
  const nodSpring = new Spring(90, 9);

  const BREATH = 3.6;
  const BLINK = 3.4;
  let reaction: { kind: PetReaction; start: number } | null = null;
  let waveStart = -Infinity;
  let lastLift = 0;
  let lastTime = 0;
  // Idle moments, each scheduled a few seconds apart so the pet never loops like a machine.
  let twitchAt = 1.5;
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
        lift = -keyed(motion.at, motion.hop, p) * FIGURE_HEIGHT * model.view;
        tilt = (keyed(motion.at, motion.tilt, p) * Math.PI) / 180;
        squash = keyed(motion.at, motion.squash, p);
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
    pet.body.scale.set(1 + breath * 0.012, 1 + breath * 0.02, 1 + breath * 0.012);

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
    // after a happy tap instead: they spring up through the halfway pose (hands coming up in front
    // of the body) to the raised one, wag, and come back down the same way. All of it is 0 outside
    // a wave; the sine is never taken of an unbounded time, whose NaN would collapse every vertex
    // the arm bones touch, even at zero weight.
    const waving = t - waveStart;
    let up = 0;
    let wag = 0;
    if (waving < WAVE) {
      const { smoothstep } = THREE.MathUtils;
      up = lifted(waving, 0.5);
      const wagging =
        smoothstep(waving, 0.3, 0.55) * (1 - smoothstep(waving, WAVE - 0.6, WAVE - 0.35));
      wag = wagging * Math.sin((waving - 0.3) * Math.PI * 2 * WAVE_POSE.rate);
    }
    pet.arms.forEach((arm, i) => {
      const side = i === 0 ? -1 : 1;
      // Set whole: the wave's turn below leaves the arm turned about y, which must not carry over.
      arm.rotation.set(
        Math.sin(t * 0.9 + i * 2) * 0.03,
        0,
        side * (flap * 0.7 + Math.abs(paddle) * 0.6) * (1 - Math.min(up, 1)),
      );
      const waveArm = waveArms[i];
      if (!waveArm) return;
      // Between two poses the upper arm turns the shortest way, and the forearm sweeps the
      // shortest way, in the upper arm's frame, between where the two poses point it, so the
      // elbow only ever bends it, never twisting it. Only the forearm swings on past the raised
      // pose as the spring overshoots: the upper arm turning past would crumple the shoulder.
      const [from, to] = up < 0.5 ? waveArm.poses.slice(0, 2) : waveArm.poses.slice(1);
      const along = up < 0.5 ? up * 2 : up * 2 - 1;
      arm.quaternion.premultiply(
        upperTurn.slerpQuaternions(from!.upper, to!.upper, Math.min(along, 1)),
      );
      sweep.slerpQuaternions(unturned, fullSweep.setFromUnitVectors(from!.dir, to!.dir), along);
      reach.copy(from!.dir).applyQuaternion(sweep);
      // The wag swings the whole arm a little about the shoulder and the forearm further about
      // the elbow, both toward the viewer's axis, so the hand sways side to side in the picture.
      arm.quaternion.premultiply(
        wagTurn.setFromAxisAngle(swayAxis.set(0, 0, side), wag * WAVE_POSE.sway),
      );
      const forearm = pet.forearms[i]!;
      forearm.quaternion.setFromUnitVectors(waveArm.forearm, reach);
      forearm.quaternion.premultiply(wagTurn.setFromAxisAngle(waveArm.hinge, wag * WAVE_POSE.wag));
      // The elbow's turn is shared evenly among its joints, so the arm rolls into one round curve
      // instead of folding at a corner. Each joint turns about a point `inset` inside the bend, so
      // the inside of the curve keeps its length and the outside stretches, as a soft toy's arm
      // does: the inside does not crumple, and the hand keeps its reach.
      const { x, y, z, w } = forearm.quaternion;
      inside
        .set(x, y, z)
        .cross(waveArm.forearm)
        .setLength(w < 0.9999 ? WAVE_POSE.inset : 0);
      step.slerpQuaternions(unturned, forearm.quaternion, 1 / pieces[i]!.length);
      rolled.identity();
      shift.set(0, 0, 0);
      pieces[i]!.forEach((piece, k) => {
        pivot.copy(pivots[i]![k]!).add(inside);
        shift.add(moved.copy(pivot).applyQuaternion(rolled));
        rolled.multiply(step);
        shift.sub(moved.copy(pivot).applyQuaternion(rolled));
        piece.quaternion.copy(rolled);
        piece.position.copy(pivots[i]![k]!).applyQuaternion(rolled).add(shift);
      });
    });

    // The snout squishes on landing and twitches on its own every few seconds.
    if (t > twitchAt + 0.45) twitchAt = t + 2.5 + Math.random() * 4;
    const twitching = t > twitchAt ? Math.sin(((t - twitchAt) / 0.45) * Math.PI * 4) : 0;
    const squish = snoutSpring.step(-rise * 0.03, dt);
    pet.snout.scale.set(1 - squish * 0.5 + twitching * 0.04, 1 + squish - twitching * 0.05, 1);
    pet.snout.position.y = snoutY + twitching * 0.012;
    pet.snout.rotation.z = twitching * 0.05;

    // The mouth opens into a happy smile with the joy curve.
    const openness = Math.max(joy, 0);
    pet.open.scale.set(openness, openness, openness || 0.001);
    pet.smile.scale.setScalar(1 - openness * 0.9);

    // The shadow shrinks while the pet is up.
    const s = 1 - lift * 0.9;
    shadow.scale.set(s, s, s);
    shadow.material.opacity = 0.5 + 0.5 * s;

    // Eyes squint shut with joy; otherwise a quick blink every few seconds.
    const blinking = t % BLINK > BLINK - 0.14;
    const eyeOpen = blinking ? 0.12 : 1 - joy * 0.75;
    for (const eye of pet.eyes) eye.scale.y = eyeOpen;
    pet.skinned();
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
      reaction = { kind, start: clock.getElapsedTime() };
      if (model.waves && (kind === "happy" || kind === "combo")) waveStart = reaction.start;
    },
    dispose,
  };
}
