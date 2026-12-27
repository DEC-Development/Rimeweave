import type { CreativeMember, CreativePlan } from "../../../compiler/creative.mts";
import type { CreativeTab, CreativeGroup } from "../../../../sdk/creative.mts";
import { categories } from "./creative-sections.mts";

export type CreativeHost = (typeof categories)[keyof typeof categories];

export interface CatalogSection {
  group?: CreativeGroup;
  members: CreativeMember[];
  start: number;
}
export interface CatalogTab {
  tab: CreativeTab;
  sections: CatalogSection[];
}
export interface CatalogBatch {
  host: CreativeHost;
  members: CreativeMember[];
  tabs: CatalogTab[];
}

/** BP order and RP recipe indices are derived together. Tabs may share a host. */
export function catalogBatches(plan: CreativePlan) {
  const batches = new Map<CreativeHost, CatalogBatch>();
  for (const tab of plan.tabs) {
    const host = categories[tab.fallback];
    const batch: CatalogBatch = batches.get(host) ?? { host, members: [], tabs: [] };
    batches.set(host, batch);
    const sections: CatalogSection[] = [];
    for (const row of plan.rows) {
      if (row.tab !== tab) continue;
      const previous = sections.at(-1);
      if (previous && !previous.group && !row.group) previous.members.push(...row.members);
      else
        sections.push({ group: row.group, members: [...row.members], start: batch.members.length });
      batch.members.push(...row.members);
    }
    batch.tabs.push({ tab, sections });
  }
  return batches;
}

export function iconTexture(member: CreativeMember) {
  return (("inventoryIcon" in member && member.inventoryIcon) || member.texture).replace(
    /\.png$/,
    "",
  );
}
