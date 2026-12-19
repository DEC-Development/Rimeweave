import type { Config } from "../../project/types.mts";
import { discoverDeclarations } from "../../compiler/declarations.mts";
import { containerScreenLayout, validateContainerScreen } from "../../compiler/ui/container.mts";
import type { HudDraw, HudFrame } from "../../../sdk/ui/layout.mts";

export interface ContainerPreview {
  id: string;
  state: Record<string, never>;
  frame: HudFrame & { animatedDraw: HudDraw[]; foregroundDraw: HudDraw[] };
}

export async function compileContainerPreviews(c: Config): Promise<ContainerPreview[]> {
  const declarations = await discoverDeclarations(c);
  return declarations.blocks
    .filter((block) => block.container?.screen)
    .map((block) => {
      validateContainerScreen(c, block);
      const layout = containerScreenLayout(block),
        rows = block.container!.rows,
        id = "container:" + block.id;
      const height = 114 + rows * 18;
      const draw: HudDraw[] = [
        { kind: "rect", x: 0, y: 0, width: 176, height, color: "#29313a" },
        {
          kind: "text",
          x: 8,
          y: 5,
          width: 160,
          height: 11,
          color: "#e6edf3",
          text: block.container!.title ?? block.displayName ?? block.id,
          shadow: false,
          align: "left",
        },
        {
          kind: "text",
          x: 8,
          y: height - 94,
          width: 160,
          height: 11,
          color: "#e6edf3",
          text: "Inventory",
          shadow: false,
          align: "left",
        },
      ];
      const foregroundDraw: HudDraw[] = [];
      function slot(x: number, y: number) {
        foregroundDraw.push(
          { kind: "rect", x: x - 1, y: y - 1, width: 18, height: 18, color: "#5a6875" },
          { kind: "rect", x, y, width: 16, height: 16, color: "#101820" },
        );
      }
      for (const s of layout.slots) slot(8 + s.x, 18 + s.y);
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 9; col++) slot(8 + col * 18, rows * 18 + 31 + row * 18);
      for (let col = 0; col < 9; col++) slot(8 + col * 18, rows * 18 + 89);
      return {
        id,
        state: {},
        frame: {
          id,
          anchor: "center",
          offset: [0, 0],
          width: 176,
          height,
          draw,
          foregroundDraw,
          animatedDraw: layout.decoration.map((node) => ({
            ...node,
            x: node.x + 8,
            y: node.y + 18,
          })),
          animation: layout.animation,
        },
      };
    });
}
