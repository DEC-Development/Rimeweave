import type {
  CreativeDestination,
  CreativeGroup,
  CreativeSection,
  CreativeTab,
  VanillaGroup,
} from "../../sdk/creative.mts";
import type { BlockPlan, ItemPlan } from "../../sdk/content-plan.mts";
import type { ContentDefinitions } from "./content.mts";
import { toolProfile } from "./tools/tool-profile.mts";

export const sections = [
  "building",
  "colors",
  "nature",
  "functional",
  "redstone",
  "tools",
  "combat",
  "food",
  "materials",
  "spawnEggs",
] as const satisfies readonly CreativeSection[];

const vanillaSections: Record<VanillaGroup, CreativeSection> = {
  planks: "building",
  walls: "building",
  fences: "building",
  stairs: "building",
  doors: "building",
  glass: "colors",
  slabs: "building",
  wool: "colors",
  ores: "nature",
  logs: "nature",
  leaves: "nature",
  saplings: "nature",
  flowers: "nature",
  helmets: "combat",
  chestplates: "combat",
  leggings: "combat",
  boots: "combat",
  swords: "combat",
  axes: "tools",
  pickaxes: "tools",
  shovels: "tools",
  hoes: "tools",
  arrows: "combat",
  beds: "functional",
  rails: "redstone",
};

export type CreativeMember = ItemPlan | BlockPlan;

export function defaultItemSection(item: ItemPlan): CreativeSection {
  const tool = toolProfile(item);
  return item.ranged || item.throwable || item.equipment || tool?.kind === "sword"
    ? "combat"
    : tool
      ? "tools"
      : item.food
        ? "food"
        : "materials";
}
export interface CreativeRow {
  section: CreativeSection;
  tab?: CreativeTab;
  group?: CreativeGroup;
  vanilla?: VanillaGroup;
  members: CreativeMember[];
  order: number;
}
export interface CreativePlan {
  rows: CreativeRow[];
  tabs: CreativeTab[];
  byId: Map<string, CreativeRow>;
}

function checkOrder(n: number | undefined, id: string) {
  if (n !== undefined && !Number.isSafeInteger(n)) throw Error("Invalid creative order: " + id);
}

function register<T extends CreativeGroup | CreativeTab>(map: Map<string, T>, value: T) {
  if (
    typeof value.id !== "string" ||
    !/^[a-z][a-z0-9_]{0,63}$/.test(value.id) ||
    typeof value.title !== "string" ||
    !value.title.trim() ||
    /[\r\n]/.test(value.title)
  )
    throw Error("Invalid creative " + value.kind + ": " + value.id);
  checkOrder(value.order, value.id);
  const previous = map.get(value.id);
  if (previous && previous !== value)
    throw Error("Duplicate creative " + value.kind + ": " + value.id);
  map.set(value.id, value);
}

export function creativeIcon(value: CreativeTab | CreativeGroup, members: CreativeMember[]) {
  const icon = value.icon === undefined ? members[0] : members.find((m) => m.id === value.icon);
  if (!icon) throw Error("Creative icon must belong to " + value.id + ": " + value.icon);
  return icon;
}

export function tabMembers(plan: CreativePlan, tab: CreativeTab) {
  return plan.rows.filter((row) => row.tab === tab).flatMap((row) => row.members);
}

function destination(value: CreativeDestination): Omit<CreativeRow, "order" | "members"> {
  if (typeof value === "string") return { section: value };
  if (value.kind === "vanilla") {
    if (!Object.hasOwn(vanillaSections, value.name))
      throw Error("Unknown vanilla group: " + value.name);
    return { section: vanillaSections[value.name], vanilla: value.name };
  }
  const group = value.kind === "group" ? value : undefined;
  const parent = value.kind === "group" ? value.in : value;
  if (typeof parent === "string") return { section: parent, group };
  if (parent?.kind !== "tab") throw Error("Invalid creative destination");
  return { section: parent.fallback, tab: parent, group };
}

/** Keep native registration independent from display order, including cross-kind anchors. */
export function planCreative(content: ContentDefinitions): CreativePlan {
  const sequence = new Map(content.creativeSequence?.map((id, i) => [id, i]));
  const all = [...content.blocks, ...content.items].sort(
    (a, b) => (sequence.get(a.id) ?? 0) - (sequence.get(b.id) ?? 0),
  );
  const entries = new Map(all.map((m) => [m.id, m]));
  const groups = new Map<string, CreativeGroup>(),
    tabs = new Map<string, CreativeTab>();
  const rows: CreativeRow[] = [],
    byId = new Map<string, CreativeRow>();
  const grouped = new Map<string, CreativeRow>();
  const before = new Map<string, CreativeMember[]>(),
    after = new Map<string, CreativeMember[]>();
  const ranks = new Map<string, number>();
  for (const member of all) {
    const place = member.creative;
    if (place === undefined || place === false) continue;
    if (typeof place === "object" && (place.kind === "before" || place.kind === "after")) {
      const anchor = entries.get(place.anchor);
      if (!anchor || anchor.creative === false)
        throw Error("Unknown or hidden creative anchor for " + member.id + ": " + place.anchor);
      const side = place.kind === "before" ? before : after;
      const list = side.get(anchor.id) ?? [];
      list.push(member);
      side.set(anchor.id, list);
    }
  }
  for (const member of all) {
    let place = member.creative;
    if (place === false) continue;
    if (place === undefined) {
      if (!before.has(member.id) && !after.has(member.id)) continue;
      place = content.blocks.includes(member as BlockPlan)
        ? "building"
        : defaultItemSection(member as ItemPlan);
    }
    let rank = 0;
    if (typeof place === "object") {
      if (place.kind === "before" || place.kind === "after") continue;
      if (place.kind === "rank") {
        checkOrder(place.order, member.id);
        rank = place.order;
        place = place.destination;
      }
    }
    const dest = destination(place as CreativeDestination);
    const { section, tab, group, vanilla } = dest;
    if (!sections.includes(section)) throw Error("Invalid creative section: " + member.id);
    if (tab) register(tabs, tab);
    if (group) register(groups, group);
    const key = group ? "group:" + group.id : vanilla ? "vanilla:" + vanilla : "loose:" + member.id;
    let row = grouped.get(key);
    if (!row) {
      row = { ...dest, members: [], order: group ? (group.order ?? 0) : rank };
      rows.push(row);
      grouped.set(key, row);
    }
    ranks.set(member.id, rank);
    row.members.push(member);
  }
  for (const row of rows) {
    const ordered: CreativeMember[] = [];
    function append(member: CreativeMember) {
      for (const child of before.get(member.id) ?? []) append(child);
      ordered.push(member);
      byId.set(member.id, row);
      for (const child of after.get(member.id) ?? []) append(child);
    }
    row.members.sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!).forEach(append);
    row.members = ordered;
    if (row.group) creativeIcon(row.group, ordered);
  }
  for (const m of all)
    if (m.creative && !byId.has(m.id)) throw Error("Circular creative placement: " + m.id);
  rows.sort((a, b) => a.order - b.order);
  const plan = {
    rows,
    byId,
    tabs: [...tabs.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  };
  for (const tab of plan.tabs) creativeIcon(tab, tabMembers(plan, tab));
  return plan;
}
