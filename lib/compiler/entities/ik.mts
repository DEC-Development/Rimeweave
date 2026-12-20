import { motion, type BoneMotion, type IKChain } from "../../../sdk/motion.mts";
import type { ModelBone } from "./visuals.mts";
import { visualFormula } from "./visual-condition.mts";

/** Analytic two-link IK in the limb's sagittal plane. The animation backend owns the clock. */
export function solveLimb(chain: IKChain, bones: Map<string, ModelBone>): BoneMotion[] {
  const { upper, lower, tip, forward, down, weight = 1, bend = "forward" } = chain;
  const fail = (reason: string): never => {
    throw Error(`IK ${upper}/${lower}/${tip}: ${reason}`);
  };
  if (bend !== "forward" && bend !== "backward") fail("invalid bend direction");
  if (typeof weight === "number" && (weight < 0 || weight > 1)) fail("weight must be in [0, 1]");
  function length(from: string, to: string) {
    const parent = bones.get(from) ?? fail("missing bone " + from);
    const child = bones.get(to) ?? fail("missing bone " + to);
    if (child.parent !== from) fail(to + " must be a direct child of " + from);
    const a = parent.pivot ?? [0, 0, 0],
      b = child.pivot ?? [0, 0, 0];
    if (
      parent.rotation?.some((value) => value !== 0) ||
      a[0] !== b[0] ||
      a[2] !== b[2] ||
      a[1] <= b[1]
    )
      fail("expected an unrotated downward limb with distinct pivots");
    return a[1] - b[1];
  }
  const a = length(upper, lower),
    b = length(lower, tip);
  const sign = bend === "forward" ? 1 : -1;
  const strength = visualFormula({ weight }, (v) => Math.max(0, Math.min(1, v.weight)));
  // Project unreachable targets onto the nearest reachable circle. Avoid division by zero at full fold.
  const radius = visualFormula({ forward, down, a, b }, (v) =>
    Math.min(v.a + v.b, Math.max(0.00001, Math.abs(v.a - v.b), Math.hypot(v.forward, v.down))),
  );
  const heading = visualFormula({ forward, down }, (v) =>
    v.forward === 0 && v.down === 0 ? 0 : Math.atan2(-v.forward, v.down),
  );
  const hip = visualFormula({ a, b, radius, heading, sign, strength }, (v) => {
    const cosine = (v.a * v.a + v.radius * v.radius - v.b * v.b) / (2 * v.a * v.radius);
    return (
      ((v.heading - v.sign * Math.acos(Math.max(-1, Math.min(1, cosine)))) * v.strength * 180) /
      Math.PI
    );
  });
  const knee = visualFormula({ a, b, radius, sign, strength }, (v) => {
    const cosine = (v.radius * v.radius - v.a * v.a - v.b * v.b) / (2 * v.a * v.b);
    return (v.sign * Math.acos(Math.max(-1, Math.min(1, cosine))) * v.strength * 180) / Math.PI;
  });
  const tracks = [motion.rotate(upper, hip, 0, 0), motion.rotate(lower, knee, 0, 0)];
  if (chain.keepLevel)
    tracks.push(
      motion.rotate(
        tip,
        visualFormula({ hip, knee }, (v) => -(v.hip + v.knee)),
        0,
        0,
      ),
    );
  return tracks;
}
