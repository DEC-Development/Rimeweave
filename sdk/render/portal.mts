import { vec, type Vector3 } from "../game.mts";
import { cross, type Mesh, type Surface } from "./geometry.mts";
import { portals, transparent, type FaceMaterial, type RenderTarget } from "./target.mts";

interface Vertex extends Vector3 {
  u: number;
  v: number;
}
interface Quad {
  origin: Vector3;
  across: Vector3;
  down: Vector3;
  material?: FaceMaterial;
  color: number;
}
interface Frustum {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface PortalFrame {
  view: Frustum;
  near: number;
  far: number;
  background: number;
  owners: (Quad | undefined)[];
  current?: Quad;
  unsupported: boolean;
}

// The depth pass decides which faces contribute. Keep their original vertices,
// not the bounding rectangle of their projection.
export function beginQuad(frame: PortalFrame, mesh: Mesh, points: Vertex[], i: number) {
  if (i % 6 !== 0 || frame.unsupported) return;
  const indices = mesh.indices,
    material = mesh.materials?.[i / 3];
  const color = mesh.colors?.[i / 3] ?? mesh.color ?? 0xffffff;
  if (
    mesh.texture ||
    i + 5 >= indices.length ||
    indices[i] !== indices[i + 3] ||
    indices[i + 2] !== indices[i + 4] ||
    mesh.materials?.[i / 3 + 1] !== material ||
    (mesh.colors?.[i / 3 + 1] ?? mesh.color ?? 0xffffff) !== color
  ) {
    frame.unsupported = true;
    return;
  }
  const vertices = [
    points[indices[i]],
    points[indices[i + 1]],
    points[indices[i + 2]],
    points[indices[i + 5]],
  ];
  if (vertices.some((p) => !p)) throw RangeError("Invalid mesh quad");
  let [a, b, c, d] = vertices;
  if (material) {
    const corner = (u: number, v: number) => vertices.find((p) => p.u === u && p.v === v);
    const tl = corner(0, 0),
      tr = corner(1, 0),
      br = corner(1, 1),
      bl = corner(0, 1);
    if (!tl || !tr || !br || !bl) {
      frame.unsupported = true;
      return;
    }
    a = tl;
    b = tr;
    c = br;
    d = bl;
  }
  const across = vec.subtract(b, a),
    down = vec.subtract(d, a);
  if (
    vec.distance(c, vec.add(b, down)) > 1e-5 ||
    Math.abs(vec.dot(across, down)) > 1e-5 * vec.length(across) * vec.length(down)
  ) {
    frame.unsupported = true;
    return;
  }
  frame.current = { origin: a, across, down, material, color };
}

type UV = [number, number];
type Rect = [number, number, number, number];
function point(face: Quad, u: number, v: number) {
  return vec.add(face.origin, vec.add(vec.scale(face.across, u), vec.scale(face.down, v)));
}

// Clip in face coordinates. Every surviving patch stays on the same world plane.
function clipFace(face: Quad, frame: PortalFrame) {
  const { view, near, far } = frame;
  let polygon: UV[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const planes: ((p: Vector3) => number)[] = [
    (p) => p.z - near,
    (p) => far - p.z,
    (p) => p.x - view.left * p.z,
    (p) => (view.left + view.width) * p.z - p.x,
    (p) => view.top * p.z - p.y,
    (p) => p.y - (view.top - view.height) * p.z,
  ];
  for (const plane of planes) {
    if (!polygon.length) break;
    // Plane distance is affine in the two face coordinates.
    const base = plane(face.origin),
      du = plane(vec.add(face.origin, face.across)) - base,
      dv = plane(vec.add(face.origin, face.down)) - base;
    const distance = ([u, v]: UV) => base + u * du + v * dv;
    const result: UV[] = [];
    let a = polygon.at(-1)!,
      da = distance(a);
    for (const b of polygon) {
      const db = distance(b);
      if (da < 0 !== db < 0) {
        const t = da / (da - db);
        result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      if (db >= 0) result.push(b);
      a = b;
      da = db;
    }
    polygon = result;
  }
  return polygon;
}

function interval(poly: UV[], y: number) {
  let lo = Infinity,
    hi = -Infinity;
  let a = poly.at(-1)!;
  for (const b of poly) {
    if (y >= Math.min(a[1], b[1]) - 1e-9 && y <= Math.max(a[1], b[1]) + 1e-9) {
      const dy = b[1] - a[1];
      const x = Math.abs(dy) < 1e-10 ? b[0] : a[0] + ((b[0] - a[0]) * (y - a[1])) / dy;
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
    a = b;
  }
  return [lo, hi];
}

// Only the perimeter of the window needs strips. Inscribe strips in the
// intersection of the two edge intervals so nothing leaks outside the frame.
function strips(poly: UV[], count: number, transpose = false) {
  if (transpose) poly = poly.map(([u, v]) => [v, u]);
  const ys = poly.map((p) => p[1]),
    min = Math.min(...ys),
    max = Math.max(...ys);
  const out: Rect[] = [];
  let area = 0;
  for (let i = 0; i < count; i++) {
    let top = min + ((max - min) * i) / count,
      bottom = min + ((max - min) * (i + 1)) / count;
    if (bottom - top < 1e-7) continue;
    let start = interval(poly, top),
      end = interval(poly, bottom);
    let left = Math.max(start[0], end[0]),
      right = Math.min(start[1], end[1]);
    if (right - left < 1e-7) {
      const inset = (bottom - top) * 0.25;
      top += inset;
      bottom -= inset;
      start = interval(poly, top);
      end = interval(poly, bottom);
      left = Math.max(start[0], end[0]);
      right = Math.min(start[1], end[1]);
    }
    if (right - left < 1e-7) continue;
    area += (right - left) * (bottom - top);
    out.push(transpose ? [top, left, bottom, right] : [left, top, right, bottom]);
  }
  return { area, out };
}

function pieces(poly: UV[], count: number) {
  const a = strips(poly, count),
    b = strips(poly, count, true);
  return a.area >= b.area ? a : b;
}

export type SpatialTile = [
  x: number,
  y: number,
  width: number,
  height: number,
  color: number,
  source: string | null,
  face: number,
  u: number,
  v: number,
  s: number,
  t: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  ux: number,
  uy: number,
  uz: number,
];

const round = (n: number) => Math.round(n * 1e6) / 1e6;
function patch(face: Quad, rect: Rect, eye: Vector3, scale: number): SpatialTile {
  const [u, v, s, t] = rect;
  const center = vec.add(eye, vec.scale(point(face, (u + s) / 2, (v + t) / 2), scale));
  const width = vec.length(face.across) * (s - u) * scale,
    height = vec.length(face.down) * (t - v) * scale;
  let right = vec.normalize(face.across);
  const up = vec.scale(vec.normalize(face.down), -1);
  if (vec.dot(cross(right, up), face.origin) < 0) right = vec.scale(right, -1);
  const m = face.material,
    skin = m && "skin" in m;
  const [x, y, w, h] = skin ? m.bounds : [0, 0, 1, 1];
  return [
    round(center.x),
    round(center.y),
    round(width),
    round(height),
    face.color,
    skin ? "@" + m.skin : (m?.block ?? null),
    m?.face ?? 0,
    round(x + u * w),
    round(y + v * h),
    round(x + s * w),
    round(y + t * h),
    round(center.z),
    round(right.x),
    round(right.y),
    round(right.z),
    round(up.x),
    round(up.y),
    round(up.z),
  ];
}

// A particle cannot end on a diagonal cut. Back the clipped perimeter with
// short strips of the visible block texture, behind the true 3D faces.
// Only extend a run into pixels that have the same visible surface.
function edgeStrips(frame: PortalFrame, target: RenderTarget, clipped: Set<Quad>, eye: Vector3) {
  const { width, height } = target;
  const { view, near, owners } = frame;
  const strips: SpatialTile[] = [];
  const scale = 0.998 * near;
  for (const vertical of [true, false]) {
    const length = vertical ? height : width,
      depth = vertical ? width : height;
    for (const end of [false, true]) {
      function sample(i: number, j: number) {
        const d = end ? depth - 1 - j : j;
        return owners[vertical ? i * width + d : d * width + i];
      }
      for (let i = 0; i < length; ) {
        const first = i++,
          face = sample(first, 0),
          m = face?.material;
        if (!face || !m || !("block" in m) || !clipped.has(face)) continue;
        const matches = (i: number, j: number) => {
          const n = sample(i, j)?.material;
          return n && "block" in n && n.block === m.block && n.face === m.face;
        };
        let thickness = Math.ceil(depth / 24);
        for (let k = first; k < length && matches(k, 0); k++) {
          for (let j = 1; j < thickness; j++)
            if (!matches(k, j)) {
              thickness = j;
              break;
            }
          i = k + 1;
        }
        const mid = (first + i) / (2 * length),
          span = (i - first) / length;
        const size = thickness / depth,
          offset = end ? 1 - size / 2 : size / 2;
        const x = eye.x + scale * (view.left + (vertical ? offset : mid) * view.width);
        const y = eye.y + scale * (view.top - (vertical ? mid : offset) * view.height);
        const w = scale * view.width * (vertical ? size : span),
          h = scale * view.height * (vertical ? span : size);
        const side = Math.max(w, h);
        strips.push([
          round(x),
          round(y),
          round(w),
          round(h),
          face.color,
          m.block,
          m.face,
          0,
          0,
          round(w / side),
          round(h / side),
          round(eye.z + scale),
          1,
          0,
          0,
          0,
          1,
          0,
        ]);
      }
    }
  }
  return strips;
}

// Keep depth and silhouettes under pressure. Merge only coplanar neighbours
// that meet along an entire edge, starting with distant terrain. Models and
// skin atlas regions must keep their independent transforms and UVs.
function reduceTerrain(visible: Map<Quad, number>, limit: number) {
  const replacements = new Map<Quad, Quad>();
  if (visible.size <= limit) return replacements;
  const goal = Math.floor(limit * 0.9);
  const pointKey = (p: Vector3) => [round(p.x), round(p.y), round(p.z)].join(",");
  for (const axis of ["across", "down", "across", "down"] as const) {
    const cells = new Map<string, Quad>();
    const candidates: Array<{ face: Quad; prefix: string }> = [];
    for (const face of visible.keys()) {
      const m = face.material;
      if (!m || !("block" in m)) continue;
      const prefix = [m.block, m.face, face.color, pointKey(face.across), pointKey(face.down), ""].join("/");
      candidates.push({ face, prefix });
      cells.set(prefix + pointKey(face.origin), face);
    }
    candidates.sort((a, b) => b.face.origin.z - a.face.origin.z);
    for (const { face, prefix } of candidates) {
      if (visible.size <= goal) return replacements;
      const next = cells.get(prefix + pointKey(vec.add(face.origin, face[axis])));
      if (!next || next === face || !visible.has(face) || !visible.has(next)) continue;
      const merged = { ...face, [axis]: vec.scale(face[axis], 2) };
      visible.set(merged, visible.get(face)! + visible.get(next)!);
      visible.delete(face);
      visible.delete(next);
      replacements.set(face, merged);
      replacements.set(next, merged);
    }
  }
  return replacements;
}

/** Uniform scaling about the eye preserves perspective, including all shared edges. */
export function portalTiles(target: RenderTarget, screen: Surface, limit: number) {
  const frame = portals.get(target);
  if (!frame || frame.unsupported) return;
  const { view, near, background, owners } = frame;
  if (
    Math.abs(screen.width - view.width * near) > 1e-5 ||
    Math.abs(screen.height - view.height * near) > 1e-5
  )
    return;
  const visible = new Map<Quad, number>();
  const pixels = target.pixels;
  for (let i = 0; i < pixels.length; i++) {
    const face = owners[i];
    if ((face?.color ?? background) !== pixels[i]) return;
    if (face) visible.set(face, (visible.get(face) ?? 0) + 1);
  }
  const tiles: (SpatialTile | [number, number, number, number, number])[] = [];
  if (background !== transparent) tiles.push([0, 0, screen.width, screen.height, background]);
  const replacements = reduceTerrain(visible, limit - tiles.length);
  if (visible.size + tiles.length > limit) return;
  let far = near,
    remaining = limit - tiles.length - visible.size;
  const faces = [];
  for (const [face, pixels] of visible) {
    const polygon = clipFace(face, frame);
    if (polygon.length < 3) continue;
    for (const uv of polygon) far = Math.max(far, point(face, ...uv).z);
    const area =
      Math.abs(
        polygon.reduce((sum, [x, y], i) => {
          const b = polygon[(i + 1) % polygon.length];
          return sum + x * b[1] - y * b[0];
        }, 0),
      ) * 0.5;
    if (area < 1e-9) continue;
    const fit = pieces(polygon, 1);
    faces.push({ face, polygon, fit, error: pixels * Math.max(0, 1 - fit.area / area) });
  }
  const eye = vec.of(-view.left * near - screen.width / 2, screen.height / 2 - view.top * near, -near);
  const scale = (0.995 * near) / far;
  faces.sort((a, b) => b.error - a.error);
  const clipped = new Set(faces.filter((f) => f.error > 0.05).map((f) => f.face));
  if (remaining > 0 && clipped.size) {
    for (const original of replacements.keys()) {
      let parent = original;
      while (replacements.has(parent)) parent = replacements.get(parent)!;
      if (clipped.has(parent)) clipped.add(original);
    }
    const edges = edgeStrips(frame, target, clipped, eye).slice(0, remaining);
    tiles.push(...edges);
    remaining -= edges.length;
  }
  let totalWeight = faces.reduce((sum, f) => sum + (f.error > 0.05 ? Math.sqrt(f.error) : 0), 0);
  for (const { face, polygon, fit, error } of faces) {
    let best = fit;
    if (error > 0.05 && remaining > 0) {
      const weight = Math.sqrt(error);
      const extra = Math.min(Math.ceil(weight * 2), Math.round((remaining * weight) / totalWeight));
      totalWeight -= weight;
      const refined = pieces(polygon, Math.min(remaining, extra, 11) + 1);
      if (refined.area > fit.area) best = refined;
    }
    // A thin diagonal polygon may span neither full UV axis. Inscribe
    // a small interval through its centre rather than flattening the frame.
    if (!best.out.length) {
      const middle = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
      const [x0, x1] = interval(polygon, middle);
      const x = (x0 + x1) / 2;
      const [y0, y1] = interval(
        polygon.map(([u, v]): UV => [v, u]),
        x,
      );
      const dx = Math.min(x - x0, x1 - x) * 0.5,
        dy = Math.min(middle - y0, y1 - middle) * 0.5;
      if (dx <= 1e-7 || dy <= 1e-7) continue;
      best.out.push([x - dx, middle - dy, x + dx, middle + dy]);
    }
    remaining -= best.out.length - 1;
    for (const rect of best.out) tiles.push(patch(face, rect, eye, scale));
  }
  if (tiles.length > 240 && JSON.stringify(tiles).length > 60000) return;
  return { tiles, cols: target.width, rows: target.height };
}
