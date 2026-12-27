import type { CreativeSection } from "../../../../sdk/creative.mts";
import { staticModel } from "./static-blocks.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import {
  defaultItemSection,
  creativeIcon,
  tabMembers,
  type CreativeMember,
} from "../../../compiler/creative.mts";

const nativeTabs: Record<CreativeSection, string> = {
  building: "BUILDING_BLOCKS",
  colors: "COLORED_BLOCKS",
  nature: "NATURAL_BLOCKS",
  functional: "FUNCTIONAL_BLOCKS",
  redstone: "REDSTONE_BLOCKS",
  tools: "TOOLS_AND_UTILITIES",
  combat: "COMBAT",
  food: "FOOD_AND_DRINKS",
  materials: "INGREDIENTS",
  spawnEggs: "SPAWN_EGGS",
};

export function javaCreative(namespace: string, content: ContentDefinitions, deferred: boolean) {
  const plan = content.creativePlan;
  const fields = new Map<string, string>();
  const sections = new Map<string, string[]>();
  function field(member: CreativeMember) {
    return fields.get(member.id)!;
  }
  function add(section: CreativeSection, member: CreativeMember) {
    const tab = nativeTabs[section],
      entries = sections.get(tab) ?? [];
    entries.push(field(member));
    sections.set(tab, entries);
  }
  for (const [i, block] of content.blocks.entries()) {
    fields.set(block.id, staticModel(block) ? `MODEL_ITEMS.get("${block.id}").get()` : "BLOCK_ITEM_" + i + (deferred ? ".get()" : ""));
    if (block.creative !== false && !plan?.byId.has(block.id)) add("building", block);
  }
  for (const [i, item] of content.items.entries()) {
    fields.set(item.id, "ITEM_" + i + (deferred ? ".get()" : ""));
    if (item.creative === false || plan?.byId.has(item.id)) continue;
    add(defaultItemSection(item), item);
  }
  for (const row of plan?.rows ?? [])
    if (!row.tab) for (const member of row.members) add(row.section, member);

  let registration = "",
    declarations = "";
  if (plan?.tabs.length) {
    if (deferred) {
      declarations =
        'static final DeferredRegister<CreativeModeTab> TABS=DeferredRegister.create(net.minecraft.core.registries.Registries.CREATIVE_MODE_TAB,"' +
        namespace +
        '");';
      registration = "TABS.register(bus);";
    }
    for (const tab of plan.tabs) {
      const members = tabMembers(plan, tab),
        icon = creativeIcon(tab, members);
      const builder =
        (deferred ? "CreativeModeTab" : "net.fabricmc.fabric.api.itemgroup.v1.FabricItemGroup") +
        '.builder().title(Component.translatable("itemGroup.' +
        namespace +
        "." +
        tab.id +
        '"))' +
        ".icon(()->new ItemStack(" +
        field(icon) +
        ")).displayItems((params,out)->{" +
        members.map((m) => "out.accept(" + field(m) + ");").join("") +
        "}).build()";
      if (deferred)
        declarations +=
          "static final Supplier<CreativeModeTab> TAB_" +
          tab.id +
          '=TABS.register("' +
          tab.id +
          '",()->' +
          builder +
          ");";
      else
        registration +=
          'Registry.register(BuiltInRegistries.CREATIVE_MODE_TAB,ResourceLocation.fromNamespaceAndPath("' +
          namespace +
          '","' +
          tab.id +
          '"),' +
          builder +
          ");";
    }
  }
  return { declarations, registration, tabEntries: [...sections] };
}
