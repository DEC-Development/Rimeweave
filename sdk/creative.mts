/** Logical destinations. The compiler maps these to each edition's native inventory. */
export type CreativeSection =
  | "building"
  | "colors"
  | "nature"
  | "functional"
  | "redstone"
  | "tools"
  | "combat"
  | "food"
  | "materials"
  | "spawnEggs";

export type VanillaGroup =
  | "planks"
  | "walls"
  | "fences"
  | "stairs"
  | "doors"
  | "glass"
  | "slabs"
  | "wool"
  | "ores"
  | "logs"
  | "leaves"
  | "saplings"
  | "flowers"
  | "helmets"
  | "chestplates"
  | "leggings"
  | "boots"
  | "swords"
  | "axes"
  | "pickaxes"
  | "shovels"
  | "hoes"
  | "arrows"
  | "beds"
  | "rails";

interface CreativeOptions {
  /** Local ID of a member. Defaults to the first item after ordering. */
  readonly icon?: string;
  readonly order?: number;
}
export interface CreativeTab extends CreativeOptions {
  readonly kind: "tab";
  readonly id: string;
  readonly title: string;
  /** Native backing section when the client has a fixed set of tab controllers. */
  readonly fallback: CreativeSection;
}
export interface CreativeGroup extends CreativeOptions {
  readonly kind: "group";
  readonly id: string;
  readonly title: string;
  readonly in: CreativeSection | CreativeTab;
}
export type CreativeDestination =
  | CreativeSection
  | CreativeTab
  | CreativeGroup
  | { readonly kind: "vanilla"; readonly name: VanillaGroup };
export type CreativePlacement =
  | CreativeDestination
  | false
  | { readonly kind: "rank"; readonly destination: CreativeDestination; readonly order: number }
  | { readonly kind: "before" | "after"; readonly anchor: string };

type CreativeMember = import("./object.mts").GameObject<"item" | "block"> | { readonly id: string; readonly texture: string };
type Member = string | { readonly id: string };
export const creative = {
  /** Place registered items and blocks together in the order given, from a separate catalog module. */
  arrange(
    destination: CreativeDestination,
    ...members: readonly [CreativeMember, ...CreativeMember[]]
  ) {
    return { destination, ids: members.map((member) => member.id) };
  },
  tab(
    id: string,
    title: string,
    options: CreativeOptions & { readonly fallback?: CreativeSection } = {},
  ): CreativeTab {
    return { ...options, fallback: options.fallback ?? "materials", kind: "tab", id, title };
  },
  group(
    id: string,
    title: string,
    options: Omit<CreativeGroup, "kind" | "id" | "title">,
  ): CreativeGroup {
    return { ...options, kind: "group", id, title };
  },
  vanilla(name: VanillaGroup): CreativeDestination {
    return { kind: "vanilla", name };
  },
  /** Lower ranks come first. Equal ranks use declaration order. */
  at(destination: CreativeDestination, order: number): CreativePlacement {
    return { kind: "rank", destination, order };
  },
  /** Relative entries inherit their anchor's group and tab. */
  before(member: Member): CreativePlacement {
    return { kind: "before", anchor: typeof member === "string" ? member : member.id };
  },
  after(member: Member): CreativePlacement {
    return { kind: "after", anchor: typeof member === "string" ? member : member.id };
  },
} as const;
