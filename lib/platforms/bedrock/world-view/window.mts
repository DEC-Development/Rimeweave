// The aperture is sampled by a 24 × 24 discovery grid. Coordinates
// are local: z=0 at the front of the sampled volume, positive z into the scene.
const N = 24;
// Depth uses 11 bits at 1/64 block. Keep the client projection in sync.
export const windowDepth = 24;
// A negative sample is pending. Stop the ray until the nearer voxel is known.
export type Reader = (x: number, y: number, z: number) => number;
export interface WindowMaterials {
  top: Record<number, number>;
  bottom: Record<number, number>;
  sky: number;
  rim: number;
  cutout: Set<number>;
  plants: Set<number>;
}

// Advance to the next voxel boundary, not a fixed number of samples per block.
function trace(
  materials: WindowMaterials,
  record: (tile: number, axis: number, x: number, y: number, z: number) => void,
  read: Reader,
  u: number,
  v: number,
  dx: number,
  dy: number,
) {
  let x = Math.floor(u),
    y = Math.floor(v),
    z = 0;
  const sx = dx < 0 ? -1 : 1,
    sy = dy < 0 ? -1 : 1;
  const tx = dx === 0 ? Infinity : Math.abs(1 / dx),
    ty = dy === 0 ? Infinity : Math.abs(1 / dy);
  let a = dx === 0 ? Infinity : (dx > 0 ? x + 1 - u : u - x) * tx;
  let b = dy === 0 ? Infinity : (dy > 0 ? y + 1 - v : v - y) * ty;
  let face = 0; // front, X side, top, underside
  while (z < windowDepth && x >= -27 && x < 30 && y >= -5 && y < 10) {
    const tile = read(x, y, z);
    if (tile < 0) return z;
    if (tile) {
      const { top, bottom } = materials;
      const texture = face < 2 ? tile : ((face === 2 ? top : bottom)[tile] ?? tile);
      // Preserve the actual plane, including its voxel origin, when merging.
      // Adjacent cutouts share an interior boundary. Keep the exterior shell.
      if (
        !materials.cutout.has(tile) ||
        (face === 0
          ? z === 0 || read(x, y, z - 1) !== tile
          : face === 1
            ? read(x - sx, y, z) !== tile
            : read(x, y - sy, z) !== tile)
      )
        record(texture, materials.plants.has(tile) ? 4 : face, x, y, z);
      if (!materials.cutout.has(tile) && !materials.plants.has(tile)) return z + 1;
    }
    const t = Math.min(z + 1, a, b);
    if (t === a) {
      x += sx;
      a += tx;
      face = 1;
    }
    if (t === b) {
      y += sy;
      b += ty;
      face = dy < 0 ? 2 : 3;
    }
    if (t === z + 1) {
      z++;
      face = 0;
    }
  }
  return z;
}

// Rays only discover faces. Geometry and UVs stay in block space, so the GPU
// projects the shared edges of a trunk and its foot at full screen resolution.
type Face = {
  axis: number;
  tile: number;
  plane: number;
  u: number;
  v: number;
  w: number;
  h: number;
};
function merge(faces: Face[], horizontal: boolean) {
  const a = horizontal ? "u" : "v",
    b = horizontal ? "v" : "u",
    w = horizontal ? "w" : "h",
    h = horizontal ? "h" : "w";
  faces.sort(
    (p, q) =>
      p.axis - q.axis ||
      p.plane - q.plane ||
      p.tile - q.tile ||
      p[b] - q[b] ||
      p[h] - q[h] ||
      p[a] - q[a],
  );
  const out: Face[] = [];
  for (const p of faces) {
    const q = out.at(-1);
    if (
      q &&
      p.axis === q.axis &&
      p.tile === q.tile &&
      p.plane === q.plane &&
      p[b] === q[b] &&
      p[h] === q[h] &&
      p[a] === q[a] + q[w]
    )
      q[w] += p[w];
    else out.push(p);
  }
  return out;
}
export function projectWindow(
  materials: WindowMaterials,
  read: Reader,
  eyeX: number,
  eyeY: number,
  d: number,
  width = 3,
  height = 3,
  capacity = 60,
) {
  const { top, bottom, sky } = materials;
  const seen = new Map<number, Face>();
  const plants: Face[] = [];
  let far = 0,
    groundFar = 0;
  const record = (tile: number, axis: number, x: number, y: number, z: number) => {
    const id = axis + 5 * (x + 27 + 57 * (y + 5 + 15 * z));
    if (seen.has(id)) return;
    const plane = axis === 0 ? z : axis === 1 ? x + Number(eyeX > x) : y + Number(axis === 2);
    const f = { axis, tile, plane, u: axis === 1 ? z : x, v: axis >= 2 ? z : y, w: 1, h: 1 };
    seen.set(id, f);
    if (axis === 4) plants.push({ ...f, axis: 0, plane: z + 0.5, v: y });
  };
  // Keep central rays dense in angular space even when the eye approaches the pane.
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = ((i + 0.5) * width) / N,
        v = ((j + 0.5) * height) / N;
      const reached = trace(materials, record, read, u, v, (u - eyeX) / d, (v - eyeY) / d);
      far = Math.max(far, reached);
      if (v <= eyeY) groundFar = Math.max(groundFar, reached);
    }
  // A near-horizontal ray bounds the last visible ground row even when
  // the pixel grid jumps from the foreground to the sky.
  if (eyeY > 0 && eyeY < height)
    for (let i = 0; i < N; i++) {
      const u = ((i + 0.5) * width) / N;
      groundFar = Math.max(groundFar, trace(materials, record, read, u, eyeY, (u - eyeX) / d, 0));
    }
  far = Math.max(far, groundFar);
  if (d < 1.5)
    for (let j = -7; j <= 7; j++)
      for (let i = -9; i <= 9; i++) {
        const u = eyeX + (i * d) / 10,
          v = eyeY + (j * d) / 10;
        if (u > 0 && u < width && v > 0 && v < height) {
          const reached = trace(materials, record, read, u, v, i / 10, j / 10);
          far = Math.max(far, reached);
          if (j <= 0) groundFar = Math.max(groundFar, reached);
        }
      }
  const left = (eye: number, z: number) => 0.03 - ((eye - 0.03) * z) / d,
    right = (eye: number, z: number, size = width) => size - 0.03 + ((size - 0.03 - eye) * z) / d;
  // A grazing surface may be narrower than the gap between rays. Grow each
  // hit into matching neighbours, checking material and the exposed side.
  far = Math.min(windowDepth, far + 1);
  groundFar = Math.min(far, groundFar + 2);
  const expanded = [...seen.values()].filter((f) => f.axis !== 4);
  for (const f of expanded) {
    const { axis, plane, tile } = f;
    if (axis === 2 && plane === 0) continue;
    for (const [du, dv] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const u = f.u + du,
        v = f.v + dv;
      const x = axis === 1 ? plane - Number(eyeX > plane) : u,
        y = axis >= 2 ? plane - Number(axis === 2) : v,
        z = axis === 0 ? plane : axis === 1 ? u : v;
      if (x < -27 || x >= 30 || y < -5 || y >= 10 || z < 0 || z >= windowDepth) continue;
      if (
        x + 1 < Math.min(left(eyeX, z), left(eyeX, z + 1)) ||
        x > Math.max(right(eyeX, z), right(eyeX, z + 1)) ||
        y + 1 < Math.min(left(eyeY, z), left(eyeY, z + 1)) ||
        y > Math.max(right(eyeY, z, height), right(eyeY, z + 1, height))
      )
        continue;
      const id = axis + 5 * (x + 27 + 57 * (y + 5 + 15 * z));
      if (seen.has(id)) continue;
      const n = read(x, y, z);
      if ((axis === 2 ? (top[n] ?? n) : axis === 3 ? (bottom[n] ?? n) : n) !== tile) continue;
      if (
        axis === 0
          ? z > 0 && read(x, y, z - 1)
          : axis === 1
            ? read(x + (eyeX > plane ? 1 : -1), y, z)
            : read(x, y + (axis === 2 ? 1 : -1), z)
      )
        continue;
      const next = { ...f, u, v };
      seen.set(id, next);
      expanded.push(next);
    }
  }

  // A distant ground row can fall between rays. Fill each visible row from
  // actual support blocks, keeping material transitions and holes intact.
  let floorTile = 0;
  if (eyeY > 0 && expanded.some((f) => f.axis === 2 && f.plane === 0)) {
    const rows: Face[] = [];
    let flat = groundFar === windowDepth;
    for (let z = 0; z < groundFar; z++) {
      const l = Math.max(-27, Math.floor(Math.min(left(eyeX, z), left(eyeX, z + 1))));
      const r = Math.min(30, Math.ceil(Math.max(right(eyeX, z), right(eyeX, z + 1))));
      for (let x = l; x < r; x++) {
        const n = read(x, -1, z);
        if (n <= 0 || materials.plants.has(n)) {
          flat = false;
          continue;
        }
        const tile = top[n] ?? n;
        if (!floorTile) floorTile = tile;
        if (tile !== floorTile) flat = false;
        const last = rows.at(-1);
        if (last && last.v === z && last.tile === tile && last.u + last.w === x) last.w++;
        else rows.push({ axis: 2, tile, plane: 0, u: x, v: z, w: 1, h: 1 });
      }
    }
    if (!flat) floorTile = 0;
    for (let i = expanded.length - 1; i >= 0; i--)
      if (expanded[i].axis === 2 && expanded[i].plane === 0) expanded.splice(i, 1);
    if (!flat) expanded.push(...rows);
  }
  const faces = merge(merge(expanded, true), false);
  faces.push(...plants);
  const out: number[] = [];
  function emit(
    axis: number,
    tile: number,
    plane: number,
    a: number,
    b: number,
    c: number,
    e: number,
  ) {
    const lo = (x: number) => Math.round(Math.max(-32, x) * 32),
      hi = (x: number) => Math.round(Math.min(31, x) * 32);
    const u = lo(a),
      v = lo(b),
      w = hi(c) - u,
      h = hi(e) - v;
    if (w <= 0 || h <= 0) return;
    const x = axis === 1 ? plane * 64 : u * 2 + w,
      y = axis >= 2 ? plane * 64 : v * 2 + h,
      z = axis === 0 ? plane * 64 : axis === 1 ? u * 2 + w : v * 2 + h;
    out.push(x + 2048 + (y + 2048) * 4096, z + 2048 * (axis + 4 * tile), w * 2 + h * 8192);
  }
  // Narrow aperture reveal covers quantisation at clipped edges.
  if (materials.rim) {
    const rim = 0.1875;
    for (const x of [0, width - rim]) emit(0, materials.rim, 0, x, 0, x + rim, height);
    for (const y of [0, height - rim]) emit(0, materials.rim, 0, rim, y, width - rim, y + rim);
  }
  // Sky uses aperture coordinates. Its animation places it behind all strips.
  emit(0, sky, 0, 0, 0, width, height);
  // Only the silhouette needs subdivision. Interior faces share exact vertices.
  faces.sort((a, b) => a.axis - b.axis || a.plane - b.plane || b.w * b.h - a.w * a.h);
  const slopes: Face[] = [];
  for (const f of faces) {
    const { axis, tile, plane, u, v, w, h } = f;
    if (axis === 0) {
      if (
        materials.plants.has(tile) &&
        (u < left(eyeX, plane - 0.5) ||
          u + 1 > right(eyeX, plane - 0.5) ||
          v < left(eyeY, plane - 0.5) ||
          v + 1 > right(eyeY, plane - 0.5, height))
      )
        continue;
      emit(
        axis,
        tile,
        plane,
        Math.max(u, left(eyeX, plane)),
        Math.max(v, left(eyeY, plane)),
        Math.min(u + w, right(eyeX, plane)),
        Math.min(v + h, right(eyeY, plane, height)),
      );
      continue;
    }
    const side = axis === 1,
      eye = side ? eyeX : eyeY;
    let z = side ? u : v,
      end = Math.min(far, z + (side ? w : h));
    // Intersect the fixed coordinate with both side planes of the aperture.
    const edge = (side ? width : height) - 0.03;
    for (const [a, b] of [
      [0.03 - plane, eye - 0.03],
      [plane - edge, edge - eye],
    ]) {
      if (b > 0) z = Math.max(z, (a * d) / b);
      else if (b < 0) end = Math.min(end, (a * d) / b);
      else if (a > 0) end = z;
    }
    if (end > z) slopes.push({ ...f, ...(side ? { u: z, w: end - z } : { v: z, h: end - z }) });
  }
  // Give the ground and nearby silhouettes priority over distant cutouts.
  slopes.sort(
    (a, b) =>
      Number(b.axis === 2 && b.plane === 0) - Number(a.axis === 2 && a.plane === 0) ||
      (a.axis === 1 ? a.u : a.v) - (b.axis === 1 ? b.u : b.v),
  );
  const start = out.length;
  const limit = capacity * 3;
  for (const step of [0.11, 0.18, 0.28, 0.32, 0.45, 1, 12]) {
    out.length = start;
    for (const { axis, tile, plane, u, v, w, h } of slopes) {
      if (out.length > limit) break;
      const side = axis === 1,
        eye = side ? eyeY : eyeX,
        span = side ? height : width,
        a = side ? v : u,
        b = a + (side ? h : w),
        end = side ? u + w : v + h;
      let z = side ? u : v;
      while (z < end) {
        const inside =
          a >= Math.max(left(eye, z), left(eye, end)) &&
          b <= Math.min(right(eye, z, span), right(eye, end, span));
        // Subdivide only the edge that crosses the frame. A distant tree
        // entirely inside the aperture needs just one plane.
        const ground = axis === 2 && plane === 0;
        const stride = ground ? Math.min(step, 0.115 + Math.max(0, step - 0.25) * 0.45) : step;
        const motion = Math.max(
          a < Math.max(left(eye, z), left(eye, end)) ? Math.abs(eye - 0.03) : 0,
          b > Math.min(right(eye, z, span), right(eye, end, span))
            ? Math.abs(span - 0.03 - eye)
            : 0,
        );
        const next = inside ? end : Math.min(end, z + (stride * (d + z)) / Math.max(motion, 0.001));
        // Split the clipping error between the two ends, bounded by the rim.
        const mid = (z + next) / 2;
        const l = Math.max(
            a,
            left(eye, mid),
            left(eye, z) - 0.021 * (1 + z / d),
            left(eye, next) - 0.021 * (1 + next / d),
          ),
          r = Math.min(
            b,
            right(eye, mid, span),
            right(eye, z, span) + 0.021 * (1 + z / d),
            right(eye, next, span) + 0.021 * (1 + next / d),
          );
        if (side) emit(axis, tile, plane, z, l, next, r);
        else emit(axis, tile, plane, l, z, r, next);
        z = next;
      }
    }
    if (out.length <= limit - (floorTile ? 96 : 0)) break;
  }
  if (floorTile) {
    // xy=1 is outside the sampled volume. The client reconstructs logarithmic
    // strips from the index and count so motion needs no per-strip updates.
    const count = Math.min(44, Math.max(1, capacity - out.length / 3));
    out.length = Math.min(out.length, limit - count * 3);
    for (let i = 0; i < count; i++) out.push(1, i + 2048 * (2 + 4 * floorTile), count);
  }
  return out.slice(0, limit);
}

// Reserve exact matches first, then reuse slots with the same material and depth.
export function stableWindowSlots(frame: number[], previous: number[]) {
  const result: number[] = [];
  const pending: number[] = [];
  for (let i = 0; i < frame.length; i += 3) {
    let j = 0;
    for (; j < previous.length; j += 3)
      if (
        !result[j + 1] &&
        previous[j + 1] === frame[i + 1] &&
        previous[j] === frame[i] &&
        previous[j + 2] === frame[i + 2]
      )
        break;
    if (j >= previous.length) pending.push(i);
    else {
      result[j] = frame[i];
      result[j + 1] = frame[i + 1];
      result[j + 2] = frame[i + 2];
    }
  }
  let free = 0;
  for (const i of pending) {
    let j = 0;
    for (; j < previous.length; j += 3)
      if (!result[j + 1] && previous[j + 1] === frame[i + 1]) break;
    if (j >= previous.length) {
      while (result[free + 1]) free += 3;
      j = free;
    }
    result[j] = frame[i];
    result[j + 1] = frame[i + 1];
    result[j + 2] = frame[i + 2];
  }
  return result;
}
