import { vec, type Vector3, type Dimension } from "./game.mts";
import { liveRig } from "./entity-model.mts";
import { solveChain, type ChainTarget, type JointChain } from "./kinematics.mts";
import type { Entity } from "./runtime.d.mts";
import type { VisualProperty } from "./visual-property.mts";

type Actor = Pick<Entity, "id" | "typeId" | "motion" | "dimension" | "visuals">;
type Patch = Map<VisualProperty<number>, number>;
const up = vec.of(0, 1, 0);
const mix = (a: Vector3, b: Vector3, t: number) => vec.add(a, vec.scale(vec.subtract(b, a), t));
const distanceXZ = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

function bind(actor: Actor, chain: JointChain) {
  const model = liveRig(actor);
  const joints = chain.bones.map((name) => {
    const bone = model.rig.bones.find((b) => b.name === name);
    if (!bone) throw Error("Missing IK joint: " + name);
    return bone;
  });
  let cached: { input: ChainTarget; pose: ReturnType<typeof solveChain> } | undefined;
  const lengths = joints.slice(1).map((joint, i) => joints[i].pivot[1] - joint.pivot[1]);
  function stage(input: ChainTarget, patch: Patch) {
    // A standing walker still checks terrain, but needs no new solve until the target changes.
    const pose =
      cached &&
      !cached.input.pole &&
      !input.pole &&
      cached.input.normal &&
      input.normal &&
      vec.distance(input.target, cached.input.target) < 1e-8 &&
      vec.distance(input.normal, cached.input.normal) < 1e-8
        ? cached.pose
        : solveChain(lengths, input);
    for (const [i, rotation] of pose.rotations.entries()) {
      const previous = model.rotations.get(chain.bones[i]);
      const rounded = rotation.map((v) => Math.round(v * 100) / 100);
      rounded.forEach((angle, j) => {
        if (previous?.[j] !== angle) patch.set(chain.channels[i][j], angle);
      });
    }
    cached = { input, pose };
    return pose;
  }
  function commit(patch: Patch) {
    chain.bones.forEach((bone, i) => {
      const old = model.rotations.get(bone);
      const value = chain.channels[i].map((key, j) => patch.get(key) ?? old?.[j] ?? 0);
      model.rotations.set(bone, [value[0], value[1], value[2]]);
    });
  }
  return { pivot: joints[0].pivot, lengths, stage, commit };
}

/** Bind once on load. Targets use the chain root's local axes in model pixels. */
export function bindChain(actor: Actor, chain: JointChain) {
  const bound = bind(actor, chain);
  return (target: ChainTarget) => {
    const patch: Patch = new Map();
    const result = bound.stage(target, patch);
    if (patch.size) actor.visuals.apply(patch);
    bound.commit(patch);
    return result;
  };
}

export interface WalkingOptions {
  left: JointChain;
  right: JointChain;
  /** All distances below are world blocks. */
  ankleHeight: number;
  footLength: number;
  /** Probe both sides of the sole for banking on cross slopes. */
  footWidth?: number;
  stride: number;
  lift: number;
  stepTicks: number;
  maxStep?: number;
}
interface Contact {
  position: Vector3;
  normal: Vector3;
}
interface Swing {
  from: Contact;
  to: Contact;
  age: number;
  duration: number;
  lift: number;
}
type Ground = Pick<Dimension, "raycastBlock">;
export function footContact(
  ground: Ground,
  at: Vector3,
  forward: Vector3,
  length: number,
  maxStep: number,
  width = 0,
): Contact | undefined {
  const cast = (p: Vector3) =>
    ground.raycastBlock(
      vec.add(p, vec.scale(up, maxStep + 0.05)),
      vec.of(0, -1, 0),
      2 * maxStep + 0.1,
    )?.position;
  const middle = cast(at);
  if (!middle) return;
  const toe = cast(vec.add(at, vec.scale(forward, length / 2))) ?? middle;
  const heel = cast(vec.subtract(at, vec.scale(forward, length / 2))) ?? middle;
  const slope = (toe.y - heel.y) / length;
  const side = vec.of(forward.z, 0, -forward.x);
  const outer = width ? (cast(vec.add(at, vec.scale(side, width / 2))) ?? middle) : middle;
  const inner = width ? (cast(vec.subtract(at, vec.scale(side, width / 2))) ?? middle) : middle;
  const bank = width ? (outer.y - inner.y) / width : 0;
  // A step is a discontinuity. Rest the sole on the higher edge instead of tilting through it.
  if (
    Math.hypot(slope, bank) > 0.75 ||
    Math.abs((outer.y + inner.y) / 2 - middle.y) > 0.08 ||
    Math.abs((toe.y + heel.y) / 2 - middle.y) > 0.08
  )
    return {
      position: vec.of(at.x, Math.max(middle.y, toe.y, heel.y, outer.y, inner.y), at.z),
      normal: up,
    };
  return {
    position: middle,
    normal: vec.normalize(
      vec.subtract(vec.subtract(up, vec.scale(forward, slope)), vec.scale(side, bank)),
    ),
  };
}

/** A biped with one world-space contact retained throughout every swing. Call once per game tick. */
export function walker(actor: Actor, options: WalkingOptions) {
  const { stride, lift, stepTicks, footLength, ankleHeight, maxStep = 1.15 } = options;
  if (
    ![
      stride,
      lift,
      stepTicks,
      footLength,
      options.footWidth ?? footLength,
      ankleHeight,
      maxStep,
    ].every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isInteger(stepTicks) ||
    stepTicks < 2
  )
    throw RangeError("Invalid gait dimensions");
  const legs = [bind(actor, options.left), bind(actor, options.right)];
  let last: Vector3 | undefined,
    realm: string | undefined,
    turn = 0,
    tick = 0;
  const planted: (Contact | undefined)[] = [];
  let swing: Swing | undefined;
  let previousYaw: number | undefined;
  let flight = 0,
    landing = 0;
  const offsets: Vector3[] = [];
  /** Offsets in blocks along the facing direction. Only swing targets move,
   * never the supporting foot or the hip used by the IK solver. */
  function update(stance?: { left: number; right: number }) {
    if (stance && (!Number.isFinite(stance.left) || !Number.isFinite(stance.right)))
      throw RangeError("Expected finite stance offsets");
    const body = actor.motion.pose();
    const { position } = body;
    const dimension = actor.dimension;
    const yaw = (body.yaw * Math.PI) / 180;
    const right = vec.of(Math.cos(yaw), 0, Math.sin(yaw)),
      forward = vec.of(-right.z, 0, right.x);
    const local = (v: Vector3) => vec.of(vec.dot(v, right), v.y, -vec.dot(v, forward));
    if (!last || realm !== dimension.id || vec.distance(position, last) > stride * 2) {
      planted.length = 0;
      swing = undefined;
      last = position;
      realm = dimension.id;
      previousYaw = yaw;
      offsets.length = 0;
      flight = landing = 0;
    }
    const angle = yaw - (previousYaw ?? yaw);
    const turnRate = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
    previousYaw = yaw;
    const delta = vec.subtract(position, last);
    last = position;
    const speed = Math.hypot(delta.x, delta.z);
    const homes = legs.map(({ pivot: [x, , z] }) =>
      vec.add(position, vec.subtract(vec.scale(right, x / 16), vec.scale(forward, z / 16))),
    );
    const contact = (p: Vector3) =>
      footContact(dimension, p, forward, footLength, maxStep, options.footWidth);
    const airborne = body.onGround === false;
    if (airborne) {
      if (!flight && swing) turn = swing.age < swing.duration / 2 ? turn : 1 - turn;
      flight++;
      landing = 0;
      swing = undefined;
      planted.length = 0;
    } else if (flight) {
      flight = 0;
      landing = 5;
    }
    // A locked support may not cross the other hip during a sharp change of heading.
    const crosses = (point: Vector3, i: number) => {
      const span = vec.dot(vec.subtract(homes[i], position), right);
      return Math.abs(span) > 0.01 && vec.dot(vec.subtract(point, position), right) / span < 0.35;
    };
    if (swing && (crosses(swing.to.position, turn) || crosses(swing.from.position, turn)))
      swing = undefined;
    if (!airborne)
      for (const [i, home] of homes.entries()) {
        if (planted[i] && crosses(planted[i]!.position, i)) planted[i] = undefined;
        if (!planted[i] || (tick % 5 === 0 && (!swing || turn !== i))) {
          const point = planted[i]?.position ?? home;
          planted[i] = contact(vec.of(point.x, position.y, point.z));
        }
      }
    tick++;
    const targets = stance ? homes.map((home, i) => vec.add(home, vec.scale(forward, i === 0 ? stance.left : stance.right))) : homes;
    const drift = targets.map((home, i) => (planted[i] ? distanceXZ(home, planted[i]!.position) : 0));
    if (!swing) {
      if (drift[1 - turn] > drift[turn] + (speed > 0.005 ? stride * 0.35 : 0)) turn = 1 - turn;
      const from = planted[turn];
      const turning = turnRate > 0.025;
      if (from && drift[turn] > (speed > 0.005 && !turning ? stride * 0.23 : 0.08)) {
        const duration = Math.min(
          stance ? Math.min(5, stepTicks) : stepTicks,
          turning ? Math.max(2, Math.floor(0.65 / turnRate)) : stepTicks,
          Math.max(2, Math.round(stride / (2 * Math.max(speed, 0.001)))),
        );
        const lead = vec.scale(
          vec.of(delta.x, 0, delta.z),
          Math.min(duration * 1.5, (stride * 0.8) / Math.max(0.001, speed)),
        );
        const to = contact(vec.add(targets[turn], lead)) ?? contact(targets[turn]) ?? contact(homes[turn]);
        if (to) {
          const mid = contact({ ...mix(from.position, to.position, 0.5), y: position.y });
          const rise =
            Math.max(mid?.position.y ?? to.position.y, from.position.y, to.position.y) -
            Math.min(from.position.y, to.position.y);
          const stepLift =
            lift * Math.min(1, 0.2 + distanceXZ(from.position, to.position) / stride);
          swing = { from, to, duration, age: 0, lift: stepLift + rise * 0.65 };
        }
      }
    }
    const patch: Patch = new Map();
    const feet = legs.map((leg, i) => {
      let foot = planted[i] ?? { position: homes[i], normal: up };
      const moving = !!swing && turn === i;
      if (swing && moving) {
        const t = ++swing.age / swing.duration,
          smooth = t * t * (3 - 2 * t);
        foot = {
          position: vec.add(
            mix(swing.from.position, swing.to.position, smooth),
            vec.scale(up, 4 * t * (1 - t) * swing.lift),
          ),
          normal: mix(swing.from.normal, swing.to.normal, smooth),
        };
      }
      if (airborne) {
        // In flight the knees follow the body, even while the floor is still within ray range.
        const lead = turn === i;
        const tuck = Math.max(0.12, Math.min(1, 0.68 + delta.y * 1.25));
        const target = vec.of(0, lift * tuck * (lead ? 1 : 0.48), lift * (lead ? -0.55 : 0.45));
        const offset = mix(offsets[i] ?? vec.of(0, 0, 0), target, 0.48);
        foot.position = vec.add(
          homes[i],
          vec.add(vec.scale(right, offset.x), vec.of(0, offset.y, 0)),
        );
        foot.position = vec.subtract(foot.position, vec.scale(forward, offset.z));
      }
      offsets[i] = local(vec.subtract(foot.position, homes[i]));
      const hip = vec.add(homes[i], vec.scale(up, leg.pivot[1] / 16));
      const ankle = vec.add(foot.position, vec.scale(up, ankleHeight));
      const pose = leg.stage(
        { target: vec.scale(local(vec.subtract(ankle, hip)), 16), normal: local(foot.normal) },
        patch,
      );
      return {
        ankle,
        airborne,
        compression: landing ? Math.sin((Math.PI * landing) / 6) : 0,
        forwardOffset: vec.dot(vec.subtract(ankle, hip), forward),
        planted: !!planted[i] && !moving && pose.error < 0.016,
        error: pose.error / 16,
      };
    });
    if (landing) landing--;
    if (patch.size) actor.visuals.apply(patch);
    for (const leg of legs) leg.commit(patch);
    if (swing && swing.age >= swing.duration) {
      planted[turn] = swing.to;
      turn = 1 - turn;
      swing = undefined;
    }
    return feet;
  }
  return { update };
}
