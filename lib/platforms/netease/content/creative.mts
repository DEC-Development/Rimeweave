import type { CreativeTab } from "../../../../sdk/creative.mts";
import {
  creativeIcon,
  tabMembers,
  type CreativePlan,
  type CreativeMember,
} from "../../../compiler/creative.mts";
import type { Files } from "../../../build/artifacts.mts";
import { categories, vanillaNames } from "../../bedrock/creative/creative-sections.mts";

export function neteaseCreative(
  namespace: string,
  plan: CreativePlan | undefined,
  names: string[],
  files: Files,
) {
  const tabId = (tab: CreativeTab) => namespace + "_" + tab.id;
  const id = (member: CreativeMember) => namespace + ":" + member.id;
  if (plan) {
    const category = plan.tabs.map((tab) => {
      const name = tabId(tab);
      const labelText = "itemCategory.name." + name;
      const icon = creativeIcon(tab, tabMembers(plan, tab));
      names.push(labelText + "=" + tab.title);
      return {
        name,
        labelText,
        icon: (("inventoryIcon" in icon && icon.inventoryIcon) || icon.texture).replace(
          /\.png$/,
          "",
        ),
      };
    });
    const groups = [];
    for (const { group, vanilla, members } of plan.rows) {
      if (!group && !vanilla) continue;
      // NetEase rejects one-member custom groups. Leave that member directly on its page.
      if (group && members.length < 2) continue;
      const group_name =
        "itemGroup.name." + (group ? namespace + "_" + group.id : vanillaNames[vanilla!]);
      if (group) names.push(group_name + "=" + group.title);
      groups.push({
        group_name,
        icon: id(group ? creativeIcon(group, members) : members[0]),
        list: members.map(id),
      });
    }
    if (category.length)
      files["behavior_pack/netease_tab/" + namespace + ".json"] = JSON.stringify(
        { category },
        null,
        2,
      );
    if (groups.length)
      files["behavior_pack/netease_group/" + namespace + ".json"] = JSON.stringify(
        { groups },
        null,
        2,
      );
  }
  return (member: CreativeMember, fallback: string) => {
    if (member.creative === false) return "commands";
    const row = plan?.byId.get(member.id);
    return row?.tab ? tabId(row.tab) : row ? categories[row.section] : fallback;
  };
}
