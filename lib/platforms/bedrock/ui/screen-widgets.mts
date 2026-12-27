import { solidTexture } from "../../../compiler/ui/png.mts";
import { animatedControl, bedrockUiAnimation, type JsonControl } from "./ui-animation.mts";
import type { ScreenPlan } from "../../../compiler/ui/screen.mts";
import type { Color } from "../../../../sdk/ui/index.mts";
import type { Files } from "../../../build/artifacts.mts";

export function screenWidgets(files: Files, rp: string, namespace: string, prefix: string) {
  const animations: Record<string, JsonControl> = {};
  function solid(color: Color) {
    const path = "textures/ui/" + prefix + "_" + color.slice(1);
    files[rp + "/" + path + ".png"] ??= solidTexture(color);
    return path;
  }
  function face(
    scope: string,
    key: string,
    size: number[],
    side: ScreenPlan["widgets"][number]["idle"],
  ) {
    return {
      [key]: {
        type: "panel",
        size,
        ...bedrockUiAnimation(
          namespace,
          prefix + "_" + scope + "_" + key,
          side.animation,
          [0, 0],
          animations,
        ),
        controls: side.draw.map((d, j) => {
          const base = {
            size: [d.width, d.height],
            anchor_from: "top_left",
            anchor_to: "top_left",
            offset: [d.x, d.y],
          };
          return {
            ["part_" + j]: animatedControl(
              namespace,
              [prefix, scope, key, j].join("_"),
              d,
              animations,
              d.kind === "text"
                ? {
                    ...base,
                    type: "label",
                    text: d.text,
                    text_alignment: d.align,
                    localize: false,
                    shadow: d.shadow,
                    color: [1, 3, 5].map((k) => parseInt(d.color.slice(k, k + 2), 16) / 255),
                    alpha: d.color.length === 9 ? parseInt(d.color.slice(7), 16) / 255 : 1,
                  }
                : {
                    ...base,
                    type: "image",
                    keep_ratio: false,
                    fill: true,
                    texture: d.kind === "rect" ? solid(d.color) : d.texture.replace(/\.png$/, ""),
                  },
            ),
          };
        }),
      },
    };
  }

  function dot(plan: ScreenPlan, point: ScreenPlan["points"][number], selected: boolean) {
    const side = plan.dots[point.id - 1][selected ? "selected" : "idle"];
    const size = [side.width, side.height];
    return {
      type: "panel",
      anchor_from: "top_left",
      anchor_to: "center",
      offset: [point.x, point.y],
      size,
      layer: selected ? 7 : 4,
      controls: [face(plan.id + "_dot_" + point.id, selected ? "selected" : "idle", size, side)],
    };
  }
  function controls(plan: ScreenPlan) {
    return plan.widgets.map((w, i) => {
      const name = "widget_" + i;
      const size = [w.width, w.height];
      const widgetFace = (key: string, side: typeof w.idle) =>
        face(plan.id + "_" + i, key, size, side);
      const base = { anchor_from: "top_left", anchor_to: "top_left", offset: [w.x, w.y], size };
      if (!w.pressed)
        return {
          [name]: { ...base, type: "panel", layer: 2, controls: [widgetFace("idle", w.idle)] },
        };
      return {
        [name]: {
          ...base,
          type: "button",
          layer: 8,
          hover_enabled: true,
          default_control: "idle",
          hover_control: "over",
          pressed_control: "held",
          button_mappings: [
            {
              from_button_id: "button.menu_select",
              to_button_id: "button.menu_select",
              mapping_type: "pressed",
              button_up_right_of_first_refusal: false,
            },
          ],
          controls: [
            widgetFace("idle", w.idle),
            widgetFace("over", w.idle),
            widgetFace("held", w.pressed),
          ],
        },
      };
    });
  }
  return { controls, dot, solid, animations, background: solid("#091b2bed") };
}
