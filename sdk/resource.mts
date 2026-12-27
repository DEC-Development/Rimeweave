export type { GameObject, ObjectKind } from "./object.mts";

/** The brand keeps local resources of different kinds distinct. */
declare const kind: unique symbol;
export type Resource<K extends string> = { readonly id: string; readonly [kind]: K };
export type ItemRef = Resource<"item" | "block">;
export type BlockRef = Resource<"block">;
export type EntityRef = Resource<"entity" | "projectile">;
export type ProjectileRef = Resource<"projectile">;

type Vanilla = typeof import("./vanilla.mts");
type Values<T> = T[keyof T];
export type VanillaItem = Values<Vanilla["vanillaItems"]>;
export type VanillaEntity = Values<Vanilla["vanillaEntities"]>;
export type VanillaBlock = Values<Vanilla["vanillaBlocks"]>;
export type ItemType = ItemRef | VanillaItem;
export type EntityType = EntityRef | VanillaEntity;
export type BlockType = BlockRef | VanillaBlock;
export type ResourceType = ItemType | BlockType | EntityType;
export type ResourceSnapshot = { readonly typeId: string };

/** Forward references for mutually dependent declarations. The compiler checks each binding. */
function reference<K extends string>() {
  return <const Id extends string>(id: Id) => ({ id }) as Resource<K> & { readonly id: Id };
}
/** A dependency item is resolved in its owning pack, never registered locally. */
export function itemRef<const Id extends string>(id: Id, namespace?: string) {
  return reference<"item">()(namespace ? `${namespace}:${id}` : id);
}
export const blockRef = reference<"block">();
export const entityRef = reference<"entity">();
export const projectileRef = reference<"projectile">();
