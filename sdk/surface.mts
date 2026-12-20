import { visualProperty } from "./visual-property.mts";
import type { EntityMaterial, VisualNumber } from "./entity-visuals.mts";

type SurfaceEffect = EntityMaterial;

/** Compose portable render effects. The backends choose their native shader and render state. */
export const surface = {
  /** A viewer-specific animation or material input. Numeric values default to [0, 1]. */
  property: visualProperty,
  material(...effects: readonly SurfaceEffect[]): EntityMaterial {
    let material: EntityMaterial = {};
    for (const effect of effects) {
      material = {
        ...material,
        ...effect,
        ...(effect.uv ? { uv: { ...material.uv, ...effect.uv } } : {}),
      };
    }
    return material;
  },
  opaque(): SurfaceEffect {
    return { blend: "opaque", depthWrite: true };
  },
  cutout(): SurfaceEffect {
    return { blend: "cutout", depthWrite: true };
  },
  translucent(): SurfaceEffect {
    return { blend: "translucent", depthWrite: false };
  },
  additive(): SurfaceEffect {
    return { blend: "additive", depthWrite: false };
  },
  glow(): SurfaceEffect {
    return { blend: "additive", emissive: true, depthWrite: false };
  },
  unlit(): SurfaceEffect {
    return { emissive: true };
  },
  frontFaces(): SurfaceEffect {
    return { cull: true };
  },
  doubleSided(): SurfaceEffect {
    return { cull: false };
  },
  depthWrite(enabled: boolean): SurfaceEffect {
    return { depthWrite: enabled };
  },
  depthTest(mode: "lessEqual" | "always"): SurfaceEffect {
    return mode === "always" ? { depthTest: mode, depthWrite: false } : { depthTest: mode };
  },
  color(
    red: VisualNumber,
    green: VisualNumber,
    blue: VisualNumber,
    alpha: VisualNumber = 1,
  ): SurfaceEffect {
    return { tint: [red, green, blue, alpha] };
  },
  offsetTexture(u: VisualNumber, v: VisualNumber): SurfaceEffect {
    return { uv: { offset: [u, v] } };
  },
  scaleTexture(u: VisualNumber, v: VisualNumber): SurfaceEffect {
    return { uv: { scale: [u, v] } };
  },
};
