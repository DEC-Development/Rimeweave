import type { Entity, Player, Vector3 } from "@dec-development/rimeweave/runtime";

import { guard, deflect } from "./guard.mts";

export const skills = {
  hammer: { impact: 28, radius: 4, damage: 12 },
  leap: { impact: 29, radius: 5, damage: 15 },
  sweep: { impact: 22, radius: 4.6, damage: 9 },
  slash: { impact: 19, radius: 7, damage: 9 },
  reverse: { impact: 14, radius: 7, damage: 8 },
  cleave: { impact: 31, radius: 8, damage: 16 },
};
type Skill = keyof typeof skills;
const isArc = (skill: Skill) => skill === "sweep" || skill === "slash" || skill === "reverse";
const blade = (skill: Skill) => skill === "slash" || skill === "reverse" || skill === "cleave";
const opening: Skill[] = ["hammer", "sweep", "leap"];
const finalPhase: Skill[] = ["slash", "reverse", "cleave"];
type Tool = "breaker" | "sabre";
type Burst = (at: Vector3, type: "warning" | "impact" | "parry") => void;
export const distance = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const fights = new Map<string, Duel>();

export class Grip {
  ticks = 0;
  private grace = 0;
  update(held: boolean, sneaking: boolean) {
    if (!held) {
      this.ticks = this.grace = 0;
      return;
    }
    if (sneaking) {
      this.ticks = Math.min(12, this.ticks + 1);
      this.grace = 16;
    } else if (--this.grace <= 0) this.ticks = 0;
  }
  spend() {
    if (this.ticks < 12) return false;
    this.ticks = this.grace = 0;
    return true;
  }
}

function floor(self: Entity, at: Vector3) {
  return (
    self.dimension.raycastBlock({ ...at, y: at.y + 2 }, { x: 0, y: -1, z: 0 }, 5)?.position ?? at
  );
}
function clear(self: Entity, player: Player) {
  const a = self.eyePosition,
    b = player.eyePosition;
  return !self.dimension.raycastBlock(
    a,
    { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z },
    distance(a, b),
  );
}
function fracture(self: Entity, at: Vector3) {
  // Only the sacrificial arena tiles may be broken.
  for (let x = -1; x <= 1; x++)
    for (let z = -1; z <= 1; z++) {
      const p = { x: Math.floor(at.x) + x, y: Math.floor(at.y - 0.05), z: Math.floor(at.z) + z };
      if (self.dimension.getBlock(p)?.typeId === "iron_strider:fault")
        self.dimension.setBlock(p, "minecraft:air");
    }
}

export class Duel {
  readonly boss: Entity;
  readonly burst: Burst;
  private guards = new Set<string>();
  private players: Player[] = [];
  private cooldown = 20;
  private combo = 0;
  private advanceDistance = 0;
  private advancing = false;
  private skill?: Skill;
  private center?: Vector3;
  private aim = { x: 0, z: 1 };
  private age = 0;
  private wasActive = false;
  private boundary: Vector3[] = [];
  second = false;
  constructor(boss: Entity, burst: Burst) {
    this.boss = boss;
    this.burst = burst;
  }

  get warning() {
    if (this.boss.state === "bind") return "格挡成功 · 反击！";
    if (this.boss.state === "stagger") return "破势 · 反击！";
    if (this.boss.state === "awaken") return "拔剑 · 换刀";
    if (!this.skill) return this.second ? "近身迎刀" : "潜行蓄锤";
    if (this.skill === "leap") return "跃击 · 离开红圈";
    if (this.skill === "cleave") return "纵劈 · 向侧面闪避";
    if (this.canClash()) return blade(this.skill) ? "拼刀！点按潜行" : "拼锤！攻击";
    return {
      slash: "横斩 · 准备",
      reverse: "回斩 · 准备",
      hammer: "重砸 · 蓄力",
      sweep: "扫锤 · 蓄力",
    }[this.skill];
  }
  get progress() {
    return this.skill ? Math.min(1, this.age / skills[this.skill].impact) : 0;
  }
  private canClash() {
    if (
      !this.skill ||
      this.skill === "leap" ||
      this.skill === "cleave" ||
      this.boss.state !== this.skill
    )
      return false;
    const remaining = skills[this.skill].impact - this.age;
    return remaining > 0 && remaining <= (blade(this.skill) ? 6 : 9);
  }
  clash(player: Player, tool: Tool, grip?: Grip) {
    if (!this.canClash() || !this.players.some((p) => p.id === player.id)) return false;
    if (
      !this.skill ||
      (blade(this.skill) ? tool !== "sabre" : tool !== "breaker" || grip?.ticks !== 12)
    )
      return false;
    if (tool === "sabre") {
      if (this.guards.has(player.id)) return false;
      player.playAnimation(guard);
      this.guards.add(player.id);
      return true;
    }
    if (!this.boss.actions?.start("stagger", { interrupt: true })) return false;
    if (tool === "breaker") grip!.spend();
    this.skill = undefined;
    this.cooldown = 12;
    this.contact(player);
    player.playAnimation(deflect);
    player.actionBar("§b破势！§f 立刻反击");
    this.boss.damage(14, { source: player, cause: "magic" });
    return true;
  }
  private contact(player: Player) {
    const eye = player.eyePosition;
    const dx = this.boss.position.x - eye.x,
      dz = this.boss.position.z - eye.z;
    const reach = Math.min(1, 0.85 / (Math.hypot(dx, dz) || 1));
    this.burst({ x: eye.x + dx * reach, y: eye.y - 0.23, z: eye.z + dz * reach }, "parry");
  }

  private parried() {
    for (const player of this.players) {
      if (
        !this.guards.has(player.id) ||
        !player.isAlive ||
        player.dimension.id !== this.boss.dimension.id ||
        player.equipment.get("mainhand")?.typeId !== "iron_strider:sabre"
      )
        continue;
      const dx = player.position.x - this.boss.position.x;
      const dz = player.position.z - this.boss.position.z;
      const range = Math.hypot(dx, dz);
      const view = player.viewDirection;
      if (
        range > skills.slash.radius ||
        dx * this.aim.x + dz * this.aim.z < 0 ||
        Math.abs(player.position.y - this.boss.position.y) > 2.5 ||
        -(dx * view.x + dz * view.z) < range * 0.5 ||
        !clear(this.boss, player)
      )
        continue;
      if (!this.boss.actions?.start("bind", { interrupt: true })) return false;
      this.cooldown = 12;
      player.playAnimation(deflect);
      this.contact(player);
      player.actionBar("§b格挡成功！§f 立刻反击");
      this.boss.damage(14, { source: player, cause: "magic" });
      return true;
    }
    return false;
  }

  // Drive the actual body through native collision. Finish the step before
  // drawing the trail so the wrist stays planted through the contact frames.
  private advance(skill: Skill) {
    if (!this.advanceDistance || !this.center) return;
    const end = skill === "slash" ? 14 : skill === "reverse" ? 10 : 23;
    const duration = skill === "reverse" ? 6 : 9;
    const t = (this.age - end + duration) / duration;
    if (t <= 0 || t > 1) return;
    const self = this.boss;
    const pose = self.motion.pose();
    if (pose.onGround === false) {
      this.advanceDistance = 0;
      return;
    }
    const at = pose.position;
    const { x, z } = this.aim;
    const traveled = (at.x - this.center.x) * x + (at.z - this.center.z) * z;
    const remaining = this.advanceDistance - traveled;
    let speed = Math.min(
      0.31,
      remaining,
      (2 * this.advanceDistance * Math.sin(Math.PI * t) ** 2) / duration,
    );
    if (t === 1 || speed < 0.001 || !this.canStep(at, speed)) speed = 0;
    if (speed || this.advancing) {
      const velocity = self.velocity;
      const along = x * velocity.x + z * velocity.z;
      const change = speed - along;
      self.applyImpulse({ x: x * change, y: 0, z: z * change });
    }
    this.advancing = speed > 0;
    if (!this.advancing) this.advanceDistance = 0;
  }

  private canStep(at: Vector3, speed: number) {
    const { dimension } = this.boss;
    const { x, z } = this.aim;
    for (const side of [-0.85, 0, 0.85]) {
      const origin = { x: at.x - side * z, y: at.y + 0.5, z: at.z + side * x };
      if (dimension.raycastBlock(origin, { x, y: 0, z }, 1.1 + speed)) return false;
      const front = {
        x: origin.x + x * (speed + 0.65),
        y: origin.y,
        z: origin.z + z * (speed + 0.65),
      };
      if (!dimension.raycastBlock(front, { x: 0, y: -1, z: 0 }, 1.15)) return false;
    }
    return true;
  }

  tick(players: Player[]) {
    const self = this.boss;
    this.players = players;
    if (!self.actions) return;
    if (!this.second && (self.health ?? 320) <= 160) {
      this.second = true;
      this.combo = 0;
      this.skill = undefined;
      this.cooldown = 8;
      self.actions.start("awaken", { interrupt: true });
      this.burst(self.eyePosition, "parry");
      return;
    }
    if (this.skill && this.center) {
      if (self.state !== this.skill) {
        if (this.wasActive || ++this.age > 5) this.skill = undefined;
        return;
      }
      this.wasActive = true;
      this.age++;
      if (blade(this.skill)) {
        this.advance(this.skill);
        if (this.age % 5 === 1) this.boundary = this.ring(self.position, this.skill);
      }
      if (this.age % 5 === 1) for (const point of this.boundary) this.burst(point, "warning");
      return;
    }
    if (self.state !== "idle" || --this.cooldown > 0) return;
    const target = players.find((p) => distance(self.position, p.position) <= 12 && clear(self, p));
    if (!target) return;
    const start = self.position,
      goal = target.position;
    const range = distance(start, goal);
    const sequence = this.second ? finalPhase : opening;
    const skill: Skill =
      !this.second && range > 4.6 ? "leap" : sequence[this.combo % sequence.length];
    if (range > (skill === "leap" ? 8 : skill === "hammer" ? 4.6 : skills[skill].radius)) return;
    const length = Math.hypot(goal.x - start.x, goal.z - start.z) || 1;
    this.aim = { x: (goal.x - start.x) / length, z: (goal.z - start.z) / length };
    self.lookAt(target.eyePosition);
    if (!self.actions.start(skill)) return;
    this.center =
      skill === "leap"
        ? floor(self, goal)
        : skill !== "hammer"
          ? start
          : floor(self, { x: start.x + this.aim.x * 2, y: start.y, z: start.z + this.aim.z * 2 });
    this.advanceDistance = blade(skill)
      ? Math.max(0, Math.min(length - 3.5, skill === "reverse" ? 0.85 : 1.35))
      : 0;
    this.advancing = false;
    this.guards.clear();
    this.skill = skill;
    this.boundary = this.ring(this.center, skill);
    this.wasActive = false;
    this.age = 0;
    this.combo++;
    this.cooldown = skill === "slash" ? 1 : this.second ? 8 : 15;
  }
  private ring(center: Vector3, skill: Skill) {
    const points: Vector3[] = [];
    const yaw = Math.atan2(this.aim.z, this.aim.x);
    const width = isArc(skill) ? Math.PI : Math.PI * 2;
    for (let i = 0; i < 20; i++) {
      const angle = yaw + width * (i / 20 - 0.5),
        r = skills[skill].radius;
      const along = (Math.floor(i / 2) * r) / 9,
        across = i % 2 ? 1.35 : -1.35;
      const p = floor(
        this.boss,
        skill === "cleave"
          ? {
              x: center.x + this.aim.x * along - this.aim.z * across,
              y: center.y,
              z: center.z + this.aim.z * along + this.aim.x * across,
            }
          : { x: center.x + Math.cos(angle) * r, y: center.y, z: center.z + Math.sin(angle) * r },
      );
      points.push({ ...p, y: p.y + 0.14 });
    }
    return points;
  }
  launch() {
    if (this.skill !== "leap" || !this.center) return;
    const p = this.boss.position;
    this.boss.applyImpulse({
      x: (this.center.x - p.x) * 0.105,
      y: 0.76,
      z: (this.center.z - p.z) * 0.105,
    });
  }
  resolve(skill: Skill) {
    if (this.skill !== skill || !this.center) return;
    const self = this.boss,
      center = blade(skill) ? self.position : this.center;
    this.skill = undefined;
    if ((skill === "slash" || skill === "reverse") && this.parried()) return;
    const { radius, damage } = skills[skill];
    if (skill === "leap" && distance(self.position, center) > 3) return;
    if (skill === "cleave") {
      for (let i = 1; i <= radius; i++) {
        const at = floor(self, {
          x: center.x + this.aim.x * i,
          y: center.y,
          z: center.z + this.aim.z * i,
        });
        if (i % 2 === 0) this.burst({ ...at, y: at.y + 0.28 }, "parry");
        if (i === 3 || i === 6) fracture(self, at);
      }
    } else {
      this.burst({ ...center, y: center.y + 0.4 }, blade(skill) ? "parry" : "impact");
      if (skill === "hammer" || skill === "leap") fracture(self, center);
    }
    for (const player of this.players) {
      if (!player.isAlive || player.dimension.id !== self.dimension.id) continue;
      const p = player.position,
        dx = p.x - center.x,
        dz = p.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius || Math.abs(p.y - center.y) > 2.5 || !clear(self, player)) continue;
      if ((isArc(skill) || skill === "cleave") && dx * this.aim.x + dz * this.aim.z < 0) continue;
      if (skill === "cleave" && Math.abs(dx * this.aim.z - dz * this.aim.x) > 1.35) continue;
      if (
        player.damage(damage, { cause: "melee", source: self }) &&
        player.isAlive &&
        !blade(skill)
      )
        player.applyImpulse({
          x: (0.65 * dx) / (d || 1),
          y: isArc(skill) ? 0.18 : 0.5,
          z: (0.65 * dz) / (d || 1),
        });
    }
  }
}
