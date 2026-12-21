import { ai, defineEntity, motion, surface } from "@dec-development/rimeweave/entity";

import {
  bind,
  arc,
  drop,
  hammer,
  leap,
  slash,
  stagger,
  awaken,
  sweep,
  reverse,
  cleave,
} from "./moves.mts";
import { fights } from "./duel.mts";
const left = motion.chain("left_hip", "left_knee", "left_hock", "left_foot");
const right = motion.chain("right_hip", "right_knee", "right_hock", "right_foot");
const impact = surface.property("impact", 0, [0, 1]);
const balance = surface.property("balance", 0, [-1, 1]);

const march = motion.loop(
  motion.clip(
    20,
    motion.rotate("left_arm", (self) => 18 * balance(self), 0, 0),
    motion.rotate("right_arm", (self) => -18 * balance(self), 0, 0),
    motion.rotate("torso", 0, (self) => 6 * balance(self), 0),
    motion.move("torso", 0, (self) => -1.4 * Math.abs(balance(self)) - 3 * impact(self), 0),
  ),
);

const flare = { texture: "textures/entity/crescent", material: surface.glow() } as const;
const wake = [{ particle: "iron_strider:wake", locator: "tip", space: "world" }] as const;
const embers = [{ particle: "iron_strider:embers", locator: "head", space: "world" }] as const;
const rooted = { movement: 0, behaviors: [] };
export const strider = defineEntity({
  id: "warden",
  health: 320,
  knockbackResistance: 1,
  bossBar: {
    name: "铁步战将",
    range: 22,
    skin: { frame: "textures/ui/iron_strider/frame", fill: "textures/ui/iron_strider/ember" },
  },
  size: { width: 2.2, height: 5.9 },
  movement: 0.22,
  behaviors: [
    ai.nearestTarget(1, { targets: ["player"], mustSee: true }),
    ai.moveTowardsTarget(2, { distance: 16 }),
    ai.lookAtPlayer(3, { distance: 14 }),
  ],
  client: {
    geometry: "geometry.iron_strider",
    texture: "textures/entity/warden",
    spawnEgg: { base: "#213348", spots: "#FFB349" },
    properties: [balance, impact],
    ik: [left, right],
    hitboxes: [...left.bones, ...right.bones],
    locators: {
      tip: { bone: "sword", offset: [0, 0, -99] },
      head: { bone: "hammer", offset: [0, 0, -33] },
    },
    render: {
      material: surface.cutout(),
      layers: [
        {
          texture: "textures/entity/filament",
          bones: ["sword"],
          material: surface.glow(),
          when: (self) => self.health <= 160,
        },
      ],
      visibility: {
        hammer: (self) => self.health > 160,
        sword: (self) => self.health <= 160,
      },
    },
    clips: { bind, march, hammer, leap, slash, stagger, awaken, sweep, reverse, cleave },
  },
  actions: {
    idle: { play: "march" },
    hammer: {
      ...rooted,
      play: "hammer",
      attachments: embers,
      duration: 40,
      timeline: [{ tick: 28, run: (self) => fights.get(self.id)?.resolve("hammer") }],
    },
    leap: {
      ...rooted,
      play: "leap",
      attachments: embers,
      duration: 42,
      timeline: [
        { tick: 10, run: (self) => fights.get(self.id)?.launch() },
        { tick: 29, run: (self) => fights.get(self.id)?.resolve("leap") },
      ],
    },
    sweep: {
      ...rooted,
      play: "sweep",
      attachments: embers,
      duration: 36,
      timeline: [{ tick: 22, run: (self) => fights.get(self.id)?.resolve("sweep") }],
    },
    bind: { ...rooted, play: "bind", duration: 36 },
    stagger: { ...rooted, play: "stagger", duration: 36 },
    awaken: {
      ...rooted,
      play: "awaken",
      duration: 36,
      attachments: wake,
      timeline: [{ tick: 15, effect: { particle: "iron_strider:parry", locator: "tip" } }],
    },
    slash: {
      ...rooted,
      play: "slash",
      duration: 32,
      timeline: [{ tick: 19, run: (self) => fights.get(self.id)?.resolve("slash") }],
      layers: [{ ...flare, bones: arc }],
      attachments: wake,
    },
    reverse: {
      ...rooted,
      play: "reverse",
      duration: 28,
      timeline: [{ tick: 14, run: (self) => fights.get(self.id)?.resolve("reverse") }],
      layers: [{ ...flare, bones: arc }],
      attachments: wake,
    },
    cleave: {
      ...rooted,
      play: "cleave",
      duration: 44,
      timeline: [{ tick: 31, run: (self) => fights.get(self.id)?.resolve("cleave") }],
      layers: [{ ...flare, bones: drop }],
      attachments: wake,
    },
  },
  on: {
    load(self, resources) {
      const gait = motion.walker(self, {
        left,
        right,
        ankleHeight: 5 / 16,
        footLength: 1,
        footWidth: 0.9,
        stride: 1.9,
        lift: 0.55,
        stepTicks: 9,
      });
      let last = 0,
        lastImpact = 0;
      resources.interval(() => {
        if (!self.isAlive) return;
        const state = self.state;
        const stance =
          state === "slash"
            ? { left: -0.34, right: 0.66 }
            : state === "reverse"
              ? { left: 0.68, right: -0.38 }
              : state === "cleave"
                ? { left: -0.48, right: 0.82 }
                : undefined;
        const [a, b] = gait.update(stance);
        const shift = Math.round((a.forwardOffset - b.forwardOffset) * 40) / 40;
        const next = Math.max(-1, Math.min(1, shift));
        if (next !== last || lastImpact !== a.compression) {
          self.visuals.apply(
            new Map([
              [balance, next],
              [impact, a.compression],
            ]),
          );
          lastImpact = a.compression;
          last = next;
        }
      }, 1);
    },
  },
});
