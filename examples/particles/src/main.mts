import { events, particles, world } from "@dec-development/rimeweave/runtime";
import { defineTimeline } from "@dec-development/rimeweave/timeline";
import type { ParticleId, ParticleLocation } from "@dec-development/rimeweave/runtime";
import { snowBurst, setWind } from "./particles.mts";

const fountain = "particles_demo:snow_fountain" satisfies ParticleId;
const center = { dimension: "overworld", x: 0, y: 80, z: 0 } satisfies ParticleLocation;
particles.setLimits({ maxParticles: 250, maxEmittersPerTick: 4 });
const show = defineTimeline(200, [
  { tick: 100, value: "burst" },
  { tick: 200, value: "burst" },
  { tick: 200, value: "fountain" },
] as const).player();
show.play();

events.system.tick.subscribe(({ tick }) => {
  for (const { value } of show.advance(1)) {
    if (value === "burst") {
      setWind(1 + Math.sin(tick / 100) * 0.5);
      particles.spawn(snowBurst, center, { scale: 1.4, count: 80 });
      world.getDimension(center.dimension).playSound(
        { java: "minecraft:block.note_block.harp", bedrock: "note.harp" },
        center, { volume: 0.5, pitch: 2 ** (7 / 12) },
      );
    } else {
      particles.spawn(fountain, { ...center, x: 3 });
    }
  }
  if (show.finished) show.play();
});
