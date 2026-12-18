import { events, particles } from "@dec-development/rimeweave/runtime";
import type { ParticleId, ParticleLocation } from "@dec-development/rimeweave/runtime";
import { snowBurst, setWind } from "./particles.mts";

const fountain = "particles_demo:snow_fountain" satisfies ParticleId;
const center = { dimension: "overworld", x: 0, y: 80, z: 0 } satisfies ParticleLocation;

events.system.tick.subscribe(({ tick }) => {
  if (tick % 100 === 0) {
    setWind(1 + Math.sin(tick / 100) * 0.5);
    particles.spawn(snowBurst, center, { scale: 1.4, count: 80 });
  }
  if (tick % 200 === 0) particles.spawn(fountain, { ...center, x: 3 });
});
