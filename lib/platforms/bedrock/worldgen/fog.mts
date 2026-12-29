import type { Fog } from "../../../../sdk/worldgen.mts";

function distance({ start, end, color, relativeToRenderDistance }: Fog["air"]) {
  return { fog_start: start, fog_end: end, fog_color: color, render_distance_type: relativeToRenderDistance ? "render" : "fixed" };
}

export function bedrockFog(namespace: string, fog: Fog) {
  const water = fog.water;
  const fade = water?.transition;
  return JSON.stringify({
    format_version: "1.16.100",
    "minecraft:fog_settings": {
      description: { identifier: namespace + ":" + fog.id },
      distance: {
        air: distance(fog.air),
        weather: fog.weather && distance(fog.weather),
        water: water && {
          ...distance(water),
          transition_fog: fade && {
            init_fog: distance({ start: 0, end: fade.initialDistance, color: water.color }),
            min_percent: fade.initialFraction, mid_seconds: fade.halfwaySeconds,
            mid_percent: fade.halfwayFraction, max_seconds: fade.durationSeconds,
          },
        },
      },
    },
  });
}
