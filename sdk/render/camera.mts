import { vec, type Vector3 } from "../game.mts";
import { axes, cross, unit, type Mesh, type Surface, type Vertex } from "./geometry.mts";
import { projection, compose, type ProjectedFace, type Projection } from "./projection.mts";
import { beginQuad, type PortalFrame } from "./portal.mts";
import {
  portals,
  layers,
  materialLayer,
  type FaceMaterial,
  transparent,
  type RenderTarget,
} from "./target.mts";

export interface CameraOptions {
  position: Vector3;
  forward: Vector3;
  up?: Vector3;
  /** Vertical field of view in degrees. */
  fov?: number;
  near?: number;
  far?: number;
}
export interface RenderPass {
  target: RenderTarget;
  scene: Iterable<Mesh>;
  /** Use false to preserve the previous pass and its depth buffer. */
  clear?: number | false;
}
interface Point extends Vector3 {
  u: number;
  v: number;
}
interface Frustum {
  left: number;
  top: number;
  width: number;
  height: number;
}

function clip(input: Point[], z: number, near: boolean) {
  const output: Point[] = [];
  let a = input[input.length - 1];
  for (const b of input) {
    const inside = near ? b.z >= z : b.z <= z;
    if ((near ? a.z >= z : a.z <= z) !== inside) {
      const t = (z - a.z) / (b.z - a.z);
      output.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z,
        u: a.u + (b.u - a.u) * t,
        v: a.v + (b.v - a.v) * t,
      });
    }
    if (inside) output.push(b);
    a = b;
  }
  return output;
}

function triangle(
  target: RenderTarget,
  a: Point,
  b: Point,
  c: Point,
  rgb: number,
  faces: Map<FaceMaterial | ProjectedFace, ProjectedFace> | undefined,
  portal?: PortalFrame,
  texture?: RenderTarget,
  material?: FaceMaterial,
) {
  const { width, height, pixels, depth } = target;
  const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) - 0.5));
  const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - 0.5));
  const x1 = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x) - 0.5));
  const y1 = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y) - 0.5));
  if (x0 > x1 || y0 > y1) return;
  const area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (Math.abs(area) < 1e-9) return;
  const texels = texture?.pixels;
  const source = texture && layers.get(texture);
  const layer = source || material ? materialLayer(target) : layers.get(target);
  let mapping: Projection | undefined;
  let native: ProjectedFace | undefined;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - c.x,
        dy = y + 0.5 - c.y;
      const i = ((b.y - c.y) * dx + (c.x - b.x) * dy) / area;
      const j = ((c.y - a.y) * dx + (a.x - c.x) * dy) / area;
      const k = 1 - i - j;
      if (Math.min(i, j, k) < -1e-8) continue;
      // Projected z, u and v are 1/z, u/z and v/z.
      const z = 1 / (i * a.z + j * b.z + k * c.z),
        index = y * width + x;
      if (z >= depth[index]) continue;
      let color = rgb;
      let face: ProjectedFace | undefined;
      if (texture && texels) {
        const u = (i * a.u + j * b.u + k * c.u) * z,
          v = (i * a.v + j * b.v + k * c.v) * z;
        const tx = Math.max(0, Math.min(texture.width - 1, Math.floor(u * texture.width)));
        const ty = Math.max(0, Math.min(texture.height - 1, Math.floor(v * texture.height)));
        const address = ty * texture.width + tx;
        color = texels[address];
        const sourceFace = source?.faces[address];
        if (sourceFace && faces) {
          face = faces.get(sourceFace);
          if (!face) {
            mapping ??= projection(a, b, c, area);
            face = compose(sourceFace, mapping, texture.width, texture.height);
            faces.set(sourceFace, face);
          }
        }
      } else if (material && faces) {
        native ??= faces.get(material);
        if (!native) {
          native = { material, ...projection(a, b, c, area) };
          faces.set(material, native);
        }
        face = native;
      }
      if (color === transparent) continue;
      if (layer) layer.faces[index] = face;
      if (portal) portal.owners[index] = portal.current;
      pixels[index] = color;
      depth[index] = z;
    }
  }
}

export class Camera {
  position: Vector3;
  forward: Vector3;
  up: Vector3;
  fov: number;
  near: number;
  far: number;
  #window?: Frustum;

  constructor(options: CameraOptions, window?: Frustum) {
    this.position = options.position;
    this.forward = options.forward;
    this.up = options.up ?? vec.of(0, 1, 0);
    this.fov = options.fov ?? 70;
    this.near = options.near ?? 0.05;
    this.far = options.far ?? 256;
    this.#window = window;
  }

  render({ target, scene, clear = transparent }: RenderPass) {
    const { near, far, position, fov } = this;
    if (
      ![near, far, fov, position.x, position.y, position.z].every(Number.isFinite) ||
      near <= 0 ||
      far <= near ||
      fov <= 0 ||
      fov >= 180
    )
      throw RangeError("Invalid camera frustum");
    const forward = unit(this.forward),
      right = unit(cross(forward, this.up)),
      up = cross(right, forward);
    const h = 2 * Math.tan((fov * Math.PI) / 360),
      w = (h * target.width) / target.height;
    const view = this.#window ?? { left: -w / 2, top: h / 2, width: w, height: h };
    function project(p: Point): Point {
      const inv = 1 / p.z;
      return {
        x: ((p.x * inv - view.left) * target.width) / view.width,
        y: ((view.top - p.y * inv) * target.height) / view.height,
        z: inv,
        u: p.u * inv,
        v: p.v * inv,
      };
    }
    const portal: PortalFrame | undefined =
      this.#window && clear !== false
        ? { view, near, far, background: clear, owners: new Array(target.pixels.length), unsupported: false }
        : undefined;
    if (!portal) portals.delete(target);
    let first = true;
    for (const mesh of scene) {
      if (mesh.texture === target) throw Error("Cannot sample the active render target");
      if (first && clear !== false) target.clear(clear);
      first = false;
      const pitch = ((mesh.rotation?.x ?? 0) * Math.PI) / 180,
        roll = ((mesh.rotation?.z ?? 0) * Math.PI) / 180;
      const cp = Math.cos(pitch),
        sp = Math.sin(pitch),
        cr = Math.cos(roll),
        sr = Math.sin(roll);
      const angle = (((mesh.yaw ?? 0) + (mesh.rotation?.y ?? 0)) * Math.PI) / 180,
        cos = Math.cos(angle),
        sin = Math.sin(angle);
      const offset = vec.subtract(mesh.position ?? vec.of(0, 0, 0), position);
      const points = mesh.vertices.map((p: Vertex) => {
        const x = p.x * cos + p.z * sin,
          depth = p.z * cos - p.x * sin;
        const y = p.y * cp - depth * sp,
          z = p.y * sp + depth * cp;
        const d = vec.of(offset.x + x * cr - y * sr, offset.y + x * sr + y * cr, offset.z + z);
        return { x: vec.dot(d, right), y: vec.dot(d, up), z: vec.dot(d, forward), u: p.u ?? 0, v: p.v ?? 0 };
      });
      // Both triangles of a native quad share one mapping. A second instance
      // of the same mesh has a different projection, even when faces touch.
      const faces =
        mesh.materials || (mesh.texture && layers.has(mesh.texture))
          ? new Map<FaceMaterial | ProjectedFace, ProjectedFace>()
          : undefined;
      const indices = mesh.indices;
      for (let i = 0; i < indices.length; i += 3) {
        if (portal) beginQuad(portal, mesh, points, i);
        const a = points[indices[i]],
          b = points[indices[i + 1]],
          c = points[indices[i + 2]];
        if (!a || !b || !c) throw RangeError("Invalid mesh triangle");
        const min = Math.min(a.z, b.z, c.z),
          max = Math.max(a.z, b.z, c.z);
        if (max < near || min > far) continue;
        let polygon = [a, b, c];
        if (min < near) polygon = clip(polygon, near, true);
        if (max > far) polygon = clip(polygon, far, false);
        const projected = polygon.map(project);
        for (let j = 2; j < projected.length; j++)
          triangle(
            target,
            projected[0],
            projected[j - 1],
            projected[j],
            mesh.colors?.[i / 3] ?? mesh.color ?? 0xffffff,
            faces,
            portal,
            mesh.texture,
            mesh.materials?.[i / 3],
          );
      }
    }
    if (first && clear !== false) target.clear(clear);
    if (portal) portals.set(target, portal);
    return target;
  }
}

/** Map a viewer through two upright openings, clipping everything behind the exit. */
export function portalCamera(eye: Vector3, entrance: Surface, exit: Pick<Surface, "center" | "normal">) {
  const { front, right } = axes(entrance);
  const delta = vec.subtract(eye, entrance.center),
    d = vec.dot(delta, front);
  if (d <= 0.001) return undefined;
  const { width, height } = entrance;
  const forward = axes({ ...exit, width, height }).front;
  const horizontal = vec.dot(delta, right);
  const offset = vec.add(vec.scale(cross(forward, vec.of(0, 1, 0)), horizontal), vec.of(0, delta.y, 0));
  const position = vec.subtract(vec.add(exit.center, offset), vec.scale(forward, d));
  return new Camera(
    { position, forward, near: d, far: d + 256 },
    {
      left: (-width / 2 - horizontal) / d,
      top: (height / 2 - delta.y) / d,
      width: width / d,
      height: height / d,
    },
  );
}
