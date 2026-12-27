import type { EntityPlan } from "../../../../sdk/entity-plan.mts";

// Bedrock's numeric expressions represent all integers through 2^24 exactly.
// Each fragment copies a contiguous run of bits between a logical value and a native word.
export interface Fragment {
  name: string;
  shift: number;
  bits: number;
  source: number;
}
export interface Layout {
  fields: Record<string, Fragment[]>;
  defaults: Record<string, number>;
}

export function propertyLayout(namespace: string, entity: EntityPlan): Layout {
  const fields: Layout["fields"] = Object.create(null);
  const defaults: Layout["defaults"] = Object.create(null);
  const chains = entity.client?.clips?.rw_ik?.drivenChains ?? [];
  for (const bones of chains)
    for (const bone of bones) {
      // X and Y can change independently. Z occupies the upper byte of both words.
      const key = "ik_" + bone;
      const a = namespace + ":rw_pose_" + bone + "_a";
      const b = namespace + ":rw_pose_" + bone + "_b";
      fields[key + "_x"] = [{ name: a, shift: 0, bits: 16, source: 0 }];
      fields[key + "_y"] = [{ name: b, shift: 0, bits: 16, source: 0 }];
      fields[key + "_z"] = [
        { name: a, shift: 16, bits: 8, source: 0 },
        { name: b, shift: 16, bits: 8, source: 8 },
      ];
      defaults[a] = 18000 + (18000 & 255) * 65536;
      defaults[b] = 18000 + (18000 >> 8) * 65536;
    }
  const flags = (entity.client?.properties ?? []).filter((p) => typeof p.initial === "boolean");
  for (let i = 0; i + 1 < flags.length; i += 24) {
    const group = flags.slice(i, i + 24);
    const name = namespace + ":rw_flags_" + i / 24;
    defaults[name] = 0;
    group.forEach(({ key, initial }, shift) => {
      fields[key] = [{ name, shift, bits: 1, source: 0 }];
      if (initial) defaults[name] += 2 ** shift;
    });
  }
  return { fields, defaults };
}

export function propertyExpression(namespace: string, entity: EntityPlan, key: string) {
  const parts = propertyLayout(namespace, entity).fields[key];
  if (!parts) return "query.property('" + namespace + ":rw_view_" + key + "')";
  const values = parts.map(({ name, shift, bits, source }) => {
    const word = "query.property('" + name + "')";
    const shifted = shift ? "math.floor(" + word + "/" + 2 ** shift + ")" : word;
    const field = shift + bits === 24 ? shifted : "math.mod(" + shifted + "," + 2 ** bits + ")";
    return source ? field + "*" + 2 ** source : field;
  });
  return parts[0].bits === 1 ? values[0] : "((" + values.join("+") + "-18000)/100)";
}
