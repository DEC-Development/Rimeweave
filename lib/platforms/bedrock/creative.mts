import { categories, vanillaNames } from "./creative-sections.mts";
import {
  creativeIcon,
  tabMembers,
  type CreativePlan,
  type CreativeMember,
  type CreativeRow,
} from "../../compiler/creative.mts";
import type { Files } from "../../build/artifacts.mts";
import type { Config } from "../../project/types.mts";
import { compareVersions } from "../../project/versions.mts";
import { bedrockVersion } from "./version.mts";
import { inventoryTabs, tabRows } from "./inventory-tabs.mts";

export function bedrockCreative(c: Config, plan: CreativePlan | undefined, files: Files) {
  type Group = { group_identifier?: { name: string; icon?: string }; items: string[] };
  const catalog = new Map<string, Group[]>();
  const names: string[] = [];
  const bp = c.id + "_BP",
    rp = c.id + "_RP";
  const id = (m: CreativeMember) => c.id + ":" + m.id;
  const modern = compareVersions(bedrockVersion(c), "1.21.60") >= 0;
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
  if (plan && modern) {
    function writeRow(row: CreativeRow) {
      const { group, vanilla, members, tab } = row;
      if (vanilla) append(row, members, "minecraft:itemGroup.name." + vanillaNames[vanilla]);
      else if (group) {
        const title = tab ? tab.title + " · " + group.title : group.title;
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
    // A logical tab maps to adjacent collapsible groups on Bedrock.
    for (const tab of plan.tabs) {
      const icon = creativeIcon(tab, tabMembers(plan, tab));
      let run = 0;
      for (const row of tabRows(plan, tab)) {
        if (row.group) {
          writeRow(row);
          continue;
        }
        const { members } = row;
        append(
          row,
          members,
          c.id + ":itemGroup.tab." + tab.id + "." + run++,
          tab.title,
          members.includes(icon) ? icon : members[0],
        );
      }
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
    inventoryTabs(c, plan, files);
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
      return modern && !block ? {} : { menu_category: { category: categories[row.section] } };
    },
  };
}
