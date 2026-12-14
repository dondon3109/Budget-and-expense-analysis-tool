import * as THREE from "three";

// The clay figures' one material and its colors: the palettes, the creases, the fur's ruffle and
// fuzz, and the hoof color's cut. The scene (pigScene.ts) builds the meshes that wear it.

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
  /**
   * How far the edge of the hoof color breaks into fur, in the color field's own units (0 a clean
   * edge). Above 0 the figure also wears a fringe of fur round its outline (`FRINGE`).
   */
  hoofFuzz: number;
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
    hoofFuzz: 0,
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
    hoofFuzz: 0,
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
export function pigColors(regions: Float32Array, o: Palette) {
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
 * The fringe of a fuzzy figure: a second skin `lift` out from the first, of which only the far
 * side is drawn, so it shows just past the outline, thinning out in grains about `grain` across:
 * the outline breaks into short fur. It costs one more draw of the same mesh.
 */
const FRINGE = { lift: 0.018, grain: 0.022 };
/** How far apart the fur's strands are along a fuzzy color edge. */
const EDGE_GRAIN = 0.02;

/**
 * Soft matte clay with a velvet sheen, like a flocked vinyl toy: light rolls off its edges in a
 * pale glow instead of a shine, and some of the surface color is added back everywhere, as light
 * scattering inside soft material would. The squared term adds back more of the color's own hue
 * than of its lightness, so the shadows stay a warm, saturated pink and never go grey.
 */
export function softSkin(o: Palette, waves: boolean, fringe = false) {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0,
    sheen: 0.25,
    // The fringe takes no shine or sheen (below), which at its grazing angle would ring the black
    // fur with a pale halo.
    specularIntensity: fringe ? 0 : 1,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(fringe ? "#000000" : mix(o.body, "#FFF4EE", 0.6)),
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
      HOOF_RIM: (fringe ? o.hoofRim * 0.4 : o.hoofRim).toFixed(3),
      HOOF_SOFT: o.hoofSoft.toFixed(3),
      FUR: o.fur.toFixed(3),
      FUR_GRAIN_AMOUNT: FUR_GRAIN_AMOUNT.toFixed(3),
      SCATTER: o.scatter[0].toFixed(3),
      SCATTER_SQUARED: o.scatter[1].toFixed(3),
      ...(o.hoofFuzz > 0 ? { HOOF_FUZZ: o.hoofFuzz.toFixed(3) } : {}),
      ...(fringe ? { FRINGE_LIFT: FRINGE.lift.toFixed(4) } : {}),
    };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 hoof;\nattribute vec3 crease;\nvarying vec3 vHoof;\nvarying vec3 vCrease;\nvarying vec3 vRest;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\n\tvHoof = hoof;\n\tvCrease = crease;\n\tvRest = position;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n#ifdef FRINGE_LIFT\n\ttransformed += normal * FRINGE_LIFT;\n#endif",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform vec3 hoofColor;\nuniform vec3 creaseColor;\nvarying vec3 vHoof;\nvarying vec3 vCrease;\nvarying vec3 vRest;\n${FUR_GLSL}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\n\tnormal = furNormal( normal, vRest, onHoof );\n#ifdef FRINGE_LIFT\n\t// Its far side is drawn, but lit as the fur it grows from, by the outward normal.\n\tnormal = -normal;\n#endif",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\n\tfloat hoofEdge = max( fwidth( vHoof.x ) * 0.75, HOOF_SOFT );\n\tfloat hoofAt = vHoof.x;\n#ifdef HOOF_FUZZ\n\tvec3 strand = vRest / ${EDGE_GRAIN.toFixed(3)};\n\thoofAt += ( furNoise( strand ) - 0.5 ) * HOOF_FUZZ * ( 1.0 - smoothstep( 0.8, 1.6, length( fwidth( strand ) ) ) );\n#endif\n\tfloat onHoof = smoothstep( 0.5 - hoofEdge, 0.5 + hoofEdge, hoofAt );\n\tfloat split = exp( -abs( vHoof.y ) / 0.01 ) * smoothstep( 0.1, 0.9, vHoof.z ) * onHoof;\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, hoofColor, onHoof );\n\tfloat rim = 1.0 - smoothstep( 0.0, hoofEdge * 4.0, abs( vHoof.x - 0.5 ) );\n\tfloat creaseReach = vCrease.x < 0.0 ? CREASE_UNDER : CREASE_OVER;\n\tfloat creaseDepth = vCrease.x < 0.0 ? CREASE_UNDER_DARK : CREASE_OVER_DARK;\n\tfloat creaseDark = CREASE_CORE_DARK * exp( -abs( vCrease.x ) / CREASE_CORE ) * vCrease.y + creaseDepth * exp( -abs( vCrease.x ) / creaseReach ) * vCrease.z + HOOF_GROOVE * rim;\n\tvec3 creaseOcclusion = mix( vec3( 1.0 ), creaseColor, clamp( creaseDark, 0.0, 1.0 ) ) * ( 1.0 - 0.75 * split );\n#ifdef FRINGE_LIFT\n\tfloat depth = abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) );\n\tdiffuseColor.a = clamp( depth * 3.2 + ( furNoise( vRest / ${FRINGE.grain.toFixed(3)} ) - 0.5 ) * 1.6, 0.0, 1.0 );\n\tif ( diffuseColor.a < 0.05 ) discard;\n#endif`,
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
  if (fringe) {
    // Blended over the opaque figure, so the fur's ends stay soft. It writes no depth: its strands
    // are all one color where they overlap, so their order does not show.
    material.transparent = true;
    material.depthWrite = false;
    material.side = THREE.BackSide;
    material.customProgramCacheKey = () => "fringe";
  }
  return material;
}
