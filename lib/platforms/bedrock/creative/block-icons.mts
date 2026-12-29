import { PNG } from "pngjs";
import { Euler, Matrix4, Vector3 } from "three";
import type { Files } from "../../../build/artifacts.mts";
import { modelGeometries } from "../../../compiler/models/geometry-format.mts";
import type { loadItemGeometry } from "../../../compiler/models/item-geometry.mts";
import { rgbaPng } from "../../../compiler/ui/png.mts";
import { bedrockResource } from "../content/model-resources.mts";

type Geometry = ReturnType<typeof loadItemGeometry>;
type Bone = Geometry["bones"][number];
type Cube = NonNullable<Bone["cubes"]>[number];
type Vec = [number, number, number];
type UV = { uv: number[]; uv_size?: number[]; material_instance?: string };
type Face = { corners: Vector3[]; sprite: PNG; uv: number[]; span: number[]; light: number };
type Materials = Record<string, string | { texture?: string }>;
const tile = 64;

// Each triple is the top left, top right and bottom left corner of a face.
// Corner bits select the high X, Y and Z coordinate respectively.
const planes = {
  north: [2, 3, 0], south: [7, 6, 5], east: [3, 7, 1],
  west: [6, 2, 4], up: [6, 7, 2], down: [0, 1, 4],
};
type Side = keyof typeof planes;

function transform({ rotation, pivot = [0, 0, 0] }: { rotation?: Vec; pivot?: Vec }) {
  const m = new Matrix4();
  if (!rotation) return m;
  const [x, y, z] = rotation.map(n => n * Math.PI / 180);
  return m.makeTranslation(...pivot)
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(x, y, z, "ZYX")))
    .multiply(new Matrix4().makeTranslation(-pivot[0], -pivot[1], -pivot[2]));
}

function faceUV(cube: Cube, side: Side): UV | undefined {
  if (!Array.isArray(cube.uv)) return cube.uv?.[side];
  const [u, v] = cube.uv, [x, y, z] = cube.size;
  const rect = {
    north: [u + z, v + z, x, y], east: [u, v + z, z, y],
    south: [u + 2 * z + x, v + z, x, y], west: [u + z + x, v + z, z, y],
    up: [u + z, v, x, z], down: [u + z + x, v + z, x, -z],
  }[side];
  return { uv: rect.slice(0, 2), uv_size: rect.slice(2) };
}

const fullBlock: Geometry = {
  description: { identifier: "minecraft:geometry.full_block", texture_width: 16, texture_height: 16 },
  bones: [{ name: "block", cubes: [{
    origin: [-8, 0, -8], size: [16, 16, 16],
    uv: Object.fromEntries(Object.keys(planes).map(side => [side, { uv: [0, 0], uv_size: [16, 16] }])),
  }] }],
};

function project(model: Geometry, materials: Materials, read: (key: string) => PNG | undefined,
  rotation?: Vec) {
  const faces: Face[] = [];
  const root = transform({ rotation, pivot: [0, 8, 0] });
  const bones = new Map(model.bones.map(b => [b.name, b]));
  const { texture_width: w, texture_height: h } = model.description;
  for (const bone of model.bones) {
    let matrix = new Matrix4();
    const seen = new Set<Bone>();
    for (let part: Bone | undefined = bone; part && !seen.has(part); part = bones.get(part.parent ?? "")) {
      seen.add(part);
      matrix.premultiply(transform(part));
    }
    matrix.premultiply(root);
    for (const cube of bone.cubes ?? []) {
      const world = matrix.clone().multiply(transform(cube));
      const corners = Array.from({ length: 8 }, (_, i) => {
        const p = cube.origin.map((n, a) => n + (i & (1 << a) ? cube.size[a] + (cube.inflate ?? 0) : -(cube.inflate ?? 0)));
        const { x, y, z } = new Vector3(...p).applyMatrix4(world);
        const depth = (x - z) * Math.SQRT1_2;
        return new Vector3((x + z) * Math.SQRT1_2, depth / 2 - y * Math.sqrt(0.75), depth * Math.sqrt(0.75) + y / 2);
      });
      for (const side of Object.keys(planes) as Side[]) {
        const rect = faceUV(cube, side);
        if (!rect?.uv) continue;
        let material = materials[rect.material_instance ?? side] ?? materials["*"];
        if (typeof material === "string") material = materials[material];
        if (!material || typeof material === "string" || !material.texture) continue;
        const sprite = read(material.texture);
        if (!sprite) continue;
        const points = planes[side].map(i => corners[i]);
        const [p, q, r] = points;
        const [du, dv] = rect.uv_size ?? [p.distanceTo(q), p.distanceTo(r)];
        if (!du || !dv) continue;
        const sw = sprite.width / w, sh = (model === fullBlock ? sprite.width : sprite.height) / h;
        const light = side === "up" ? 1 : side === "north" || side === "south" ? 0.84 : 0.66;
        const flip = cube.mirror ?? bone.mirror;
        faces.push({ corners: points, sprite, light,
          uv: [(rect.uv[0] + (flip ? du : 0)) * sw, rect.uv[1] * sh],
          span: [(flip ? -du : du) * sw, dv * sh] });
      }
    }
  }
  return faces;
}

// Orthographic projection makes every face an affine parallelogram. Test
// depth per texel so that gaps in models (e.g. trellises) stay transparent.
function draw(faces: Face[], pixels: Uint8Array, width: number, left: number, top: number) {
  if (!faces.length) return false;
  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const { corners: [p, q, r] } of faces) {
    for (const v of [p, q, r, q.clone().add(r).sub(p)]) {
      low.min(v);
      high.max(v);
    }
  }
  const scale = (tile - 3) / Math.max(high.x - low.x, high.y - low.y, 1);
  const cx = (low.x + high.x) / 2, cy = (low.y + high.y) / 2;
  const depth = new Float32Array(tile * tile).fill(-Infinity);
  let painted = false;
  for (const { corners: [p, q, r], sprite, uv, span, light } of faces) {
    const u = q.clone().sub(p), v = r.clone().sub(p);
    const det = u.x * v.y - u.y * v.x;
    if (Math.abs(det) < 1e-7) continue;
    for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) {
      const dx = (x + 0.5 - tile / 2) / scale + cx - p.x;
      const dy = (y + 0.5 - tile / 2) / scale + cy - p.y;
      const a = (dx * v.y - dy * v.x) / det, b = (dy * u.x - dx * u.y) / det;
      if (a < 0 || a > 1 || b < 0 || b > 1) continue;
      const z = p.z + u.z * a + v.z * b, at = y * tile + x;
      if (z < depth[at]) continue;
      const tx = Math.floor(uv[0] + a * span[0]), ty = Math.floor(uv[1] + b * span[1]);
      if (tx < 0 || ty < 0 || tx >= sprite.width || ty >= sprite.height) continue;
      const src = (ty * sprite.width + tx) * 4;
      if (!sprite.data[src + 3]) continue;
      const dest = ((top + y) * width + left + x) * 4;
      for (let c = 0; c < 3; c++) pixels[dest + c] = Math.round(sprite.data[src + c] * light);
      pixels[dest + 3] = sprite.data[src + 3];
      depth[at] = z;
      painted = true;
    }
  }
  return painted;
}

// Apply only equality tests emitted by the block compiler. No Molang from
// authored files is executed during a build.
function initialBlock(block: any) {
  const components = { ...block.components };
  for (const { condition, components: override } of block.permutations ?? []) {
    const active = typeof condition === "string" && condition.split(" && ").every(term => {
      const match = /^query\.block_state\('([^']+)'\) == (.+)$/.exec(term);
      if (!match) return false;
      const value = block.description.states?.[match[1]]?.[0];
      return match[2] === (typeof value === "string" ? "'" + value + "'" : String(Number(value)));
    });
    if (!active) continue;
    const old = components["minecraft:material_instances"];
    Object.assign(components, override);
    if (override["minecraft:material_instances"])
      components["minecraft:material_instances"] = { ...old, ...override["minecraft:material_instances"] };
  }
  return components;
}

/** Native item renderers require a live collection. Render one atlas for
 * inactive tabs, local group toggles and slots awaiting an index lookup. */
export function creativeBlockIcons(id: string, files: Files) {
  const rp = id + "_RP/", path = rp + "ui/inventory_screen.json";
  const prefix = "rw_" + id + "_page_block_";
  if (typeof files[path] !== "string" || !files[path].includes('"' + prefix)) return;
  const ui = JSON.parse(files[path]);
  const names = Object.keys(ui).filter(k => k.startsWith(prefix) && !k.includes("@"));
  const terrain = rp + "textures/terrain_texture.json";
  if (!names.length || !files[terrain]) return;
  const textures = bedrockResource(terrain, files[terrain]).texture_data;
  const models = new Map([[fullBlock.description.identifier, fullBlock]]);
  for (const [key, data] of Object.entries(files)) {
    if (!key.startsWith(rp + "models/blocks/") || !key.endsWith(".geo.json")) continue;
    const entries = modelGeometries(bedrockResource(key, data)) as Geometry[];
    for (const model of entries) if (model?.description?.identifier && Array.isArray(model.bones))
      models.set(model.description.identifier, model);
  }
  const images = new Map<string, PNG>();
  function read(key: string) {
    const entry = textures?.[key]?.textures;
    const value = Array.isArray(entry) ? entry[0] : entry;
    const name = typeof value === "string" ? value : value?.path;
    if (!name) return;
    const data = files[rp + name + ".png"];
    if (!(data instanceof Uint8Array)) return;
    if (!images.has(name)) images.set(name, PNG.sync.read(Buffer.from(data)));
    return images.get(name);
  }
  const columns = 2 ** Math.ceil(Math.log2(Math.sqrt(names.length)));
  const width = tile * columns, height = tile * 2 ** Math.ceil(Math.log2(names.length / columns));
  const pixels = new Uint8Array(width * height * 4);
  const texture = "textures/ui/rw_" + id + "_blocks";
  let rendered = 0;
  for (const name of names) {
    const bp = id + "_BP/blocks/" + name.slice(prefix.length) + ".json";
    if (!files[bp]) continue;
    const block = initialBlock(bedrockResource(bp, files[bp])["minecraft:block"]);
    const geometry = block["minecraft:geometry"];
    const model = models.get(typeof geometry === "string" ? geometry : geometry?.identifier);
    const materials = block["minecraft:material_instances"];
    if (!model || !materials) continue;
    const faces = project(model, materials, read, block["minecraft:transformation"]?.rotation);
    const x = rendered % columns * tile, y = Math.floor(rendered / columns) * tile;
    if (draw(faces, pixels, width, x, y)) {
      Object.assign(ui[name], { texture, uv: [x, y], uv_size: [tile, tile] });
      rendered++;
    }
  }
  if (!rendered) return;
  if (files[rp + texture + ".png"]) throw Error("Duplicate resource: " + texture);
  files[rp + texture + ".png"] = rgbaPng(width, height, pixels);
  files[path] = JSON.stringify(ui);
}
