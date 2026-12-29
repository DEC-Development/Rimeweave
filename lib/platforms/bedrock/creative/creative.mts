import { categories, vanillaNames } from "./creative-sections.mts";
import {
  creativeIcon,
  type CreativePlan,
  type CreativeMember,
  type CreativeRow,
} from "../../../compiler/creative.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import { toolProfile } from "../../../compiler/tools/tool-profile.mts";
import type { Config } from "../../../project/types.mts";
import { compareVersions } from "../../../project/versions.mts";
import { bedrockVersion } from "../version.mts";
import { catalogBatches, hostOrder, inventoryPages, type CreativeHost } from "./creative-layout.mts";
import { inventoryTabs } from "./inventory-tabs.mts";

export function bedrockItemSection(item: ContentDefinitions["items"][number], tool: ReturnType<typeof toolProfile>) {
  return item.equipment || tool || item.ranged ? "combat" : item.food ? "food" : "materials";
}

/** Keep implicit entries with a matching tab when one exists. A borrowed
 * controller alone does not imply that the tab has the right subject. */
export function bedrockCatalogPlan(c: Config, content: ContentDefinitions) {
  const plan = content.creativePlan;
  if (!plan?.tabs.length || bedrockVersion(c) !== "1.26.71") return plan;
  const pages = inventoryPages(plan.tabs, true);
  const destinations = new Map<CreativeHost, CreativeRow["tab"]>();
  for (const host of hostOrder) {
    const tabs = pages.flatMap(page => page[host] ?? []);
    if (tabs.length) destinations.set(host, tabs.find(tab => categories[tab.fallback] === host));
  }
  const rows = [...plan.rows];
  const byId = new Map(plan.byId);
  function include(member: CreativeMember, section: CreativeRow["section"]) {
    if (member.creative !== undefined || byId.has(member.id)) return;
    const host = categories[section];
    if (!destinations.has(host)) return;
    const row = { section, tab: destinations.get(host), members: [member], order: 0 };
    byId.set(member.id, row);
    rows.push(row);
  }
  for (const block of content.blocks) include(block, "building");
  for (const item of content.items)
    if (item.creative === undefined) include(item, bedrockItemSection(item, toolProfile(item)));
  return { ...plan, rows, byId };
}

export function bedrockCreative(
  c: Config, plan: CreativePlan | undefined, files: Files, blocks?: ContentDefinitions["blocks"],
) {
  type Group = { group_identifier?: { name: string; icon?: string }; items: string[] };
  const catalog = new Map<string, Group[]>();
  const names: string[] = [];
  const bp = c.id + "_BP",
    rp = c.id + "_RP";
  const id = (m: CreativeMember) => c.id + ":" + m.id;
  const modern = compareVersions(bedrockVersion(c), "1.21.60") >= 0;
  const layout = plan && modern ? catalogBatches(plan, bedrockVersion(c) === "1.26.71") : undefined;
  if (
    !modern &&
    plan?.rows.some(
      (row) =>
        row.group ||
        row.tab ||
        row.vanilla ||
        row.members.some((member) => typeof member.creative !== "string"),
    )
  )
    throw Error(
      "Creative ordering and groups require Bedrock 1.21.60+. Set minecraft.bedrock to 1.21.120 or newer.",
    );

  function append(
    row: CreativeRow,
    members: CreativeMember[],
    name?: string,
    title?: string,
    icon?: CreativeMember,
  ) {
    const category = categories[row.section];
    const groups = catalog.get(category) ?? [];
    const items = members.map(id);
    if (name && title) names.push(name + "=" + title);
    const last = groups.at(-1);
    if (!name && last && !last.group_identifier) {
      last.items.push(...items);
    } else
      groups.push({
        ...(name ? { group_identifier: { name, ...(icon ? { icon: id(icon) } : {}) } } : {}),
        items,
      });
    catalog.set(category, groups);
  }
  if (plan && layout) {
    function writeRow(row: CreativeRow) {
      const { group, vanilla, members } = row;
      if (vanilla) append(row, members, "minecraft:itemGroup.name." + vanillaNames[vanilla]);
      else if (group) {
        const title = group.title;
        append(
          row,
          members,
          c.id + ":itemGroup.group." + group.id,
          title,
          creativeIcon(group, members),
        );
      } else append(row, members);
    }
    for (const row of plan.rows) if (!row.tab) writeRow(row);
    // Local toggles must never change native recipe indices. Keep each
    // host's tab items in a single, contiguous, ungrouped suffix.
    for (const { host, members } of layout.batches.values()) {
      const groups = catalog.get(host) ?? [];
      groups.push({ items: members.map(id) });
      catalog.set(host, groups);
    }
    if (catalog.size)
      files[bp + "/item_catalog/crafting_item_catalog.json"] = JSON.stringify(
        {
          format_version: "1.21.60",
          "minecraft:crafting_items_catalog": {
            categories: [...catalog].map(([category_name, groups]) => ({ category_name, groups })),
          },
        },
        null,
        2,
      );
    if (names.length)
      for (const locale of ["en_US", "zh_CN"])
        files[rp + "/texts/" + locale + ".lang"] = names.join("\n") + "\n";
    const models = blocks && bedrockVersion(c) === "1.26.71"
      ? new Set(blocks.filter(block => !block.inventoryIcon).map(block => block.id)) : undefined;
    inventoryTabs(c, plan, files, layout, models);
  }
  return {
    format(member: CreativeMember) {
      return modern && (member.creative === false || plan?.byId.has(member.id))
        ? "1.21.60"
        : "1.21.50";
    },
    menu(member: CreativeMember, category: string, block = false) {
      if (member.creative === false)
        return { menu_category: { category: "none", is_hidden_in_commands: false } };
      const row = plan?.byId.get(member.id);
      if (!row) return { menu_category: { category } };
      const host = row.tab && layout ? layout.hosts.get(row.tab)! : categories[row.section];
      return modern && !block ? {} : { menu_category: { category: host } };
    },
  };
}
