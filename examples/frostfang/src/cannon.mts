import {
  system,
  vec,
  world,
  type Dimension,
  type Entity,
  type Player,
  type Vector3,
} from "@dec-development/rimeweave/runtime";
import { impact, tracer } from "./effects.mts";

const reloadTicks = 40;
const recoilTicks = 6;
const muzzleSpeed = 2.6; // 格 / tick
const gravity = vec.of(0, -0.035, 0);
const maxFlightTicks = 40;
const blastRadius = 4;
const explosion = { bedrock: "random.explode", java: "minecraft:entity.generic.explode" };

// 由模型换算，16 像素对应一格。
const gunHeight = 28 / 16;
const barrelLength = 56 / 16;

export class Cannon {
  ticksLeft = 0;

  get ready() {
    return this.ticksLeft === 0;
  }

  get recoil() {
    const elapsed = reloadTicks - this.ticksLeft;
    return Math.max(0, 1 - elapsed / recoilTicks);
  }

  reload() {
    if (!this.ready) this.ticksLeft--;
  }

  fire(hull: Entity, driver: Player, direction: Vector3) {
    if (!this.ready) return;
    this.ticksLeft = reloadTicks;

    const origin = vec.add(hull.position, vec.of(0, gunHeight, 0));
    hull.dimension.playSound(explosion, origin, { pitch: 0.65, volume: 1.6 });

    // 发射后只保留这一炮的方向和归属，转动炮塔不会改变在途炮弹。
    const shot = { dimension: hull.dimension, hullId: hull.id, driverId: driver.id };
    launch(shot, origin, direction);
  }
}

interface Shot {
  dimension: Dimension;
  hullId: string;
  driverId: string;
}

function launch(shot: Shot, origin: Vector3, direction: Vector3) {
  let position = origin;
  let velocity = vec.scale(direction, muzzleSpeed);
  let age = 0;

  // 先扫过炮管，再逐刻扫过飞行路径，防止炮口穿墙或高速越过目标。
  function advance(displacement: Vector3) {
    const hit = firstHit(shot, position, displacement);
    if (hit) {
      detonate(shot, hit.position, hit.entity);
      return false;
    }

    position = vec.add(position, displacement);
    world.spawnParticle(tracer.id, { ...position, dimension: shot.dimension.id });
    return true;
  }

  if (!advance(vec.scale(direction, barrelLength))) return;

  const timer = system.runInterval(() => {
    try {
      if (++age > maxFlightTicks || !advance(velocity)) return system.clearRun(timer);
      velocity = vec.add(velocity, gravity);
    } catch (error) {
      system.clearRun(timer);
      throw error;
    }
  }, 1);
}

function isCrewOrHull(shot: Shot, entity: Entity) {
  return entity.id === shot.driverId || entity.id === shot.hullId;
}

function firstHit(shot: Shot, start: Vector3, displacement: Vector3) {
  const distance = vec.length(displacement);
  const direction = vec.normalize(displacement);
  const wall = shot.dimension.raycastBlock(start, direction, distance);
  const targets = shot.dimension.raycastEntities(start, direction, distance);

  // 射线结果按距离升序排列。墙和实体同距时，墙挡住炮弹。
  const target = targets.find((hit) => !isCrewOrHull(shot, hit.entity));
  if (target && (!wall || target.distance < wall.distance)) return target;
  if (wall) return { position: wall.position, entity: undefined };
}

function detonate(shot: Shot, center: Vector3, directHit?: Entity) {
  const { dimension } = shot;
  world.spawnParticle(impact.id, { ...center, dimension: dimension.id });
  dimension.playSound(explosion, center, { pitch: 1, volume: 1.2 });

  // 大型实体的中心可能在爆炸范围外。直接命中单独结算，避免再吃一次溅射。
  const source = world.getPlayer(shot.driverId);
  function damage(target: Entity, amount: number) {
    if (amount <= 0 || !target.isAlive || target.health === undefined) return;
    target.damage(amount, { cause: "explosion", source });
  }

  if (directHit) damage(directHit, 36);
  for (const target of dimension.getEntities({ location: center, radius: blastRadius })) {
    if (target.id === directHit?.id || isCrewOrHull(shot, target)) continue;
    const falloff = 1 - vec.distance(center, target.position) / blastRadius;
    damage(target, 20 * falloff);
  }
}
