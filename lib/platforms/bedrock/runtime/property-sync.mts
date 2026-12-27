import type { Fragment, Layout } from "../entities/property-layout.mts";

interface Actor {
  id: string;
  typeId: string;
  getProperty(name: string): unknown;
  setProperty(name: string, value: number): void;
}
interface Viewer {
  id: string;
  setPropertyOverrideForEntity(actor: Actor, name: string, value: number | boolean): void;
  removePropertyOverrideForEntity(actor: Actor, name: string): void;
}
type Override = { viewer: Viewer; mask: number; bits: number };
type Word = { value: number; overrides?: Map<string, Override> };

function encode(parts: Fragment[], value: number | boolean) {
  return parts[0].bits === 1 ? Number(value) : Math.round(Number(value) * 100) + 18000;
}
function mask(part: Fragment) {
  return ((1 << part.bits) - 1) << part.shift;
}
function insert(word: number, part: Fragment, value: number) {
  return (word & ~mask(part)) | (((value >> part.source) << part.shift) & mask(part));
}

export function createPropertySync(namespace: string, layouts: Record<string, Layout>) {
  // Native reads lag until the next tick. Retain the last successful write so
  // successive partial patches cannot restore stale axes in the same tick.
  const actors = new Map<string, Map<string, Word>>();
  const prefix = namespace + ":rw_view_";
  function read(actor: Actor, name: string, initial: number) {
    let words = actors.get(actor.id);
    if (!words) actors.set(actor.id, (words = new Map()));
    let word = words.get(name);
    if (!word) {
      const saved = actor.getProperty(name);
      words.set(name, (word = { value: typeof saved === "number" ? saved : initial }));
    }
    return word;
  }
  return {
    remove(id: string) {
      actors.delete(id);
    },
    leave(id: string) {
      for (const words of actors.values())
        for (const word of words.values()) word.overrides?.delete(id);
    },
    apply(actor: Actor, patch: Record<string, number>) {
      const layout = layouts[actor.typeId];
      if (!layout) {
        for (const key in patch) actor.setProperty(prefix + key, patch[key]);
        return;
      }
      const pending = new Map<string, number>();
      for (const key in patch) {
        const parts = Object.hasOwn(layout.fields, key) ? layout.fields[key] : undefined;
        if (!parts) {
          actor.setProperty(prefix + key, patch[key]);
          continue;
        }
        const encoded = encode(parts, patch[key]);
        for (const part of parts) {
          const current =
            pending.get(part.name) ?? read(actor, part.name, layout.defaults[part.name]).value;
          pending.set(part.name, insert(current, part, encoded));
        }
      }
      for (const [name, value] of pending) {
        const word = actors.get(actor.id)!.get(name)!;
        const changed = word.value ^ value;
        if (!changed) continue;
        actor.setProperty(name, value);
        word.value = value;
        if (word.overrides)
          for (const { viewer, mask, bits } of word.overrides.values()) {
            if (changed & ~mask)
              viewer.setPropertyOverrideForEntity(actor, name, (value & ~mask) | bits);
          }
      }
    },
    override(actor: Actor, viewer: Viewer, key: string, value: number | boolean | null) {
      const layout = layouts[actor.typeId];
      const parts = layout && Object.hasOwn(layout.fields, key) ? layout.fields[key] : undefined;
      if (!parts) {
        if (value === null) viewer.removePropertyOverrideForEntity(actor, prefix + key);
        else viewer.setPropertyOverrideForEntity(actor, prefix + key, value);
        return;
      }
      for (const part of parts) {
        const word = read(actor, part.name, layout.defaults[part.name]);
        const overrides = (word.overrides ??= new Map());
        const old = overrides.get(viewer.id);
        const keep = (old?.mask ?? 0) & ~mask(part);
        const next = value === null ? keep : keep | mask(part);
        const bits = insert(old?.bits ?? 0, part, value === null ? 0 : encode(parts, value));
        if (old?.mask === next && old.bits === bits) continue;
        if (!next) {
          if (old) viewer.removePropertyOverrideForEntity(actor, part.name);
          overrides.delete(viewer.id);
        } else {
          viewer.setPropertyOverrideForEntity(actor, part.name, (word.value & ~next) | bits);
          overrides.set(viewer.id, { viewer, mask: next, bits });
        }
      }
    },
  };
}
