import { vec, type Vector3 } from "../game.mts";
import type { Entity, Player, PlayerMovement } from "../runtime.d.mts";
import { box, model, texturedBox, type Mesh } from "./geometry.mts";
import type { Skin } from "./skins.mts";
import type { SkinFace } from "./target.mts";

export type RenderPose = { position: Vector3; viewDirection: Vector3; velocity: Vector3 };
type Part = [x: number, y: number, z: number, width: number, height: number, depth: number];
type Atlas = [x: number, y: number, width: number, height: number, depth: number];
type Animal = {
  skin: Skin;
  color: number;
  body: Part;
  head: Part;
  headUV: Atlas;
  bodyUV: Atlas;
  legUV: Atlas;
};

const animals: Record<string, Animal> = {
  "minecraft:pig": {
    skin: "pig",
    color: 0xec938c,
    body: [0, 0.57, 0, 0.65, 0.52, 0.95],
    head: [0, 0.7, 0.57, 0.51, 0.51, 0.51],
    headUV: [0, 0, 8, 8, 8],
    bodyUV: [28, 8, 10, 16, 8],
    legUV: [0, 16, 4, 6, 4],
  },
  "minecraft:cow": {
    skin: "cow",
    color: 0x745347,
    body: [0, 0.96, 0, 0.78, 0.65, 1.12],
    head: [0, 1.15, 0.62, 0.54, 0.55, 0.41],
    headUV: [0, 0, 8, 8, 6],
    bodyUV: [18, 4, 12, 18, 10],
    legUV: [0, 16, 4, 12, 4],
  },
  "minecraft:sheep": {
    skin: "sheep",
    color: 0xebe5e0,
    body: [0, 0.86, 0, 0.73, 0.68, 1],
    head: [0, 1.03, 0.56, 0.4, 0.42, 0.5],
    headUV: [0, 0, 6, 6, 8],
    bodyUV: [28, 8, 8, 16, 6],
    legUV: [0, 16, 4, 12, 4],
  },
  "minecraft:chicken": {
    skin: "chicken",
    color: 0xf4eee0,
    body: [0, 0.36, 0, 0.38, 0.35, 0.5],
    head: [0, 0.64, 0.22, 0.27, 0.39, 0.23],
    headUV: [0, 0, 4, 6, 3],
    bodyUV: [0, 9, 6, 8, 6],
    legUV: [26, 0, 3, 5, 3],
  },
};

function bounds([x, y, w, h, d]: Atlas, face: number): SkinFace["bounds"] {
  const [left, top, width, height] = [
    [x, y + d, d, h],
    [x + d + w, y + d, d, h],
    [x + d + w, y, w, d],
    [x + d, y, w, d],
    [x + 2 * d + w, y + d, w, h],
    [x + d, y + d, w, h],
  ][face];
  return [left / 64, top / 32, width / 64, height / 32];
}

// Bend in model space before rotating the whole body into world space.
function bend(mesh: Mesh, pivot: Vector3, radians: number) {
  if (!radians) return;
  const c = Math.cos(radians),
    s = Math.sin(radians);
  const p = vec.subtract(mesh.position!, pivot);
  mesh.position = vec.add(pivot, vec.of(p.x, p.y * c - p.z * s, p.z * c + p.y * s));
  mesh.vertices = mesh.vertices.map((v) => ({ ...v, y: v.y * c - v.z * s, z: v.z * c + v.y * s }));
}

// The simplified rigs are local to the sampled pose. They never spawn an entity.
function animalMeshes(animal: Animal, stride: number, pitch: number) {
  const meshes: Mesh[] = [];
  function part([x, y, z, w, h, d]: Part, atlas: Atlas) {
    const shape = box(vec.of(x, y, z), vec.of(w, h, d), animal.color);
    meshes.push(texturedBox(shape, (face) => ({ skin: animal.skin, face, bounds: bounds(atlas, face) })));
  }
  const bird = animal.skin === "chicken";
  const [, y, , w, h, d] = animal.body;
  const leg = y - h / 2;
  if (animal.skin === "sheep") meshes.push(box(vec.of(0, y, 0), vec.of(w, h, d), animal.color));
  else part(animal.body, animal.bodyUV);
  const headStart = meshes.length;
  part(animal.head, animal.headUV);
  if (animal.skin === "pig") part([0, 0.64, 0.858, 0.26, 0.19, 0.08], [16, 16, 4, 3, 1]);
  if (bird) meshes.push(box(vec.of(0, 0.62, 0.38), vec.of(0.25, 0.09, 0.12), 0xf6b634));
  const neck = vec.of(0, animal.head[1], animal.head[2] - animal.head[5] / 2);
  for (const part of meshes.slice(headStart)) bend(part, neck, pitch);
  for (const side of [-1, 1]) {
    for (const end of bird ? [0] : [-1, 1]) {
      const swing = stride * side * (end || 1);
      part(
        [side * w * 0.31, leg * 0.5, d * 0.34 * end, bird ? 0.07 : 0.2, leg, bird ? 0.07 : 0.2],
        animal.legUV,
      );
      bend(meshes.at(-1)!, vec.of(0, leg, d * 0.34 * end), swing * 3);
    }
  }
  return meshes;
}

function humanoid(typeId: string, stride: number, pitch: number, movement?: PlayerMovement) {
  const skin = typeId === "minecraft:zombie" ? 0x689452 : 0xc68b68;
  const crouch = movement?.sneaking && !movement.swimming;
  const airborne = movement?.onGround === false && !movement.swimming;
  const hip = crouch ? 0.52 : 0.66;
  const lean = crouch ? 0.52 : movement?.sprinting ? 0.16 : 0;
  const swing = airborne ? 0.42 : stride * (movement?.sprinting ? 5 : 3.6);
  const shoulder = hip + 0.58 * Math.cos(lean);
  const forward = 0.58 * Math.sin(lean);
  const neck = vec.of(0, shoulder + 0.025, forward);
  const meshes: Mesh[] = [];
  function part(position: Vector3, size: Vector3, color: number, pivot: Vector3, angle: number) {
    const mesh = box(position, size, color);
    bend(mesh, pivot, angle);
    meshes.push(mesh);
  }
  const hips = vec.of(0, hip, 0);
  part(vec.of(0, hip + 0.31, 0), vec.of(0.5, 0.62, 0.27), 0x18576a, hips, lean);
  part(vec.of(0, hip + 0.53, 0), vec.of(0.52, 0.12, 0.31), 0xe39341, hips, lean);
  part(vec.of(0, hip + 0.3, -0.17), vec.of(0.33, 0.35, 0.12), 0x7c4931, hips, lean);
  part(vec.of(0, hip + 0.36, -0.237), vec.of(0.34, 0.06, 0.02), 0xecbb67, hips, lean);
  const head = (y: number, z: number, w: number, h: number, d: number, color: number) => {
    part(vec.add(neck, vec.of(0, y, z)), vec.of(w, h, d), color, neck, pitch);
  };
  head(0.245, 0, 0.48, 0.48, 0.48, skin);
  head(0.4, 0, 0.51, 0.2, 0.51, 0x382a32);
  head(0.22, -0.21, 0.5, 0.25, 0.09, 0x382a32);
  head(0.23, 0.245, 0.42, 0.085, 0.02, 0x213948);
  for (const side of [-1, 1]) {
    const leg = vec.of(side * 0.13, hip, 0);
    const arm = vec.of(side * 0.36, shoulder, forward);
    const kick = side * swing + (crouch ? -0.57 : 0);
    const reach = typeId === "minecraft:zombie" ? -1.35 : -side * swing - (airborne ? 0.72 : 0);
    part(vec.add(leg, vec.of(0, -0.33, 0)), vec.of(0.24, 0.66, 0.25), 0x344262, leg, kick);
    part(vec.add(arm, vec.of(0, -0.28, 0)), vec.of(0.21, 0.6, 0.24), 0x20899c, arm, reach);
    part(vec.add(arm, vec.of(0, -0.625, 0)), vec.of(0.2, 0.14, 0.22), skin, arm, reach);
  }
  if (movement?.swimming) {
    for (const mesh of meshes) {
      bend(mesh, hips, Math.PI / 2);
      mesh.position = vec.add(mesh.position!, vec.of(0, -0.32, 0));
    }
  }
  return meshes;
}

export function entityRenderer() {
  const gait = new Map<string, { position: Vector3; phase: number }>();
  return {
    retain(visible: Set<string>) {
      for (const id of gait.keys()) if (!visible.has(id)) gait.delete(id);
    },
    draw(entity: Entity, { position, viewDirection, velocity }: RenderPose) {
      const pose = entity.model;
      if (pose) return model(pose, 0xe5ac70);
      const animal = animals[entity.typeId];
      const person = [
        "minecraft:player",
        "minecraft:zombie",
        "minecraft:skeleton",
        "minecraft:villager",
      ].includes(entity.typeId);
      if (!animal && !person)
        return box(vec.add(position, vec.of(0, 0.4, 0)), vec.of(0.6, 0.8, 0.6), 0xffb55a);
      const last = gait.get(entity.id);
      const distance = last ? Math.hypot(position.x - last.position.x, position.z - last.position.z) : 0;
      const phase = (last?.phase ?? 0) + Math.min(distance, 1) * 5;
      gait.set(entity.id, { position, phase });
      const stride = Math.sin(phase) * Math.min(0.14, Math.max(distance, Math.hypot(velocity.x, velocity.z)));
      const pitch = Math.asin(Math.max(-0.85, Math.min(0.85, -viewDirection.y)));
      const movement = entity.typeId === "minecraft:player" ? (entity as Player).movement : undefined;
      const meshes = animal
        ? animalMeshes(animal, stride, pitch)
        : humanoid(entity.typeId, stride, pitch, movement);
      const angle = Math.atan2(viewDirection.x, viewDirection.z);
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      for (const mesh of meshes) {
        const { x, y, z } = mesh.position!;
        mesh.position = vec.add(position, vec.of(x * cos + z * sin, y, z * cos - x * sin));
        mesh.yaw = (angle * 180) / Math.PI;
      }
      return meshes;
    },
  };
}
