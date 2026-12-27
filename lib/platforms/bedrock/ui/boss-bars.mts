import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { Files } from "../../../build/artifacts.mts";
import { registerContainerUiFile } from "../storage/container-ui.mts";

const collection = (binding_name: string, binding_name_override = binding_name) => ({
  binding_type: "collection",
  binding_collection_name: "boss_bars",
  binding_name,
  binding_name_override,
});

const visible = (condition: string) => [
  collection("#bossName"),
  { binding_type: "view", source_property_name: condition, target_property_name: "#visible" },
];

/** Keep vanilla grid sizing, name and row visibility. Only swap the meter for named bosses. */
export function bedrockBossBars(id: string, entities: EntityPlan[], files: Files, rp: string) {
  const matches: string[] = [];
  const meters = [];
  for (const { id: entity, bossBar } of entities) {
    if (!bossBar?.skin) continue;
    for (const texture of [bossBar.skin.frame, bossBar.skin.fill])
      if (!files[rp + "/" + texture + ".png"]) throw Error("Missing boss bar texture: " + texture);
    const match = `(#bossName = '${bossBar.name}')`;
    if (matches.includes(match)) throw Error("Duplicate boss bar skin name: " + bossBar.name);
    matches.push(match);
    meters.push({
      ["rw_" + entity]: {
        type: "panel", size: [182, 12], offset: [0, 9],
        anchor_from: "top_middle", anchor_to: "top_middle",
        bindings: visible(match),
        controls: [
          { frame: { type: "image", texture: bossBar.skin.frame, size: ["100%", "100%"] } },
          { health: {
            type: "image", texture: bossBar.skin.fill, size: [162, 4], layer: 1,
            clip_direction: "left", clip_pixelperfect: false, fill: true,
            bindings: [collection("#progress_percentage", "#clip_ratio")],
          } },
        ],
      },
    });
  }
  if (!meters.length) return;
  const path = "ui/rw_" + id + "_boss.json";
  registerContainerUiFile(files, rp, path);
  const anyMatch = matches.reduce((a, b) => `(${a} or ${b})`);
  files[rp + "/" + path] = JSON.stringify({
    namespace: "hud",
    boss_health_panel: {
      type: "panel", size: [182, 20], anchor_from: "top_middle", anchor_to: "top_middle",
      $progress_bar_collection: "boss_bars",
      bindings: [collection("#bar_visible", "#visible")],
      controls: [
        { "boss_name@boss_name_panel": {} },
        { vanilla: {
          type: "panel", bindings: visible(`(not ${anyMatch})`),
          controls: [{ "progress_bar_for_collections@common.progress_bar_for_collections": { offset: [0, 10] } }],
        } },
        ...meters,
      ],
    },
  }, null, 2);
}
