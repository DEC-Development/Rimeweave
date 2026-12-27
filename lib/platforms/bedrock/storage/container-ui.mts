import type { BlockPlan } from "../../../../sdk/content-plan.mts";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";

import type { ContentDefinitions } from "../../../compiler/content.mts";
import { containerFrame, containerScreenLayout, isStandardContainerScreen } from "../../../compiler/ui/container.mts";
import { progressSteps } from "../../../../sdk/ui/layout.mts";
import { amountControls, bedrockContainerTitle, legacyFormCells, usesGridForm } from "./storage.mts";
import { nativeBlockEntities } from "../version.mts";
import { solidTexture } from "../../../compiler/ui/png.mts";
import { styleBytes } from "../../../../sdk/ui/container.mts";
import { clipStyle, animatedControl, bedrockUiAnimation, type JsonControl } from "../ui/ui-animation.mts";

const at = (x: number, y: number) => ({
  anchor_from: "top_left",
  anchor_to: "top_left",
  offset: [x, y],
});

/** A native slot collection with visual decoration drawn behind the interactive cells. */
export function containerArea(
  c: Config,
  block: BlockPlan,
  collection: string,
  namespace: string,
  name: string,
  files: Files,
  rp: string,
  definitions: Record<string, JsonControl>,
  pocket = false,
  form = false,
): JsonControl {
  const layout = containerScreenLayout(block);
  function textureFor(color: `#${string}`) {
    const texture = `textures/rimeweave/container/${c.id}/${color.slice(1).toLowerCase()}`;
    files[rp + "/" + texture + ".png"] ??= solidTexture(color);
    return texture;
  }
  const start = form ? legacyFormCells(block)!.length : 0;
  const decorate = (index: number, node: (typeof layout.decoration)[number] | NonNullable<typeof layout.live>["primitives"][number], control: JsonControl) =>
    animatedControl(namespace, name + "_part_" + index, node, definitions, control);
  const decorations = form && layout.live ? layout.live.primitives.map((node, index) => {
    const size = [node.width, node.height];
    const bytes = styleBytes(node);
    const field = bytes ? "#rw_value" : "#form_button_text";
    const prefix = (length: number) => "(%." + length + "s * #form_button_text)";
    const view = (source: string, target: string) =>
      ({ binding_type: "view", source_property_name: source, target_property_name: target });
    const channel = (end: number) => {
      const value = end === 4 ? prefix(4) : "(" + prefix(8) + " - " + prefix(4) + ")";
      return "(((" + value + " - '_') - 100) * 0.01)";
    };
    const bindings = (condition = "(not (#form_button_text = ' '))") => [
      formBinding("#form_button_text"),
      ...(bytes ? [view("(#form_button_text - " + prefix(bytes) + ")", field)] : []),
      ...(node.clip ? [view(channel(4), "#clip_ratio")] : []),
      ...(node.opacity !== undefined ? [view(channel(bytes), "#alpha")] : []),
      view(condition, "#visible"),
    ];
    const controls: JsonControl[] = [];
    if (node.kind === "text") {
      const hex = node.color.slice(1);
      controls.push({ label: {
        type: "label", size, text: field, localize: false, shadow: node.shadow,
        text_alignment: node.align, bindings: bindings(),
        color: [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255),
        alpha: hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1,
      } });
    } else {
      const base = { type: "image", ...clipStyle(node.clip), ...at(0, 0), keep_ratio: false, fill: true };
      const texture = node.kind === "image" ? node.texture.slice(0, -4)
        : textureFor(node.kind === "progress" ? node.background : node.color);
      controls.push({ base: { ...base, size, texture, bindings: bindings() } });
      if (node.kind === "progress") {
        for (let level = 1; level <= progressSteps; level++) {
          const width = Math.round(node.width * level / progressSteps);
          if (width) controls.push({ ["fill_" + level]: {
            ...base, layer: 1, size: [width, node.height], texture: textureFor(node.color),
            bindings: bindings("(" + field + " = '" + level + "')"),
          } });
        }
      }
    }
    // Like the inventory rows, only a child of a collection owns collection_index.
    return { ["display_" + index]: decorate(index, node, {
      type: "stack_panel", orientation: "horizontal", collection_name: formCollection,
      ...at(node.x, node.y), size, layer: index + 1,
      controls: [{ value: { type: "panel", collection_index: start + index, size, controls } }],
    }) };
  }) : layout.decoration.map((node, index) => {
    const base = { ...at(node.x, node.y), size: [node.width, node.height], layer: index + 1 };
    if (node.kind === "text") {
      const hex = node.color.slice(1);
      return {
        ["decoration_" + index]: decorate(index, node, {
          type: "label",
          ...base,
          text: node.text,
          localize: false,
          shadow: node.shadow,
          text_alignment: node.align,
          color: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255),
          alpha: hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1,
        }),
      };
    }
    let texture: string;
    if (node.kind === "image") texture = node.texture.slice(0, -4);
    else {
      texture = textureFor(node.color);
    }
    return {
      ["decoration_" + index]: decorate(index, node, { type: "image", ...base, texture, keep_ratio: false, fill: true }),
    };
  });
  const slots = form ? [] : layout.slots.map((slot) => ({
    [`slot_${slot.index}@common.${pocket ? "pocket_ui_container_item" : "container_item"}`]: {
      ...at(slot.x, slot.y),
      size: [18, 18],
      layer: 50,
      collection_index: slot.index,
      $item_collection_name: collection,
    },
  }));
  return {
    type: "panel",
    size: [layout.width, layout.height],
    ...(form?{}:{collection_name: collection}),
    controls: [
      {
        decoration: {
          type: "panel",
          size: [layout.width, layout.height],
          ...at(0, 0),
          controls: decorations,
          ...bedrockUiAnimation(namespace, name, layout.animation, [0, 0], definitions),
        },
      },
      ...slots,
    ],
  };
}

const formCollection = "form_buttons";
const formBinding = (name:string) => ({binding_name:name,binding_type:"collection",binding_collection_name:formCollection});
const formDetails = () => ({binding_type:"collection_details",binding_collection_name:formCollection});
/** Form collection buttons use the same click protocol as community Chest-UI.
 * The authored slot positions and decoration are compiled separately from the inventory data.
 */
function legacyContainerScreens(c:Config,content:ContentDefinitions,files:Files){
  const blocks=content.blocks.filter(b=>usesGridForm(c,b));
  if(!blocks.length)return;
  const rp=c.id+"_RP",namespace="server_form";
  const ui:Record<string,JsonControl|string>={namespace};
  const title=(b:BlockPlan)=>bedrockContainerTitle(c.id,b.id,b.container!.title??b.displayName??b.id);
  const contains=(b:BlockPlan)=>`(not ((#title_text - '${title(b)}') = #title_text))`;
  const excludes=(b:BlockPlan)=>`((#title_text - '${title(b)}') = #title_text)`;
  const titleBinding=(expression:string)=>[
    {binding_name:"#title_text"},
    {binding_type:"view",source_property_name:expression,target_property_name:"#visible"},
  ];
  const icon={type:"image",size:[16,16],layer:3,bindings:[
    {...formBinding("#form_button_texture"),binding_name_override:"#texture"},
    {...formBinding("#form_button_texture_file_system"),binding_name_override:"#texture_file_system"},
    {binding_type:"view",source_property_name:"(not ((#texture = '') or (#texture = 'loading')))",target_property_name:"#visible"},
  ]};
  // Quantities use their own collection entries. Never parse a name to extract a number.
  ui.rw_storage_count = {
    type: "panel", size: [18, 18],
    // The inherited label resolves its "ignored" expression against the parent.
    $stack_count_required: true,
    controls: [{ "amount@common.stack_count_label": {
      $stack_count_binding_name: "#form_button_text",
      $item_collection_name: formCollection, $stack_count_binding_condition: "always",
      offset: [-1, 0], localize: false,
    } }],
  };
  const tooltip={type:"custom",renderer:"hover_text_renderer",allow_clipping:false,layer:100,bindings:[
    formBinding("#form_button_text"),{binding_type:"view",source_property_name:"(#form_button_text - '§r§e§r')",target_property_name:"#hover_text"},formDetails(),
    {binding_type:"view",source_property_name:"(not (#form_button_text = '§r'))",target_property_name:"#visible"},
  ]};
  const selected = {
    layer: 6,
    bindings: [
      formBinding("#form_button_text"),
      {binding_type:"view",source_property_name:"(not ((#form_button_text - '§r§e§r') = #form_button_text))",target_property_name:"#visible"},
    ],
  };
  const slotFace=(hover:boolean)=>({type:"panel",size:[18,18],controls:[
    {"cell@common.cell_image":{size:[18,18]}},
    {"selected@common.white_border_slot":selected},
    {icon},...(hover?[{"highlight@common.highlight_slot":{layer:5}},{tooltip}]:[]),
  ]});
  ui["rw_storage_slot@common.button"]={
    $pressed_button_name:"button.form_button_click",size:[18,18],
    bindings:[formBinding("#form_button_text"),formDetails(),{binding_type:"view",source_property_name:"(not (#form_button_text = ' '))",target_property_name:"#visible"}],
    controls:[{default:slotFace(false)},{hover:slotFace(true)},{pressed:slotFace(true)}],
  };
  ui.rw_storage_cell={type:"panel",size:[18,18],controls:[{"button@server_form.rw_storage_slot":{}}]};
  const amountLabel = {
    type: "label", text: "#form_button_text", localize: false, text_alignment: "center",
    color: "$title_text_color", size: [18, 10], layer: 3, bindings: [formBinding("#form_button_text")],
  };
  const amountFace = (hover: boolean) => ({
    type: "panel", size: [18, 11],
    controls: [
      {"background@common.cell_image": {size: [18, 11]}},
      ...(hover ? [{"highlight@common.highlight_slot": {layer: 2}}] : []),
      {label: amountLabel},
    ],
  });
  ui["rw_amount_button@common.button"] = {
    $pressed_button_name: "button.form_button_click", size: [18, 11],
    bindings: [formBinding("#form_button_text"), formDetails(),
      {binding_type:"view",source_property_name:"(not (#form_button_text = ' '))",target_property_name:"#visible"}],
    controls: [{default: amountFace(false)}, {hover: amountFace(true)}, {pressed: amountFace(true)}],
  };
  ui.rw_amount_cell = {type:"panel",size:[18,11],controls:[{"button@server_form.rw_amount_button":{}}]};
  ui.rw_amount_value = {type:"panel",size:[18,11],controls:[{label:amountLabel}]};
  const refreshFace = (hover: boolean) => ({
    ...amountLabel, size: [42, 11], color: hover ? [0,0.45,0.35] : "$title_text_color",
  });
  ui["rw_refresh@common.button"] = {
    $pressed_button_name: "button.form_button_click", size: [42,11], bindings:[formDetails()],
    controls:[{default:refreshFace(false)},{hover:refreshFace(true)},{pressed:refreshFace(true)}],
  };
  ui.rw_refresh_cell={type:"panel",size:[42,11],controls:[{"button@server_form.rw_refresh":{}}]};
  const inventoryRow=(start:number,x:number,y:number)=>({
    type:"stack_panel",...at(x,y),size:[162,18],orientation:"horizontal",collection_name:formCollection,layer:50,
    controls:Array.from({length:9},(_,column)=>({[`${column}@server_form.rw_storage_cell`]:{collection_index:start+column}})),
  });
  const vanilla={"ordinary_form@common_dialogs.main_panel_no_buttons":{
    $title_panel:"common_dialogs.standard_title_label",$title_size:["100% - 15px",10],
    $title_max_size:["100% - 15px",10],size:[225,200],$text_name:"#title_text",
    $title_text_binding_type:"none",$child_control:"server_form.long_form_panel",layer:2,
    bindings:titleBinding(`(${blocks.map(excludes).join(" and ")})`),
  }};
  ui.long_form={type:"panel",size:[0,0],$child_control:"common.empty_panel",controls:[vanilla,...blocks.map(block=>{
    const name=`rw_${c.id}_${block.id}`;
    const animationDefs:Record<string,JsonControl>={};
    const area=containerArea(c,block,formCollection,namespace,name,files,rp,animationDefs,false,true);
    Object.assign(ui,animationDefs);
    const rows=block.container!.rows,frame=containerFrame(rows);
    const { slots, live } = containerScreenLayout(block);
    const countStart = legacyFormCells(block)!.length + (live?.values.length ?? 0);
    const counts = (id: string, first: number, length: number, x: number, y: number) => ({
      ["counts_" + id]: {
        type: "stack_panel", ...at(x, y), orientation: "horizontal", collection_name: formCollection,
        size: [length * 18, 18], layer: 58,
        controls: Array.from({ length }, (_, column) => ({
          [column + "@server_form.rw_storage_count"]: { collection_index: countStart + first + column },
        })),
      },
    });
    return {[name]:{
      type:"panel",size:[frame.width,frame.height],anchor_from:"center",anchor_to:"center",
      bindings:titleBinding(contains(block)),
      controls:[
        {"background@common.dialog_background_opaque":{size:["100%","100%"],layer:0}},
        {title:{type:"label",text:block.container!.title??block.displayName??block.id,localize:false,...at(frame.title.x,frame.title.y),size:[145,10],color:"$title_text_color",layer:5}},
        {"close@common.close_button":{}},
        ...(block.tickInterval && !block.container!.screen?.render ? [{refresh:{
          type:"stack_panel", orientation:"horizontal", collection_name:formCollection, layer:50,
          ...at(110,10),size:[42,11],
          controls:[{"refresh@server_form.rw_refresh_cell":{collection_index:rows*9+amountControls.length}}],
        }}] : []),
        {storage:{...area,...at(frame.storage.x,frame.storage.y)}},
        {inventory_title:{type:"label",text:"container.inventory",localize:true,...at(frame.inventoryTitle.x,frame.inventoryTitle.y),size:[162,10],color:"$title_text_color",layer:5}},
        {amount_controls:{
          type:"stack_panel", orientation:"horizontal", collection_name:formCollection, layer:50,
          ...at(frame.inventory.x+162-amountControls.length*18,frame.inventory.y-11),
          size:[amountControls.length*18,11],
          controls:amountControls.map((control,index)=>{
            const template = control === "amount" ? "rw_amount_value" : "rw_amount_cell";
            return {[`${index}@server_form.${template}`]:{collection_index:rows*9+index}};
          }),
        }},
        ...(block.container!.screen!.render ? block.container!.screen!.slots.map(slot => ({
          ["slot_" + slot.index]: {
            type: "stack_panel", orientation: "horizontal", collection_name: formCollection, layer: 50,
            ...at(frame.storage.x + slot.x, frame.storage.y + slot.y), size: [18, 18],
            controls: [{ "cell@server_form.rw_storage_cell": {
              collection_index: Math.floor(slot.y / 18) * 9 + Math.floor(slot.x / 18),
            } }],
          },
        })) : [{slots:{type:"grid",...at(frame.storage.x,frame.storage.y),size:[162,rows*18],grid_dimensions:[9,rows],maximum_grid_items:rows*9,grid_item_template:"server_form.rw_storage_slot",collection_name:formCollection,layer:50}}]),
        ...Array.from({length:3},(_,row)=>({[`inventory_${row}`]:inventoryRow((rows+1+row)*9,frame.inventory.x,frame.inventory.y+row*18)})),
        {hotbar:inventoryRow((rows+5)*9,frame.hotbar.x,frame.hotbar.y)},
        ...slots.map(slot => counts("slot_" + slot.index, slot.index, 1,
          frame.storage.x + slot.x, frame.storage.y + slot.y)),
        ...Array.from({length: 3}, (_, row) => counts("bag_" + row, slots.length + 9 + row * 9, 9,
          frame.inventory.x, frame.inventory.y + row * 18)),
        counts("hotbar", slots.length, 9, frame.hotbar.x, frame.hotbar.y),
      ],
    }};
  })]};
  const path="ui/server_form.json";
  files[rp+"/"+path]=JSON.stringify(ui,null,2);
}

export function registerContainerUiFile(files: Files, rp: string, path: string) {
  const defsPath = rp + "/ui/_ui_defs.json";
  const defs = files[defsPath] ? JSON.parse(String(files[defsPath])) : { ui_defs: [] };
  if (!defs.ui_defs.includes(path)) defs.ui_defs.push(path);
  files[defsPath] = JSON.stringify(defs, null, 2);
}

/** Mount custom layouts on the engine's data-driven block-container screen.
 * Legacy ActionFormData uses its own native form path and never patches chest UI.
 */
export function bedrockContainerScreens(c: Config, content: ContentDefinitions, files: Files) {
  legacyContainerScreens(c, content, files);
  if (!nativeBlockEntities(c)) return;
  const blocks = content.blocks.filter(b => b.container?.screen && !b.container.screen.render && !isStandardContainerScreen(b));
  if (!blocks.length) return;
  const rp = c.id + "_RP";
  const namespace = "data_driven_container";
  const ui: Record<string, JsonControl | string> = { namespace };
  const title = (b: BlockPlan) => bedrockContainerTitle(c.id, b.id, b.container!.title ?? b.displayName ?? b.id);
  const match = (b: BlockPlan) => `($rw_container_title = '${title(b)}')`;
  const vanillaVisibility = {
    $rw_container_title: "$container_title",
    visible: `(not (${blocks.map(match).join(" or ")}))`,
  };
  ui["panel_top_half/container_label"] = vanillaVisibility;
  ui["panel_top_half/item_grid"] = vanillaVisibility;
  ui.panel_top_half = {
    modifications: [{
      array_name: "controls",
      operation: "insert_back",
      value: blocks.map(b => {
        const name = `rw_${c.id}_${b.id}`;
        const animations: Record<string, JsonControl> = {};
        const layout = containerArea(c, b, "container_items", namespace, name, files, rp, animations);
        Object.assign(ui, animations);
        return { [name]: {
          type: "panel",
          size: [176, b.container!.rows * 18 + 20],
          ...at(0, 0),
          $rw_container_title: "$container_title",
          visible: match(b),
          controls: [
            { title: { type: "label", ...at(7, -1), size: [162, 10], text: b.container!.title ?? b.displayName ?? b.id, color: "$title_text_color", localize: false } },
            { storage: { ...layout, ...at(7, 10) } },
          ],
        }};
      }),
    }],
  };
  ui.desktop_panel = {
    $rw_container_title: "$container_title",
    modifications: [{
      array_name: "variables",
      operation: "insert_back",
      value: blocks.map(b => ({
        requires: match(b),
        $container_root_size: [176, 112 + b.container!.rows * 18],
        $container_top_half_size: ["100%", 24 + b.container!.rows * 18],
      })),
    }],
  };
  const path = "ui/data_driven_container_screen.json";
  files[rp + "/" + path] = JSON.stringify(ui, null, 2);
}
