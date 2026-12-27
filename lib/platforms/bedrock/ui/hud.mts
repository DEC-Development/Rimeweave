import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { HudDefinition, Color } from "../../../../sdk/ui/index.mts";
import { layoutHud, progressSteps } from "../../../../sdk/ui/layout.mts";
import {
  hasTitleTextSlot,
  textHeaderBytes,
  textSlotBytes,
  titleHeader,
  titlePacket,
} from "../../../../sdk/ui/title-packet.mts";
import { solidTexture } from "../../../compiler/ui/png.mts";
import { clipStyle, bedrockUiAnimation } from "./ui-animation.mts";

type Control = Record<string, unknown>;
const prefix = (length: number, text = "#text") =>
  length === 0 ? "''" : `(%.${length}s * ${text})`;
const slice = (start: number, length: number) => `(${prefix(start + length)} - ${prefix(start)})`;
const equals = (a: string, b: string) => `(${a} = '${b}')`;
const control = (name: string, value: Control) => ({ [name]: value });
const titleBinding = {
  binding_name: "#hud_title_text_string",
  binding_name_override: "#text",
  binding_type: "global",
  binding_condition: "always",
};
const view = (source: string, target: string) => ({
  binding_type: "view",
  binding_condition: "always",
  source_property_name: source,
  target_property_name: target,
});
const visibleFromTitle = (expression: string) => [titleBinding, view(expression, "#visible")];

/** Inject persistent controls into the HUD root and bind their values to the native title. */
export function bedrockHuds(c: Config, huds: HudDefinition[], files: Files, rp: string) {
  if (!huds.length) return;
  // Suppress transport packets from every SDK pack. Widget bindings still match their own header.
  const { prefix: wire } = titlePacket;
  const colors = new Set<Color>();
  const animations: Record<string, Control> = {};
  function image(color: Color, width: number, height: number, extra: Control = {}): Control {
    colors.add(color);
    return {
      type: "image",
      texture: "textures/rimeweave/hud/" + c.id + "/" + color.slice(1).toLowerCase(),
      size: [width, height],
      keep_ratio: false,
      fill: true,
      anchor_from: "top_left",
      anchor_to: "top_left",
      ...extra,
    };
  }
  const children: Control[] = [];
  const anchor = (value: string) =>
    value
      .replace("top_center", "top_middle")
      .replace("bottom_center", "bottom_middle")
      .replace("center_left", "left_middle")
      .replace("center_right", "right_middle");
  for (const hud of huds) {
    const layout = layoutHud(hud),
      header = titleHeader(c.id, hud.id);
    let cursor = header.length;
    const controls: Control[] = [];
    for (const [i, p] of layout.primitives.entries()) {
      const visible = equals(slice(cursor++, 1), titlePacket.visible);
      const base = {
        size: [p.width, p.height],
        offset: [p.x, p.y],
        anchor_from: "top_left",
        anchor_to: "top_left",
        bindings: visibleFromTitle(visible),
        layer: i + 1,
        ...bedrockUiAnimation("hud", "rw_" + c.id + "_" + hud.id + "_part_" + i, p.animation, [p.x,p.y], animations),
      };
      function bindRatio(property: string) {
        const slot = slice(cursor, titlePacket.ratioBytes);
        cursor += titlePacket.ratioBytes;
        base.bindings.push(view(`(((${slot} - '_') - 100) * 0.01)`, property));
      }
      if (p.clip) {
        Object.assign(base, clipStyle(p.clip));
        bindRatio("#clip_ratio");
      }
      if (p.opacity !== undefined) {
        Object.assign(base, { propagate_alpha: true });
        bindRatio("#alpha");
      }
      if (p.kind === "rect")
        controls.push(control("node_" + i, image(p.color, p.width, p.height, base)));
      else if (p.kind === "image")
        controls.push(
          control("node_" + i, {
            type: "image",
            texture: p.texture.slice(0, -4),
            keep_ratio: false,
            fill: true,
            ...base,
          }),
        );
      else if (p.kind === "text") {
        let text: string;
        let bindings: Control[] | undefined;
        if (hasTitleTextSlot(layout, p)) {
          const slot = "#rw_slot";
          text = "#rw_display_text";
          bindings = [
            titleBinding,
            view(slice(cursor, textSlotBytes), slot),
            view(
              `((${prefix(textHeaderBytes, slot)} - '${titlePacket.lengthPrefix}') - '${titlePacket.lengthPadding}')`,
              "#rw_length",
            ),
            // The encoded value starts with r, so this produces a reset code followed by the full string.
            view(
              `('§' + ((('%.' + (#rw_length + ${textHeaderBytes}) + 's') * ${slot}) - ${prefix(textHeaderBytes, slot)}))`,
              text,
            ),
          ];
          cursor += textSlotBytes;
        } else text = p.prefix + String(p.text) + p.suffix;
        const hex = p.color.slice(1);
        const rgb = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
        controls.push(
          control("node_" + i, {
            type: "panel",
            ...base,
            controls: [
              control("label", {
                type: "label",
                text,
                size: [p.width, p.height],
                text_alignment: p.align,
                ...(bindings ? { bindings } : {}),
                color: rgb,
                alpha: hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1,
                localize: false,
                shadow: p.shadow,
                anchor_from: p.align === "right" ? "right_middle" : "center",
                anchor_to: p.align === "right" ? "right_middle" : "center",
              }),
            ],
          }),
        );
      } else {
        const data = slice(cursor++, 1);
        const segments: Control[] = [control("background", image(p.background, p.width, p.height))];
        for (let step = 1; step <= progressSteps; step++)
          segments.push(
            control(
              "fill_" + step,
              image(p.color, Math.round((p.width * step) / progressSteps), p.height, {
                bindings: visibleFromTitle(
                  equals(data, String.fromCharCode(titlePacket.progressBase + step)),
                ),
                layer: 1,
              }),
            ),
          );
        controls.push(control("node_" + i, { type: "panel", ...base, controls: segments }));
      }
    }
    children.push(
      control("rimeweave_" + c.id + "_" + hud.id, {
        type: "panel",
        size: [layout.width, layout.height],
        offset: layout.offset,
        anchor_from: anchor(layout.anchor),
        anchor_to: anchor(layout.anchor),
        layer: 100,
        bindings: visibleFromTitle(equals(prefix(header.length), header)),
        controls,
        ...bedrockUiAnimation("hud", "rimeweave_" + c.id + "_" + hud.id, hud.animation, layout.offset, animations),
      }),
    );
  }
  files[rp + "/ui/_ui_defs.json"] = JSON.stringify({ ui_defs: ["ui/hud_screen.json"] }, null, 2);
  files[rp + "/ui/hud_screen.json"] = JSON.stringify(
    {
      namespace: "hud",
      ...animations,
      root_panel: {
        modifications: [
          {
            array_name: "controls",
            operation: "insert_front",
            value: children,
          },
        ],
      },
      hud_title_text: {
        modifications: [
          {
            array_name: "bindings",
            operation: "insert_front",
            value: [
              titleBinding,
              {
                binding_type: "view",
                source_property_name: `(not ${equals(prefix(wire.length), wire)})`,
                target_property_name: "#visible",
              },
            ],
          },
        ],
      },
    },
    null,
    2,
  );
  for (const color of colors)
    files[rp + "/textures/rimeweave/hud/" + c.id + "/" + color.slice(1).toLowerCase() + ".png"] =
      solidTexture(color);
}
