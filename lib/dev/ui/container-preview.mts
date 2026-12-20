import type { Composition } from "../../../sdk/ui/composition.mts";
import type { Config } from "../../project/types.mts";
import { discoverDeclarations } from "../../compiler/declarations.mts";
import { containerFrame, containerScreenLayout, validateContainerScreen } from "../../compiler/ui/container.mts";
import type { HudState } from "../../../sdk/ui/index.mts";
import { screenHud } from "../../../sdk/ui/container.mts";
import { assertHudGeometry, hudGeometrySignature, layoutHud, mergeHudState, resolveHud } from "../../../sdk/ui/layout.mts";
import type { HudDraw, HudFrame } from "../../../sdk/ui/layout.mts";

export interface ContainerPreview {
  id: string;
  state: HudState;
  render(patch: HudState, composition?: Composition, tick?: number): HudDraw[];
  frame: HudFrame & { animatedDraw: HudDraw[]; foregroundDraw: HudDraw[] };
}

type ContainerDraw = HudDraw & { vanilla?: { slice?: number; border?: number }; vanillaText?: boolean };

export async function compileContainerPreviews(c: Config, vanillaAssets = false, inputs?: Set<string>): Promise<ContainerPreview[]> {
  const declarations = await discoverDeclarations(c, undefined, inputs);
  return declarations.blocks
    .filter((block) => block.container?.screen)
    .map((block) => {
      validateContainerScreen(c, block);
      const layout = containerScreenLayout(block),
        rows = block.container!.rows,
        id = "container:" + block.id;
      const frame = containerFrame(rows), { width, height } = frame;
      const rect = (x: number, y: number, width: number, height: number, color: `#${string}`): HudDraw => ({ kind: "rect", x, y, width, height, color });
      const draw: ContainerDraw[] = [
        ...(vanillaAssets ? [{ kind: "image" as const, x: 0, y: 0, width, height, texture: "textures/ui/dialog_background_opaque.png", vanilla: { slice: 4, border: 4 } }] : [
          rect(0, 0, width, height, "#454545"),
          rect(1, 1, width - 2, height - 2, "#ffffff"),
          rect(3, 3, width - 4, height - 4, "#555555"),
          rect(3, 3, width - 6, height - 6, "#c6c6c6"),
        ]),
        {
          kind: "text",
          ...frame.title,
          width: 160,
          height: 10,
          color: "#4d4d4d",
          text: block.container!.title ?? block.displayName ?? block.id,
          shadow: false,
          align: "left",
          vanillaText: vanillaAssets,
        },
        {
          kind: "text",
          ...frame.inventoryTitle,
          width: 160,
          height: 10,
          color: "#4d4d4d",
          text: "Inventory",
          shadow: false,
          align: "left",
          vanillaText: vanillaAssets,
        },
        vanillaAssets
          ? { kind: "image", x: width - 20, y: 5, width: 15, height: 15, texture: "textures/ui/close_button_default.png", vanilla: {} }
          : { kind: "text", x: width - 20, y: 5, width: 15, height: 15, text: "×", color: "#4d4d4d", shadow: false, align: "center" },
      ];
      const foregroundDraw: ContainerDraw[] = [];
      function slot(x: number, y: number) {
        if (vanillaAssets) foregroundDraw.push({ kind: "image", x, y, width: 18, height: 18, texture: "textures/ui/cell_image.png", vanilla: { slice: 2, border: 1 } });
        else foregroundDraw.push(rect(x,y,18,18,"#ffffff"), rect(x,y,17,17,"#555555"), rect(x+1,y+1,16,16,"#8b8b8b"));
      }
      for (const s of layout.slots) slot(frame.storage.x + s.x, frame.storage.y + s.y);
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 9; col++) slot(frame.inventory.x + col * 18, frame.inventory.y + row * 18);
      for (let col = 0; col < 9; col++) slot(frame.hotbar.x + col * 18, frame.hotbar.y);
      // Sample the same flat sprite the form will use for the block in the hotbar.
      if (block.inventoryIcon) foregroundDraw.push({
        kind: "image", x: frame.hotbar.x + 1, y: frame.hotbar.y + 1, width: 16, height: 16,
        texture: block.inventoryIcon.replace(/\.png$/, "") + ".png",
      });
      const hud = screenHud(block.container!.screen!);
      const signature = hud.render ? hudGeometrySignature(layoutHud(hud)) : undefined;
      function render(patch: HudState, composition?: Composition, tick?: number) {
        const state = mergeHudState(hud, hud.state, patch);
        let draw = layout.decoration;
        if (signature) {
          const next = layoutHud(hud, state, undefined, composition, tick);
          assertHudGeometry(next, signature);
          draw = resolveHud(next, state).draw;
        }
        return draw.map(node => ({ ...node, x: node.x + frame.storage.x, y: node.y + frame.storage.y, vanillaText: vanillaAssets && node.kind === "text" }));
      }
      return {
        id,
        state: hud.state,
        render,
        frame: {
          id,
          anchor: "center",
          offset: [0, 0],
          width,
          height,
          draw,
          foregroundDraw,
          animatedDraw: render({}),
          animation: layout.animation,
        },
      };
    });
}
