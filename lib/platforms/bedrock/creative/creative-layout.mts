import type { CreativeMember, CreativePlan } from "../../../compiler/creative.mts";
import type { CreativeTab, CreativeGroup } from "../../../../sdk/creative.mts";
import { categories } from "./creative-sections.mts";

export type CreativeHost = (typeof categories)[keyof typeof categories];
export const hostOrder = ["construction", "equipment", "items", "nature"] as const;
type Page = Partial<Record<CreativeHost, CreativeTab>>;

export function inventoryPages(tabs: readonly CreativeTab[], compact = false) {
  const pages: Page[] = [];
  if (!compact) {
    for (const tab of tabs) {
      const host = categories[tab.fallback];
      if (!pages.length || pages.at(-1)![host]) pages.push({});
      pages.at(-1)![host] = tab;
    }
    return pages;
  }
  // One native controller per position. Reserve each preferred position
  // before filling gaps, so collisions cannot displace unrelated categories.
  for (let start = 0; start < tabs.length; start += hostOrder.length) {
    const row = tabs.slice(start, start + hostOrder.length);
    const page: Page = {};
    for (const host of hostOrder) {
      const preferred = row.filter(tab => categories[tab.fallback] === host);
      if (preferred.length) {
        const aligned = row[hostOrder.indexOf(host)];
        page[host] = preferred.includes(aligned) ? aligned : preferred[0];
      }
    }
    const rest = row.filter(tab => !Object.values(page).includes(tab));
    for (const host of hostOrder) {
      if (!page[host] && rest.length) page[host] = rest.shift()!;
    }
    pages.push(page);
  }
  return pages;
}

export interface CatalogSection {
  group?: CreativeGroup;
  members: CreativeMember[];
  start: number;
}
export interface CatalogTab {
  tab: CreativeTab;
  sections: CatalogSection[];
  blockFaces?: ReadonlyMap<string, string>;
}
export interface CatalogBatch {
  host: CreativeHost;
  members: CreativeMember[];
  tabs: CatalogTab[];
}

/** BP order and RP recipe indices are derived together. Tabs may share a host. */
export function catalogBatches(plan: CreativePlan, compact: boolean) {
  const pages = inventoryPages(plan.tabs, compact);
  const hosts = new Map<CreativeTab, CreativeHost>();
  for (const page of pages)
    for (const host of hostOrder) {
      const tab = page[host];
      if (tab) hosts.set(tab, host);
    }
  const batches = new Map<CreativeHost, CatalogBatch>();
  for (const tab of plan.tabs) {
    const host = hosts.get(tab)!;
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
  return { pages, hosts, batches };
}

export function iconTexture(member: CreativeMember) {
  return (("inventoryIcon" in member && member.inventoryIcon) || member.texture).replace(
    /\.png$/,
    "",
  );
}

// Multi-material blocks may have a transparent default face. Use a real material
// for the two-dimensional tab, group and slot icons without changing the block.
export function materialIcon(member: CreativeMember): CreativeMember {
  if (("inventoryIcon" in member && member.inventoryIcon) || !/\/empty(?:\.png)?$/.test(member.texture))
    return member;
  const materials = [
    "materials" in member && member.materials !== "variants" ? member.materials : undefined,
    ...("variants" in member ? member.variants ?? [] : []).map(variant => variant.materials),
  ];
  for (const map of materials)
    for (const material of Object.values(map ?? {}))
      if (typeof material !== "string" && material.texture && !/\/empty(?:\.png)?$/.test(material.texture))
        return { ...member, inventoryIcon: material.texture };
  return member;
}
