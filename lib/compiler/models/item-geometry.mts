import { modelGeometries } from "./geometry-format.mts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { ItemModelDefinition, ArmorSlot } from "../../../sdk/item.mts";

type Vec3 = [number, number, number];
type Vec2 = [number, number];
type Face = "north" | "south" | "east" | "west" | "up" | "down";
type FaceUV = { material_instance?: string; uv: Vec2; uv_size?: Vec2 };
interface Cube {
  origin: Vec3;
  size: Vec3;
  uv: Vec2 | Partial<Record<Face, FaceUV>>;
  inflate?: number;
  mirror?: boolean;
  rotation?: Vec3;
  pivot?: Vec3;
}
interface Bone {
  name: string;
  parent?: string;
  binding?: string;
  pivot?: Vec3;
  rotation?: Vec3;
  mirror?: boolean;
  cubes?: Cube[];
  texture_meshes?: readonly { texture: string; position: Vec3; rotation: Vec3; local_pivot: Vec3; scale: Vec3 }[];
}
interface Geometry {
  description: {
    identifier: string;
    texture_width: number;
    texture_height: number;
    [key: string]: unknown;
  };
  bones: Bone[];
}

export function loadItemGeometry(c: Config, model: ItemModelDefinition): Geometry {
  if (
    !/^models\/[a-z0-9_./-]+\.geo\.json$/.test(model.geometry) ||
    model.geometry.split("/").includes("..")
  )
    throw Error("Invalid item geometry path: " + model.geometry);
  const document = JSON.parse(
    readFileSync(join(c.root, "assets", model.geometry), "utf8").replace(/^\uFEFF/, ""),
  );
  const entries = modelGeometries(document);
  if (!Array.isArray(entries) || entries.length !== 1)
    throw Error("Item model needs exactly one geometry: " + model.geometry);
  const geometry = entries[0] as Geometry;
  const { description, bones } = geometry;
  if (
    !description ||
    typeof description.identifier !== "string" ||
    !Number.isInteger(description.texture_width) ||
    description.texture_width <= 0 ||
    !Number.isInteger(description.texture_height) ||
    description.texture_height <= 0 ||
    !Array.isArray(bones) ||
    !bones.length
  )
    throw Error("Invalid item geometry description: " + model.geometry);
  const names = new Set<string>();
  for (const bone of bones) {
    if (typeof bone.name !== "string" || !bone.name || names.has(bone.name))
      throw Error("Duplicate or invalid item model bone");
    names.add(bone.name);
    for (const transform of [bone.pivot, bone.rotation])
      if (transform !== undefined && !vector(transform, 3))
        throw Error("Invalid item model bone transform");
    for (const cube of bone.cubes ?? []) {
      if (!vector(cube.origin, 3) || !vector(cube.size, 3) || cube.size.some((n) => n < 0) || cube.size.filter(n => n > 0).length < 2)
        throw Error("Invalid item model cube");
      if (!Array.isArray(cube.uv) && (!cube.uv || typeof cube.uv !== "object"))
        throw Error("Item model cube requires UV coordinates");
      if (Array.isArray(cube.uv) && !vector(cube.uv, 2)) throw Error("Invalid box UV");
      if (!Array.isArray(cube.uv))
        for (const face of Object.values(cube.uv))
          if (
            !face ||
            !vector(face.uv, 2) ||
            (face.uv_size !== undefined && !vector(face.uv_size, 2))
          )
            throw Error("Invalid per-face UV");
      if (cube.inflate !== undefined && !Number.isFinite(cube.inflate))
        throw Error("Invalid item cube inflation");
      for (const transform of [cube.pivot, cube.rotation])
        if (transform !== undefined && !vector(transform, 3))
          throw Error("Invalid item cube transform");
    }
  }
  const parents = new Map(bones.map((bone) => [bone.name, bone.parent]));
  for (const bone of bones) {
    const chain = new Set<string>();
    let name: string | undefined = bone.name;
    while (name) {
      if (!names.has(name)) throw Error("Missing item model parent: " + name);
      if (chain.has(name)) throw Error("Cyclic item model bones: " + name);
      chain.add(name);
      name = parents.get(name);
    }
  }
  return geometry;
}

function vector(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
}

/** NetEase's legacy block model uses per-face UV and terrain texture aliases. */
export function neteaseBlockGeometry(geometry: Geometry, identifier: string, texture: string) {
  const {texture_width:width,texture_height:length}=geometry.description;
  if(width>64||length>64)throw Error("NetEase block textures are limited to 64 pixels: "+identifier);
  return {format_version:"1.13.0","netease:block_geometry":{
    description:{identifier,textures:[texture],textures_descriptions:[{width,length}]},
    bones:geometry.bones.map(bone=>({...bone,cubes:bone.cubes?.map(cube=>({...cube,uv:Array.isArray(cube.uv)?boxUV(cube.uv,cube.size):cube.uv}))})),
  }};
}
const faces: Face[] = ["north", "south", "east", "west", "up", "down"];

/** Converts static Bedrock cuboids into Java's baked item model elements. */
export function javaItemElements(geometry: Geometry, offset: readonly [number,number,number] = [8,8,8], material?: (name: string) => string) {
  const { texture_width: w, texture_height: h } = geometry.description;
  const elements: object[] = [];
  for (const bone of geometry.bones) {
    if (bone.rotation?.some(Boolean) || bone.mirror)
      throw Error("Java item geometry requires unrotated, unmirrored bones");
    for (const cube of bone.cubes ?? []) {
      if (cube.mirror)
        throw Error("Java item geometry does not support mirrored cubes; export per-face UVs");
      const inflate = cube.inflate ?? 0;
      const from = cube.origin.map((n,i) => n + offset[i] - inflate),
        to = cube.origin.map((n, i) => n + cube.size[i] + offset[i] + inflate);
      if ([...from, ...to].some((n) => !Number.isFinite(n) || n < -16 || n > 32))
        throw Error("Java item model coordinates must fit within [-16,32]");
      const uv = Array.isArray(cube.uv) ? boxUV(cube.uv, cube.size) : cube.uv;
      const renderedFaces: Record<string, object> = {};
      for (const face of faces) {
        const info = uv[face];
        if (!info) continue;
        const size = info.uv_size ?? faceSize(face, cube.size);
        if (!vector(info.uv, 2) || !vector(size, 2)) throw Error("Invalid item model UV");
        const [u, v] = info.uv,
          [du, dv] = size;
        if (material && (!du || !dv)) continue;
        renderedFaces[face] = {
          texture: material ? material(info.material_instance ?? face) : "#layer0",
          uv: [(16 * u) / w, (16 * v) / h, (16 * (u + du)) / w, (16 * (v + dv)) / h],
        };
      }
      const rotation = cube.rotation ?? [0, 0, 0];
      const axes = rotation.map((value, i) => ({ value, i })).filter((axis) => axis.value !== 0);
      if (axes.length > 1 || axes.some((axis) => ![-45, -22.5, 22.5, 45].includes(axis.value)))
        throw Error(
          "Java item cube rotation must use one axis and an angle of ±22.5 or ±45 degrees",
        );
      const transform = axes.length
        ? {
            rotation: {
              origin: (cube.pivot ?? cube.origin).map((n,i) => n + offset[i]),
              axis: ["x", "y", "z"][axes[0].i],
              angle: axes[0].value,
              rescale: false,
            },
          }
        : {};
      elements.push({ from, to, faces: renderedFaces, ...transform });
    }
  }
  if (!elements.length) throw Error("Item geometry has no cubes");
  return elements;
}
function faceSize(face: Face, [x, y, z]: Vec3): Vec2 {
  return face === "up" || face === "down"
    ? [x, z]
    : face === "east" || face === "west"
      ? [z, y]
      : [x, y];
}
function boxUV([u, v]: Vec2, [x, y, z]: Vec3): Record<Face, FaceUV> {
  return {
    west: { uv: [u, v + z], uv_size: [z, y] },
    north: { uv: [u + z, v + z], uv_size: [x, y] },
    east: { uv: [u + z + x, v + z], uv_size: [z, y] },
    south: { uv: [u + 2 * z + x, v + z], uv_size: [x, y] },
    up: { uv: [u + z, v], uv_size: [x, z] },
    down: { uv: [u + z + x, v], uv_size: [x, z] },
  };
}

/** Give each held-item attachment its own geometry, bound to the hand chosen by the game. */
export function heldGeometry(c: Config, id: string, model: ItemModelDefinition) {
  const geometry = loadItemGeometry(c, model);
  const identifier = "geometry.rimeweave." + c.id + "." + id + ".held";
  return {
    identifier,
    document: {
      format_version: "1.16.0",
      "minecraft:geometry": [
        {
          description: { ...geometry.description, identifier },
          bones: geometry.bones.map((bone) =>
            bone.parent
              ? bone
              : { ...bone, binding: bone.binding ?? "q.item_slot_to_bone_name(context.item_slot)" },
          ),
        },
      ],
    },
  };
}

const anchors: Record<string, { part: string; pivot: Vec3 }> = {
  head: { part: "head", pivot: [0, 24, 0] },
  body: { part: "body", pivot: [0, 24, 0] },
  rightArm: { part: "right_arm", pivot: [-5, 22, 0] },
  leftArm: { part: "left_arm", pivot: [5, 22, 0] },
  rightLeg: { part: "right_leg", pivot: [-1.9, 12, 0] },
  leftLeg: { part: "left_leg", pivot: [1.9, 12, 0] },
};
const allowedParts: Record<ArmorSlot, string[]> = {
  head: ["head"],
  chest: ["body", "rightArm", "leftArm"],
  legs: ["body", "rightLeg", "leftLeg"],
  feet: ["rightLeg", "leftLeg"],
};
export interface ArmorMeshPart {
  readonly bone?: string;
  readonly name: string;
  readonly parent: string;
  readonly offset: Vec3;
  readonly rotation: Vec3;
  readonly cubes: readonly {
    origin: Vec3;
    size: Vec3;
    uv: Vec2;
    inflate: number;
    shrink?: Vec3;
    mirror: boolean;
  }[];
}
const javaVector = ([x, y, z]: Vec3): Vec3 => [x, -y, z];
const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const radians = ([x, y, z]: Vec3): Vec3 => [
  (-x * Math.PI) / 180,
  (y * Math.PI) / 180,
  (-z * Math.PI) / 180,
];

/** Preserve bone animation anchors when lowering a wearable cuboid mesh to Java ModelPart. */
export function javaArmorMesh(geometry: Geometry, slot: ArmorSlot): ArmorMeshPart[] {
  const planes = geometry.bones.some((bone) => bone.texture_meshes?.length);
  const { texture_width: width, texture_height: height } = geometry.description;

  const parts: ArmorMeshPart[] = [],
    resolved = new Map<string, { name: string; pivot: Vec3 }>(),
    visiting = new Set<string>();
  let next = 0;
  const bones = new Map(geometry.bones.map((bone) => [bone.name, bone]));
  function resolve(bone: Bone): { name: string; pivot: Vec3 } {
    const existing = resolved.get(bone.name);
    if (existing) return existing;
    if (visiting.has(bone.name)) throw Error("Cyclic armor model bones");
    visiting.add(bone.name);
    const canonical = anchors[bone.name];
    const parent = canonical
      ? { name: canonical.part, pivot: canonical.pivot }
      : bone.parent
        ? resolve(bones.get(bone.parent)!)
        : undefined;
    if (canonical && !allowedParts[slot].includes(bone.name))
      throw Error("Armor geometry bone does not belong to " + slot + ": " + bone.name);
    if (!parent) throw Error("Wearable geometry needs a humanoid bone anchor: " + bone.name);
    const pivot: Vec3 = bone.pivot ?? parent.pivot;
    if (!vector(pivot, 3) || !vector(bone.rotation ?? [0, 0, 0], 3))
      throw Error("Invalid armor bone transform");
    const name = "part" + next++;
    const part = {
      name,
      bone: bone.name,
      parent: parent.name,
      // Flat attachments use local coordinates relative to the back of the torso.
      offset: planes && canonical?.part === "body" ? [0, 4, 2] as Vec3 : javaVector(subtract(pivot, parent.pivot)),
      rotation: radians(bone.rotation ?? [0, 0, 0]),
      cubes: [] as Array<ArmorMeshPart["cubes"][number]>,
    };
    parts.push(part);
    for (const cube of bone.cubes ?? []) {
      if (!Array.isArray(cube.uv) || !vector(cube.uv, 2) || !cube.uv.every(Number.isInteger))
        throw Error("Java wearable meshes require integer box UV coordinates");
      const cubePivot = cube.pivot ?? pivot;
      const rotated = cube.rotation?.some(Boolean);
      const localPivot = rotated ? cubePivot : pivot;
      const origin = javaVector(subtract(cube.origin, localPivot));
      origin[1] -= cube.size[1];
      const entry = {
        origin,
        size: cube.size,
        uv: cube.uv,
        inflate: cube.inflate ?? 0,
        mirror: cube.mirror ?? bone.mirror ?? false,
      };
      if (rotated)
        parts.push({
          name: "part" + next++,
          parent: name,
          offset: javaVector(subtract(cubePivot, pivot)),
          rotation: radians(cube.rotation!),
          cubes: [entry],
        });
      else part.cubes.push(entry);
    }
    for (const mesh of bone.texture_meshes ?? []) {
      if (mesh.texture !== "default" || ![mesh.position, mesh.rotation, mesh.local_pivot, mesh.scale].every(v => vector(v, 3)) ||
          mesh.rotation[0] !== -90 || mesh.rotation[1] !== 0 || mesh.rotation[2] % 180 !== 0)
        throw Error("Unsupported wearable texture plane: " + bone.name);
      const mirror = Math.abs(mesh.rotation[2] % 360) === 180;
      const sx = Math.abs(mesh.scale[0]), sy = Math.abs(mesh.scale[2]);
      const dx = width * (1 - sx) / 2, dy = height * (1 - sy) / 2;
      const x = (mirror ? mesh.local_pivot[0] - width : -mesh.local_pivot[0]) * sx;
      // Keep the full UV rectangle while scaling the physical plane around its pivot.
      part.cubes.push({ origin: [x - dx + mesh.position[0], -Math.abs(mesh.local_pivot[2]) * sy - dy, mesh.position[2]],
        size: [width, height, 0], uv: [0, 0], mirror, inflate: 0, shrink: [-dx, -dy, 0] });
    }
    const result = { name, pivot: planes && canonical?.part === "body" ? [0, 0, 0] as Vec3 : pivot };
    resolved.set(bone.name, result);
    visiting.delete(bone.name);
    return result;
  }
  for (const bone of geometry.bones) resolve(bone);
  if (!parts.some((part) => part.cubes.length)) throw Error("Wearable geometry has no cubes");
  return parts;
}

/** A motion sidecar stores a timed rotation loop in model units (seconds and degrees). */
export function wornAnimation(modelPath: string, boneNames: readonly string[]) {
  const motionPath = modelPath + ".motion.json",
    posePath = modelPath + ".pose";
  const motion = existsSync(motionPath);
  const path = motion ? motionPath : posePath;
  if (!motion && !existsSync(path)) return;

  const data = JSON.parse(readFileSync(path, "utf8"));
  const bones = motion ? data?.bones : data;
  if (!bones || typeof bones !== "object" || Array.isArray(bones) ||
      Object.keys(bones).some((name) => !boneNames.includes(name)))
    throw Error("Invalid wearable animation bones: " + path);
  if (!motion) return { pose: bones };

  const duration = data.duration;
  if (!Number.isFinite(duration) || duration <= 0)
    throw Error("Invalid wearable animation duration: " + path);
  const animatedBones = Object.entries(bones).map(([name, channels]) => {
    const rotation = (channels as { rotation?: Record<string, unknown> } | null)?.rotation;
    if (!rotation || typeof rotation !== "object" || Array.isArray(rotation) || !Object.keys(rotation).length)
      throw Error("Invalid wearable rotation channel: " + path + " (" + name + ")");
    const frames = Object.entries(rotation).map(([time, angle]) => {
      const seconds = Number(time);
      if (!time.trim() || !Number.isFinite(seconds) || seconds < 0 || seconds > duration ||
          !Array.isArray(angle) || angle.length !== 3 || !angle.every(Number.isFinite))
        throw Error("Invalid wearable rotation frame: " + path + " (" + name + ")");
      return [seconds, angle as Vec3] as const;
    });
    return [name, frames.sort((a, b) => a[0] - b[0])] as const;
  });
  return { duration: Number(duration), tracks: new Map(animatedBones) };
}
