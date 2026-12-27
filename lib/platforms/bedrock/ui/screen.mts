import { choiceColors, choicePanel } from "./choices.mts";
import { solidTexture } from "../../../compiler/ui/png.mts";
import { screenWidgets } from "./screen-widgets.mts";
import type { ScreenPlan } from "../../../compiler/ui/screen.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { Config } from "../../../project/types.mts";
import { registerContainerUiFile } from "../storage/container-ui.mts";
import { nativeBlockEntities } from "../version.mts";

const at = (x: number, y: number) => ({
  anchor_from: "top_left",
  anchor_to: "center",
  offset: [x, y],
});
const view = (source: string, target = "#visible", control?: string) => ({
  binding_type: "view",
  source_property_name: source,
  target_property_name: target,
  ...(control ? { source_control_name: control, resolve_sibling_scope: true } : {}),
});
const any = (terms: string[]) => "(" + terms.join(" or ") + ")";
const all = (terms: string[]) => "(" + terms.join(" and ") + ")";
const slots = Array.from({ length: 9 }, (_, i) => i + 1);
const where = (expr: string) => [{ binding_name: "#title_text" }, view(expr)];
const panel = { type: "panel", size: [0, 0] };

// A visible native state captures a local value. A hover can extend a stroke,
// but cannot start one. Never read the renderer-owned #visible flag.
function sensorState(texture: string, capture: boolean) {
  return {
    type: "image",
    texture,
    size: [1, 1],
    ...(capture
      ? {
          property_bag: { "#stamp": "" },
          bindings: [
            {
              binding_name: "#title_text",
              binding_name_override: "#stamp",
              binding_condition: "always_when_visible",
            },
          ],
        }
      : {}),
  };
}

// Nine input layers store a sequence without enumerating all possible paths.
// Each layer listens only for the next unused dot; the answer is not an input.
function sensor(
  slot: number,
  point: ScreenPlan["points"][number],
  texture: string,
  radius: number,
) {
  const { x, y, id } = point;
  const name = "pick_" + slot + "_" + id;
  const active = ["((not #full) or #recorded)"];
  if (slot > 1) active.push("#ready", "(not #used)");
  const read = (child: string, target: string) => ({
    binding_type: "view",
    source_control_name: name + child,
    source_property_name: "#stamp",
    target_property_name: target,
  });
  return {
    [name]: {
      type: "button",
      ...at(x, y),
      size: [2 * radius, 2 * radius],
      layer: 5,
      hover_enabled: true,
      default_control: name + "_idle",
      hover_control: name + "_hover",
      pressed_control: name + "_press",
      button_mappings: [
        {
          from_button_id: "button.menu_select",
          to_button_id: "button.menu_select",
          mapping_type: "pressed",
          button_up_right_of_first_refusal: false,
        },
      ],
      property_bag: {
        "#down": "",
        "#over": "",
        "#recorded": false,
        "#full": false,
        "#ready": false,
        "#used": false,
      },
      bindings: [
        ...(slot > 1
          ? [
              view("#full", "#ready", "slot_" + (slot - 1)),
              view((slot === 2 ? "#dot" : "#used") + id, "#used", "slot_" + (slot - 1)),
            ]
          : []),
        view("#full", "#full", "slot_" + slot),
        view(all(active)),
        read("_press", "#down"),
        ...(slot > 1 ? [read("_hover", "#over")] : []),
        view("((not (#down = '')) or (not (#over = '')))", "#recorded"),
      ],
      controls: [
        { [name + "_idle"]: { ...panel } },
        { [name + "_hover"]: sensorState(texture, slot > 1) },
        { [name + "_press"]: sensorState(texture, true) },
      ],
    },
  };
}

// A stroke consists of the first dot and its links. Reuse those same links
// for highlighting and repeat suppression, including when the stroke reverses.
function register(slot: number, edges: ScreenPlan["edges"]) {
  const previous = "slot_" + (slot - 1);
  const bindings = slots.map((id) => view("#recorded", "#dot" + id, "pick_" + slot + "_" + id));
  if (slot > 1) {
    for (const id of slots) {
      bindings.push(view("#dot" + id, "#from" + id, previous));
      if (slot > 2) bindings.push(view("#dot" + id, "#start" + id, "slot_1"));
    }
    for (const { a, b } of edges) {
      const link = `#link${a}_${b}`;
      const seen = `#seen${a}_${b}`;
      const pair = `((#from${a} and #dot${b}) or (#from${b} and #dot${a}))`;
      if (slot > 2) bindings.push(view(link, seen, previous));
      bindings.push(view(slot === 2 ? pair : `(${seen} or ${pair})`, link));
    }
    for (const id of slots) {
      const start = (slot === 2 ? "#from" : "#start") + id;
      const connected = edges
        .filter(({ a, b }) => a === id || b === id)
        .map(({ a, b }) => `#link${a}_${b}`);
      bindings.push(view(any([start, ...connected]), "#used" + id));
    }
  }
  bindings.push(view(any(slots.map((id) => "#dot" + id)), "#full"));
  return {
    ["slot_" + slot]: {
      ...panel,
      property_bag: Object.fromEntries(bindings.map((b) => [b.target_property_name, false])),
      bindings,
    },
  };
}

function segment(edge: ScreenPlan["edges"][number]) {
  const { a, b, x, y, width, height, texture } = edge;
  return {
    ["line_" + a + "_" + b]: {
      type: "image",
      size: [width, height],
      keep_ratio: false,
      fill: true,
      texture,
      ...at(x, y),
      layer: 3,
      bindings: [view(`#link${a}_${b}`, "#visible", "slot_9")],
    },
  };
}

// Only the submit action compares the exact ordered trace, including its length.
function submit(sequence: ScreenPlan["sequence"], match: boolean, x: number, y: number) {
  const tests = sequence.map((_, i) => "#ok" + i);
  if (sequence.length < 9) tests.push("(not #extra)");
  const equal = all(tests);
  return {
    [match ? "submit_match" : "submit_miss"]: {
      type: "stack_panel",
      orientation: "horizontal",
      collection_name: "form_buttons",
      property_bag: {
        "#started": false,
        "#extra": false,
        ...Object.fromEntries(sequence.map((_, i) => ["#ok" + i, false])),
      },
      ...at(x, y),
      size: [88, 20],
      layer: 9,
      bindings: [
        view("#full", "#started", "slot_1"),
        ...sequence.map((id, i) => view("#dot" + id, "#ok" + i, "slot_" + (i + 1))),
        ...(sequence.length < 9 ? [view("#full", "#extra", "slot_" + (sequence.length + 1))] : []),
        view("(#started and " + (match ? equal : "(not " + equal + ")") + ")"),
      ],
      controls: [
        {
          cell: {
            type: "panel",
            collection_index: match ? 1 : 0,
            size: [88, 20],
            controls: [
              {
                "confirm@common_buttons.light_text_button": {
                  size: [88, 20],
                  $pressed_button_name: "button.form_button_click",
                  $button_text: "提交",
                  $button_text_binding_type: "none",
                  bindings: [
                    { binding_type: "collection_details", binding_collection_name: "form_buttons" },
                  ],
                },
              },
            ],
          },
        },
      ],
    },
  };
}

function screen(plan: ScreenPlan, title: string, widgets: ReturnType<typeof screenWidgets>) {
  const { points, edges, sequence } = plan;
  const width = Math.max(plan.width + 30, 158),
    height = plan.height + (plan.grid ? 59 : 34);
  const cx = width / 2,
    cy = height - 16;
  return {
    ["screen_" + plan.id]: {
      type: "panel",
      size: [width, height],
      layer: 50,
      bindings: where("(#title_text = '" + title + "')"),
      controls: [
        {
          background: {
            type: "image",
            texture: widgets.background,
            keep_ratio: false,
            fill: true,
            size: ["100%", "100%"],
            layer: 1,
          },
        },
        { heading: { type: "label", text: plan.title, localize: false, ...at(cx, 12), layer: 3 } },
        { "close@common.close_button": { layer: 10 } },
        {
          body: {
            type: "panel",
            size: [plan.width, plan.height],
            ...at(cx, 24 + plan.height / 2),
            layer: 3,
            controls: [
              ...widgets.controls(plan),
              ...points.map((p) => ({
                ["dot_" + p.id]: {
                  ...widgets.dot(plan, p, false),
                  bindings: [view("(not #used" + p.id + ")", "#visible", "slot_9")],
                },
              })),
              ...slots.flatMap((s) =>
                plan.grid
                  ? [
                      ...points.map((p) => sensor(s, p, widgets.solid("#00000000"), plan.radius)),
                      register(s, edges),
                    ]
                  : [],
              ),
              ...edges.map(segment),
              ...points.map((p) => ({
                ["visited_" + p.id]: {
                  ...widgets.dot(plan, p, true),
                  bindings: [view("#used" + p.id, "#visible", "slot_9")],
                },
              })),
              ...(plan.grid
                ? [
                    {
                      hint: {
                        type: "label",
                        text: "按住任意一点开始",
                        localize: false,
                        ...at(plan.width / 2, cy - 24),
                        layer: 3,
                        bindings: [view("(not #full)", "#visible", "slot_1")],
                      },
                    },
                    submit(sequence, false, plan.width / 2, cy - 24),
                    submit(sequence, true, plan.width / 2, cy - 24),
                  ]
                : []),
            ],
          },
        },
      ],
    },
  };
}

export function bedrockScreens(c: Config, plans: ScreenPlan[], files: Files, choices = false) {
  if (!plans.length && !choices) return;
  const bp = c.id + "_BP/",
    rp = c.id + "_RP";
  const manifest = JSON.parse(String(files[bp + "manifest.json"]));
  if (
    !manifest.dependencies.some(
      (d: { module_name?: string }) => d.module_name === "@minecraft/server-ui",
    )
  )
    manifest.dependencies.push({
      module_name: "@minecraft/server-ui",
      version: nativeBlockEntities(c) ? "2.0.0" : "1.2.0",
    });
  files[bp + "manifest.json"] = JSON.stringify(manifest, null, 2);
  const titles = plans.map((p) => "rw." + c.id + ".screen." + p.id);
  if (choices) {
    titles.push(`rw.${c.id}.choices`);
    choiceColors.forEach((hex, i) => {
      files[`${rp}/textures/ui/rw_${c.id}_choice_${i}.png`] = solidTexture(`#${hex}`);
    });
  }
  const router = "rw_" + c.id + "_screens";
  const file = "ui/" + router + ".json";
  registerContainerUiFile(files, rp, file);
  const widgets = screenWidgets(files, rp, "server_form", router);
  files[rp + "/" + file] = JSON.stringify({
    namespace: "server_form",
    main_screen_content: {
      ...panel,
      controls: [
        {
          server_form_factory: {
            type: "factory",
            control_ids: {
              long_form: "@server_form." + router,
              custom_form: "@server_form.custom_form",
            },
          },
        },
      ],
    },
    [router]: {
      ...panel,
      controls: [
        {
          other_forms: {
            ...panel,
            bindings: where(all(titles.map((t) => "(not (#title_text = '" + t + "'))"))),
            controls: [{ "original@server_form.long_form": {} }],
          },
        },
        ...plans.map((p, i) => screen(p, titles[i], widgets)),
        ...(choices ? [choicePanel(c.id, widgets)] : []),
      ],
    },
    ...widgets.animations,
  });
  if (!plans.length) return;
  const byId = Object.fromEntries(plans.map((p, i) => [p.id, titles[i]]));
  if (c.mode !== "runtime") files[bp + "scripts/main.js"] += '\nimport "./screens.js";\n';
  files[bp + "scripts/screens.js"] = `import { system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
const titles=${JSON.stringify(byId)};
const puzzles=new Set(${JSON.stringify(titles.filter((_, i) => plans[i]?.grid))});
const open=new Set();
async function show(player,title){
  const id=player.id;
  open.add(id);
  try {
    const form=new ActionFormData().title(title).body("请加载配套资源包");
    if(puzzles.has(title))form.button("重试").button("确认");
    else form.button("关闭");
    const response=await form.show(player);
    if(response.cancelationReason==="UserBusy")player.sendMessage("请关闭其他界面后重试。");
    // The client reports a puzzle result, never a trusted authorization decision.
    if(puzzles.has(title)&&!response.canceled)player.sendMessage(response.selection===1?"已解锁":"图案错误，请重试");
  }catch(error){console.warn("Screen UI: "+String(error))}
  finally{open.delete(id)}
}
export function openScreen(player,id){
  if(player?.typeId!=="minecraft:player" || open.has(player.id))return;
  if(Object.prototype.hasOwnProperty.call(titles,id))void show(player,titles[id]);
}
${c.mode === "runtime" ? "" : `system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id==="${c.id}:screen")openScreen(event.sourceEntity,event.message);
});`}
`;
}
