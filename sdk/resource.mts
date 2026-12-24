/** Only registration results can stand in for a local game resource. */
declare const kind: unique symbol;
export type Resource<K extends string> = { readonly id: string; readonly [kind]: K };
export type ItemRef = Resource<"item" | "block">;
export type BlockRef = Resource<"block">;
export type EntityRef = Resource<"entity" | "projectile">;
export type ProjectileRef = Resource<"projectile">;
