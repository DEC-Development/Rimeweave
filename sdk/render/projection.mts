import type { FaceMaterial } from "./target.mts";

type Plane = readonly [number, number, number];
interface ProjectedVertex {
  x: number;
  y: number;
  u: number;
  v: number;
  z: number;
}
export interface Projection {
  u: Plane;
  v: Plane;
  q: Plane;
}
export interface ProjectedFace extends Projection {
  material: FaceMaterial;
}

// After perspective division u/z, v/z and 1/z are affine in screen space.
// Retain those planes until presentation, including for single-pixel slivers.
export function projection(
  a: ProjectedVertex,
  b: ProjectedVertex,
  c: ProjectedVertex,
  area: number,
): Projection {
  function plane(key: "u" | "v" | "z"): Plane {
    const da = a[key] - c[key],
      db = b[key] - c[key];
    const x = ((b.y - c.y) * da + (c.y - a.y) * db) / area;
    const y = ((c.x - b.x) * da + (a.x - c.x) * db) / area;
    return [x, y, c[key] - x * c.x - y * c.y];
  }
  return { u: plane("u"), v: plane("v"), q: plane("z") };
}

// Compose screen → normalized target → source pixels → block UV.
// This avoids quantizing a second time when a target is displayed on a mesh.
export function compose(
  source: ProjectedFace,
  through: Projection,
  width: number,
  height: number,
): ProjectedFace {
  function plane([x, y, k]: Plane): Plane {
    const term = (i: number) => x * width * through.u[i] + y * height * through.v[i] + k * through.q[i];
    return [term(0), term(1), term(2)];
  }
  return { material: source.material, u: plane(source.u), v: plane(source.v), q: plane(source.q) };
}

export function evaluate(p: Plane, x: number, y: number) {
  return p[0] * x + p[1] * y + p[2];
}
