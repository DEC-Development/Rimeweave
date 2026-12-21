import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ModelGeometry, ModelCube, FaceName, FaceUv } from "./geometry.mts";
import type { Clip } from "./animation.mts";
import { sampleTrack } from "../sdk/entity-model.mts";

const faces: FaceName[] = ["east", "west", "up", "down", "south", "north"];
const rad = Math.PI / 180;
function rotation([x, y, z]: readonly number[]) {
  return new T.Euler(-x * rad, -y * rad, z * rad, "ZYX");
}
function box(c: ModelCube, mirror: boolean, parent: T.Vector3, w: number, h: number) {
  const [x, y, z] = c.size,
    inflate = c.inflate ?? 0;
  const shape = new T.BoxGeometry(...c.size.map((n) => Math.max(0.001, n + inflate * 2)));
  const uv = shape.attributes.uv;
  const sizes = [
    [z, y],
    [z, y],
    [x, z],
    [x, z],
    [x, y],
    [x, y],
  ];
  let coords: Partial<Record<FaceName, FaceUv>>;
  if (Array.isArray(c.uv)) {
    const [u, v] = c.uv;
    coords = {
      east: { uv: [u, v + z] },
      west: { uv: [u + z + x, v + z] },
      north: { uv: [u + z, v + z] },
      south: { uv: [u + 2 * z + x, v + z] },
      up: { uv: [u + z, v] },
      down: { uv: [u + z + x, v + z], uv_size: [x, -z] },
    };
  } else coords = c.uv as Partial<Record<FaceName, FaceUv>>;
  const indices: number[] = [];
  const index = shape.getIndex()!;
  faces.forEach((name, f) => {
    const rect = coords[mirror && f < 2 ? faces[1 - f] : name];
    if (!rect) return;
    const [a, b] = rect.uv,
      [width, height] = rect.uv_size ?? sizes[f];
    for (let i = 0; i < 4; i++) {
      const U = (i % 2 === 1) !== mirror;
      uv.setXY(f * 4 + i, (a + (U ? width : 0)) / w, 1 - (b + (i >= 2 ? height : 0)) / h);
    }
    for (let i = 0; i < 6; i++) indices.push(index.getX(6 * f + i));
  });
  shape.setIndex(indices);
  const pivot = c.pivot ? new T.Vector3(...c.pivot) : parent;
  const center = new T.Vector3(...c.size)
    .multiplyScalar(0.5)
    .add(new T.Vector3(...c.origin))
    .sub(pivot);
  shape.translate(center.x, center.y, center.z);
  if (c.rotation) shape.applyMatrix4(new T.Matrix4().makeRotationFromEuler(rotation(c.rotation)));
  const offset = pivot.clone().sub(parent);
  shape.translate(offset.x, offset.y, offset.z);
  return shape;
}
/** Geometry in sixteenths, posed in world blocks. Textures remain owned by the caller. */
export function createModel(geometry: ModelGeometry, texture: T.Texture, layers: T.Texture[] = []) {
  const root = new T.Group();
  root.scale.setScalar(1 / 16);
  const bones = new Map<string, T.Group>();
  const pivots = new Map<string, T.Vector3>();
  const rest = new Map<string, { at: T.Vector3; angles: readonly number[] }>();
  const shapes: T.BufferGeometry[] = [];
  const base = new T.MeshLambertMaterial({ map: texture, side: T.DoubleSide, alphaTest: 0.3 });
  const overlays = layers.map(
    (map) =>
      new T.MeshBasicMaterial({
        map,
        transparent: true,
        alphaTest: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: T.DoubleSide,
      }),
  );
  const { texture_width: w, texture_height: h } = geometry.description;
  for (const b of geometry.bones) {
    if (bones.has(b.name)) throw Error("Duplicate bone " + b.name);
    const group = new T.Group();
    group.name = b.name;
    bones.set(b.name, group);
    pivots.set(b.name, new T.Vector3(...(b.pivot ?? [0, 0, 0])));
  }
  for (const b of geometry.bones) {
    const group = bones.get(b.name)!;
    const parent = b.parent ? bones.get(b.parent) : root;
    if (!parent) throw Error("Missing parent " + b.parent);
    for (let p: T.Object3D | null = parent; p; p = p.parent)
      if (p === group) throw Error("Cyclic model hierarchy " + b.name);
    parent.add(group);
    const pivot = pivots.get(b.name)!;
    const at = pivot.clone();
    if (b.parent) at.sub(pivots.get(b.parent)!);
    rest.set(b.name, { at, angles: b.rotation ?? [0, 0, 0] });
    const parts = (b.cubes ?? []).map((c) => box(c, c.mirror ?? b.mirror ?? false, pivot, w, h));
    if (!parts.length) continue;
    const shape = mergeGeometries(parts);
    shapes.push(shape);
    parts.forEach((p) => p.dispose());
    for (const mat of [base, ...overlays]) {
      const mesh = new T.Mesh(shape, mat);
      mesh.name = b.name;
      mesh.castShadow = mat === base;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  function pose(clips: Clip[], seconds: number) {
    for (const [name, node] of bones) {
      const { at, angles } = rest.get(name)!;
      node.position.copy(at);
      node.scale.set(1, 1, 1);
      const r = [...angles];
      for (const clip of clips) {
        const t =
          clip.loop && clip.duration ? seconds % clip.duration : Math.min(clip.duration, seconds);
        for (const track of clip.tracks) {
          if (track.bone !== name || !track.keys.length) continue;
          const a = sampleTrack(track.keys, t);
          if (track.channel === "position") node.position.add(new T.Vector3(...a));
          else if (track.channel === "scale") node.scale.multiply(new T.Vector3(...a));
          else for (let i = 0; i < 3; i++) r[i] += a[i];
        }
      }
      node.rotation.copy(rotation(r));
    }
    root.updateMatrixWorld(true);
  }
  pose([], 0);
  return {
    root,
    bones,
    pose,
    dispose() {
      root.removeFromParent();
      shapes.forEach((s) => s.dispose());
      base.dispose();
      overlays.forEach((m) => m.dispose());
    },
  };
}
