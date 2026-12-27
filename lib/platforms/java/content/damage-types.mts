import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { DamageTypeDefinition } from "../../../../sdk/combat.mts";

export function javaDamageTypes(c: Config, types: readonly DamageTypeDefinition[], files: Files) {
  const tags = new Map<string, string[]>();
  const langPath = `assets/${c.id}/lang/en_us.json`,
    lang: Record<string, string> = files[langPath] ? JSON.parse(String(files[langPath])) : {};
  for (const type of types) {
    files[`data/${c.id}/damage_type/${type.id}.json`] = JSON.stringify(
      { message_id: c.id + "." + type.id, scaling: "never", exhaustion: 0.1 },
      null,
      2,
    );
    const tag = (
      {
        fire: "is_fire",
        fall: "is_fall",
        explosion: "is_explosion",
        projectile: "is_projectile",
      } as Record<string, string>
    )[type.cause ?? ""];
    if (tag) {
      const values = tags.get("minecraft:" + tag) ?? [];
      values.push(c.id + ":" + type.id);
      tags.set("minecraft:" + tag, values);
    }
    lang[`death.attack.${c.id}.${type.id}`] =
      "%1$s was defeated by " + type.id.replaceAll("_", " ");
    lang[`death.attack.${c.id}.${type.id}.player`] = "%1$s was defeated by %2$s";
    if (type.cause === "magic" || type.cause === "fall") {
      const key = "minecraft:bypasses_armor",
        values = tags.get(key) ?? [];
      values.push(c.id + ":" + type.id);
      tags.set(key, values);
    }
    const native = "rimeweave:" + (type.cause ?? "generic"),
      values = tags.get(native) ?? [];
    values.push(c.id + ":" + type.id);
    tags.set(native, values);
  }
  if (types.length) files[langPath] = JSON.stringify(lang, null, 2);
  for (const [key, values] of tags) {
    const [namespace, tag] = key.split(":");
    files[`data/${namespace}/tags/damage_type/${tag}.json`] = JSON.stringify(
      { replace: false, values },
      null,
      2,
    );
  }
}
