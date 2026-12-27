import type { ExplosionProfile } from "../../../../sdk/item.mts";

/** Level.ExplosionInteraction.NONE keeps terrain intact but still damages nearby entities. */
export function explosionSource(blast?: ExplosionProfile) {
  if (!blast) return "";
  if (!Number.isFinite(blast.power) || blast.power < 0 || blast.power > 128)
    throw Error("Invalid explosion power");
  if (!blast.power) return "";
  const interaction = blast.breaksBlocks === false ? "NONE" : blast.mobGriefing ? "MOB" : "TNT";
  return `level().explode(this,getX(),getY(),getZ(),${blast.power}f,${!!blast.fire},net.minecraft.world.level.Level.ExplosionInteraction.${interaction});`;
}
