import * as T from "three";

// Only upward-facing planks in the two deck layers carry a groove. Interpolate
// the continuous row coordinate so fwidth remains valid across a board boundary.
export const deckVertex = `
    deck=vec2(0.);
    #ifndef USE_INSTANCING
      if(normal.y>.99){
        if(position.y==5.)deck=vec2(position.z*5.,1.);
        else if(position.y==0.)deck=vec2((position.z+5.)*5.1,1.);
      }
    #endif`;
function deckFragment(names: string[]) {
  const walnut = names.indexOf("planks_big_oak");
  const oak = names.indexOf("planks_spruce");
  return `
  varying vec2 deck;
  float plankLight(vec2 tex){
    float pixel=max(.0001,fwidth(deck.x));
    float slot=floor(tex.x*8.)+8.*floor((1.-tex.y)*8.);
    if(slot!=${walnut}. && slot!=${oak}.)return 1.;
    float dist=abs(fract(deck.x+.5)-.5);
    float coverage=clamp((pixel*.5+.041-dist)/pixel,0.,min(1.,.082/pixel));
    return 1.-deck.y*.63*mix(coverage,.082,smoothstep(.35,.9,pixel));
  }`;
}

// One texel per vanilla tile, with the same bottom-left UV origin as the atlas.
function properties(name: string) {
  if (/^(glowstone|sea_lantern|shroomlight)$/.test(name)) return [1, 0.44, 0];
  if (name === "gold_block") return [0, 0.24, 0.82];
  if (name === "iron_block") return [0, 0.32, 0.74];
  if (name === "water_still") return [0, 0.1, 0];
  if (/quartz|diamond|concrete_light_blue/.test(name)) return [0, 0.23, 0.04];
  if (/planks/.test(name)) return [0, 0.43, 0];
  if (/smooth|hardened_clay/.test(name)) return [0, 0.55, 0];
  if (/concrete/.test(name)) return [0, 0.76, 0];
  return [0, 0.91, 0];
}

export function atlasMaterial(texture: T.Texture, names: string[]) {
  const packed = new Uint8Array(64 * 4),
    emission = new Uint8Array(64 * 4);
  names.forEach((name, i) => {
    const [glow, roughness, metal] = properties(name);
    const offset = ((7 - (i >> 3)) * 8 + (i % 8)) * 4;
    packed.set([glow * 255, roughness * 255, metal * 255, name.includes("leaves") ? 255 : 0], offset);
    emission.set([255 * glow, 136 * glow, 42 * glow, 255], offset);
  });
  const channels = new T.DataTexture(packed, 8, 8);
  const emissiveMap = new T.DataTexture(emission, 8, 8);
  channels.needsUpdate = emissiveMap.needsUpdate = true;
  const surface = new T.MeshStandardMaterial({
    map: texture,
    roughnessMap: channels,
    metalnessMap: channels,
    metalness: 1,
    emissive: 0xffffff,
    emissiveMap,
    emissiveIntensity: 1.15,
  });
  const deck = deckFragment(names);
  surface.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec2 deck;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        deckVertex + "\n#include <project_vertex>",
      );
    shader.fragmentShader =
      deck +
      "\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        "#include <map_fragment>\ndiffuseColor.rgb*=plankLight(vMapUv);",
      );
  };
  return { surface, channels, deck };
}

// Centers of the pendant groups, counter, upstairs lanterns and porch.
export const fixtures = [
  [1.65, 2.48, -1.65],
  [3.62, 1.68, -0.48],
  [-3.4, 2.72, 0.25],
  [0.72, 2.32, 3.34],
  [5.08, 2.48, 3.25],
  [-4.9, 7.06, 3.1],
  [5, 7.22, -2.48],
  [0.1, 7.02, 0.9],
  [9.34, 1.86, -1.05],
  [13.5, 0.82, -1.5],
  [13.5, 0.82, 2.5],
  [18.5, 0.82, -1.5],
  [18.5, 0.82, 2.5],
].map((p) => new T.Vector3().fromArray(p));
