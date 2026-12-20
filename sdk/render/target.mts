import type { PortalFrame } from "./portal.mts";
import type { Skin } from "./skins.mts";
import type { ProjectedFace } from "./projection.mts";

/** Packed RGB (0xRRGGBB). A negative texel is a cutout. */
export const transparent = -1;

/** Source faces survive depth testing so the client can sample its own resource pack. */
export interface BlockFace {
  readonly block: string;
  readonly face: number;
}
export interface SkinFace {
  readonly skin: Skin;
  readonly face: number;
  /** Normalized region in the client skin atlas. */
  readonly bounds: readonly [number, number, number, number];
}
export type FaceMaterial = BlockFace | SkinFace;
interface Layer {
  faces: (ProjectedFace | undefined)[];
}
export const portals = new WeakMap<RenderTarget, PortalFrame>();
export const layers = new WeakMap<RenderTarget, Layer>();
export function materialLayer(target: RenderTarget) {
  let layer = layers.get(target);
  if (!layer) {
    layer = { faces: new Array(target.pixels.length) };
    layers.set(target, layer);
  }
  return layer;
}

export class RenderTarget {
  readonly width: number;
  readonly height: number;
  #pixels: Int32Array;
  #depth: Float32Array;

  constructor(width: number, height: number) {
    if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096) || width * height > 4194304)
      throw RangeError("Invalid render target dimensions");
    this.width = width;
    this.height = height;
    this.#pixels = new Int32Array(width * height);
    this.#depth = new Float32Array(width * height);
    this.clear();
  }

  get pixels() {
    if (!this.#pixels.length) throw Error("Render target disposed");
    return this.#pixels;
  }

  get depth() {
    if (!this.#depth.length) throw Error("Render target disposed");
    return this.#depth;
  }

  clear(color = transparent) {
    portals.delete(this);
    layers.get(this)?.faces.fill(undefined);
    this.pixels.fill(color);
    this.depth.fill(Infinity);
  }

  pixel(x: number, y: number) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= this.width || y >= this.height)
      throw RangeError("Pixel outside render target");
    return this.pixels[y * this.width + x];
  }

  dispose() {
    portals.delete(this);
    layers.delete(this);
    this.#pixels = new Int32Array(0);
    this.#depth = new Float32Array(0);
  }
}
