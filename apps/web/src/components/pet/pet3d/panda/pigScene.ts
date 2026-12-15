import { PET_REACTION_MOTION, type PetHatchedStage, type PetReaction } from "@zoption/shared";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { liveWave, waveFold } from "../liveWave";
import { grownPigModel, grownPigPalette, type GrownPigModel } from "../pigGrown";
import { dressPig } from "../pigOutfit";
import { foldNormals } from "./foldNormals";
import { dressDetails } from "./pandaDetails";
import { eye, mouth } from "./pandaFace";
import { grownEye, grownMouth } from "./pandaGrownFace";
import { dressPanda } from "./pandaOutfit";
import { pandaModel } from "./pandaShape";
import { smin } from "./sdfMesh";
import { shoulderMorph } from "./shoulderMorph";
import {
  PANDA_BODY,
  type Palette,
  PANDA_PATCH,
  pigPalette,
  pandaPalette,
  pigColors,
  softSkin,
} from "./pigMaterial";
import { pigModel, type PigModel, type PigStage } from "./pigShape";

// PROTOTYPE: the Baby and Juvenile pig as a real 3D figure, modeled on a soft clay toy (the
// shapes are in pigShape.ts): one seamless, smoothly blended body in matte pastel peach with a soft
// velvet sheen, a deeper snout with deep nostrils, rose-brown split hooves, round soles or trotters,
// wide-set glossy brown eyes with one highlight, a thin smile, and soft blush, lit like a bright
// white studio product shot. The other species, stages, and health looks still draw the SVG figure (PetFigure.tsx)
// until this is approved and rolled out.

// The figure mounts with these (PetFigure3D.tsx).
export { PANDA_BODY, PANDA_PATCH };

/** The 3D species. */
export type Species3D = "pig" | "panda";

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

function buildPig(model: PigModel, o: Palette, species: Species3D, pig: GrownPigModel | null) {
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
  // A young panda's armpits are relit as its arms turn; a grown one's raised shoulder has a shape
  // of its own instead (shoulderMorph.ts).
  const armpits = model.face.grown
    ? null
    : foldNormals(skin, [
        [boneAt("armL"), boneAt("foreL")],
        [boneAt("armR"), boneAt("foreR")],
      ]);

  const head = bone("head");
  const headAt = new THREE.Vector3(...model.bones[2]!.at);
  // The grown pig draws a face of its own (pigGrownFace.ts).
  const panda = species === "panda";
  const grown = model.face.grown === true;
  const makeEye = grown ? grownEye : eye;
  const { eyes, smile, open, grin } = pig
    ? pig.features(head, headAt)
    : {
        eyes: [makeEye(-1, model, head, headAt, o), makeEye(1, model, head, headAt, o)],
        ...(grown ? grownMouth : mouth)(model, head, headAt, o.mouthLine),
      };

  return {
    root,
    body: bone("body"),
    head,
    ears: [bone("earL"), bone("earR")],
    snout: bone("snout"),
    arms: [bone("armL"), bone("armR")],
    // Turned half as far as their arms (`halveShoulders`); only a grown panda has them.
    halves: grown && panda ? [bone("halfL"), bone("halfR")] : [],
    forearms: [bone("foreL"), bone("foreR")],
    legs: [bone("legL"), bone("legR")],
    bones,
    boneAt,
    skin,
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
/**
 * How far a grown panda's waving arm is up (0 to 1) `waving` seconds into a wave `length` seconds
 * long: it eases up over `RISE`, holds while it waves, and eases down over the last `FALL`, each on
 * a smootherstep, so its speed and acceleration both start and end at zero.
 */
const RISE = 0.7;
const FALL = 0.55;
function waveEase(waving: number, length: number) {
  const { smootherstep } = THREE.MathUtils;
  return Math.min(smootherstep(waving, 0, RISE), 1 - smootherstep(waving, length - FALL, length));
}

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
  // The panda draws at every stage, and the grown pig is built the same way (pigGrown.ts); the
  // young pig only at the stages `pigModel` has (PetModel.tsx).
  const panda = species === "panda" ? pandaModel(stage) : null;
  const pig = !panda && (stage === "adult" || stage === "legend") ? grownPigModel(stage) : null;
  const figure = panda ?? pig;
  const model = figure ?? pigModel(stage as PigStage);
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
  const frameUp = figure?.frameUp ?? 0;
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
    ? figure
      ? grownPigPalette(body)
      : pigPalette(body)
    : panda.grown
      ? {
          ...pandaPalette(body, patch),
          hoofSheen: 0.2,
          hoofMatte: 0.85,
          hoofGloss: 0.03,
          hoofRim: 1.5,
          hoofFuzz: 0.34,
          fur: 0.08,
        }
      : pandaPalette(body, patch);
  const pet = buildPig(model, palette, species, pig);
  scene.add(pet.root);
  // The grown pig's clothes and arms; its waving arm is redrawn as it moves (pigGrownArm.ts).
  const wave = pig?.wear(pet, pet.skin, palette);
  // A grown panda's claws, nose, and the line under it (pandaDetails.ts).
  if (figure) dressDetails(figure, pet.bones, palette.mouthLine);
  const outfit = panda?.outfit
    ? dressPanda(
        panda,
        { head: pet.head, body: pet.body, forearm: pet.forearms[1]! },
        scene.environment,
      )
    : null;
  if (pig?.outfit) dressPig(pig, { head: pet.head, body: pet.body }, scene.environment);
  // A grown panda waves only its left hand: two raised arms read as hands up, and the Legend's
  // other fist keeps its staff upright, which a raised, turned fist could not hold along its grip.
  const waveArms =
    model.waves && !pig ? [waveArm(model, 0), model.oneHand ? undefined : waveArm(model, 1)] : [];
  // Where each elbow rests along its upper arm; a straight wave reaches by sliding it out.
  const elbowAt = pet.forearms.map((forearm) => forearm.position.clone());
  // A lively wave's arms follow their own path (liveWave.ts) instead of blending a raised pose in.
  const live = model.straightPose?.live;
  const lively = Boolean(live || pig);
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
  /** Turns arm `i` to a lively wave's path (liveWave.ts) and returns how far it is raised. */
  const liftArm = (i: number, up: number, wag: number, follow: number, fold: number) => {
    const arm = pet.arms[i]!;
    const forearm = pet.forearms[i]!;
    const raised = Math.min(liveArms[i]!(up, wag, follow, fold, armTurn, foreTurn), 1);
    arm.quaternion.premultiply(armTurn);
    arm.scale.setScalar(1);
    arm.position.y += live!.lift * raised;
    forearm.position.copy(elbowAt[i]!).multiplyScalar(1 + live!.reach * raised);
    forearm.scale.setScalar(1);
    forearm.quaternion.copy(foreTurn);
    return raised;
  };
  // The half shoulders turn half as far as their arms.
  const turnHalves = () =>
    pet.halves.forEach((half, i) => {
      half.position.copy(pet.arms[i]!.position);
      half.quaternion.identity().slerp(pet.arms[i]!.quaternion, 0.5);
    });
  const foreTurn = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const hinge = new THREE.Vector3();
  const swayAxis = new THREE.Vector3();
  const bodyTurn = new THREE.Quaternion();

  // A grown panda's raised shoulder takes its own shape as the arm comes up (shoulderMorph.ts).
  const limb = figure?.limb;
  const reshape =
    limb && liveArms[0]
      ? shoulderMorph({
          skin: pet.skin,
          arm: pet.arms[0]!,
          forearm: pet.forearms[0]!,
          half: pet.halves[0]!,
          shoulder: model.bones[pet.boneAt("armL")]!.at,
          limb,
          body: (x, y, z) => smin(figure.torso(x, y, z), figure.skull(x, y, z), 0.22),
          pose(raise, swing) {
            pet.arms[0]!.quaternion.identity();
            pet.arms[0]!.position.copy(armAt[0]!);
            if (raise > 0) liftArm(0, raise, 0, swing, raise);
            else {
              pet.forearms[0]!.position.copy(elbowAt[0]!);
              pet.forearms[0]!.quaternion.identity();
            }
            turnHalves();
            pet.skin.updateMatrixWorld(true);
          },
        })
      : null;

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
  const grown = model.face.grown === true;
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
        const hops = !(lively && reaction.kind === "happy");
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
      if (live?.tucked) {
        // One eased lift drives the whole arm, so it starts and stops softly and never rings.
        const eased = waveEase(waving, waveLength);
        up = Math.max(eased, upFrom * (1 - smoothstep(waving, 0, 0.3)));
        fold = Math.max(eased, foldFrom * (1 - smoothstep(waving, 0, 0.3)));
      } else {
        up = Math.max(lifted(waving, 0.5, waveLength), upFrom * (1 - smoothstep(waving, 0, 0.3)));
        fold = waveFold(waving, waveLength, foldFrom);
      }
      // A tucked wave's swing builds as the arm settles up and fades as it starts down, so the
      // elbow's bend keeps growing with the lift instead of stalling when the swing begins.
      const swingIn = live?.tucked ? smoothstep(waving, 0.3, 0.85) : smoothstep(waving, 0.3, 0.55);
      const wagging = swingIn * (1 - smoothstep(waving, waveLength - 0.6, waveLength - 0.35));
      wag = wagging * Math.sin((waving - 0.3) * Math.PI * 2 * WAVE_POSE.rate);
      // A lively wave's forearm swings a beat behind its upper arm, so the hand trails each swing.
      follow = wagging * Math.sin((waving - 0.3 - WAVE_POSE.lag) * Math.PI * 2 * WAVE_POSE.rate);
      // Its eyes squint shut happily as the arm comes up and stay so until it starts down.
      // A grown panda stays happy to the wave's end.
      const done = grown ? waveLength - 0.2 : waveLength - 0.4;
      const gone = grown ? done + 0.15 : waveLength - 0.1;
      hold = lively ? smoothstep(waving, 0.05, 0.15) * (1 - smoothstep(waving, done, gone)) : 0;
      // The pet keeps smiling while it waves, not only for the hop.
      cheer =
        smoothstep(waving, 0, 0.12) *
        (1 -
          smoothstep(waving, waveLength - (grown ? 0.2 : 0.45), waveLength - (grown ? 0.05 : 0.1)));
    }
    lastUp = up;
    lastFold = fold;
    const { bodyLean = 0 } = model.straightPose ?? {};
    // A lively wave leans the body and tilts the head toward the waving arm as it rises, the head
    // a little further, and bobs the body down a touch on each swing; the turn is about the feet,
    // so they stay planted.
    if (bodyLean) {
      const toward = pig || waveArms[0] ? -1 : 1;
      const eased = THREE.MathUtils.smootherstep(Math.min(up, 1), 0, 1);
      pet.root.rotation.z += -toward * bodyLean * eased;
      pet.head.rotation.z += -toward * bodyLean * 1.4 * eased;
      if (grown) {
        // A grown panda bounces on each swing, its feet planted.
        pet.body.scale.y *= 1 + 0.02 * eased * Math.abs(wag);
        pet.head.position.y += 0.035 * eased * Math.abs(wag);
      } else pet.root.position.y -= bodyLean * 0.12 * eased * Math.abs(wag);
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
      if (liveArms[i]) {
        liftArm(i, up, wag, follow, fold);
        // The shoulder's shapes are modeled with the forearm folded as far as the arm is up, as
        // the wave does, so it is `up` they follow.
        if (i === 0) reshape?.(Math.min(up, 1), follow);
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

    turnHalves();
    wave?.(fold, wag, follow);

    // The snout squishes on landing and twitches on its own every few seconds.
    if (t > twitchAt + 0.45) twitchAt = t + 2.5 + Math.random() * 4;
    // A grown panda's muzzle holds still while it grins: the grin lies on the head, so a twitching
    // muzzle would push through it.
    const twitching =
      t > twitchAt && !(grown && cheer > 0) ? Math.sin(((t - twitchAt) / 0.45) * Math.PI * 4) : 0;
    const squish = snoutSpring.step(-rise * 0.03, dt);
    pet.snout.scale.set(1 - squish * 0.5 + twitching * 0.04, 1 + squish - twitching * 0.05, 1);
    pet.snout.position.y = snoutY + twitching * 0.012;
    pet.snout.rotation.z = twitching * 0.05;

    // The mouth opens into a happy smile with the joy curve. A lively wave grins instead (see
    // `grinMesh`), its top edge taking over from the smile line.
    const openness = Math.max(joy, cheer * 0.8, 0);
    const grin = lively ? openness : 0;
    const open = lively ? 0 : openness;
    pet.open.scale.set(open, open, open || 0.001);
    pet.grin.visible = grin > 0.02;
    pet.grin.morphTargetInfluences![0] = 1 - grin;
    // A grown panda's mouth swaps from its smile to its grin, never half of each.
    if (grown) {
      pet.smile.visible = grin <= 0.3;
      pet.grin.visible = grin > 0.3;
    } else pet.smile.scale.setScalar(1 - Math.max(open, grin) * 0.9);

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
    // A grown panda's eyes are open or happily shut, never a half shut slit.
    const shut = grown && squint > 0.35;
    const eyeOpen = grown
      ? shut
        ? 0.02
        : 1 - blink * 0.88
      : Math.max(0.02, Math.min(1 - blink * 0.88, 1 - squint * 1.6));
    const arched = grown ? Number(shut) : THREE.MathUtils.smoothstep(squint, 0.3, 0.6);
    for (const eye of pet.eyes) {
      eye.bead.scale.y = eye.size * eyeOpen;
      eye.bead.visible = !shut;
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
    pet.armpits?.update();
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
