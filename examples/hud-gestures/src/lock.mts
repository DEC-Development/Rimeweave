import { Reveal } from "../../shared/reveal.mts";
import {
  component,
  Column,
  defineScreen,
  DragPath,
  Image,
  Pressable,
  Text,
} from "@dec-development/rimeweave/ui";

const Hint = component(() =>
  Pressable(Text("按住查看提示", { width: 109, align: "center" }), {
    pressed: Reveal(Text("从左上角画 Z", { width: 109, align: "center", color: "#89f9df" }), {
      duration: 4,
      fromY: 3,
    }),
  }),
);

export const lock = defineScreen({
  id: "runes",
  title: "星轨",
  render: () =>
    Column(
      [
        DragPath({
          sequence: [1, 2, 3, 5, 7, 8, 9],
          dot: ({ selected }) =>
            selected
              ? Image("textures/ui/runes/lit.png", 21, 21)
              : Image("textures/ui/runes/idle.png", 21, 21),
          line: { color: "#68EBD3", width: 3 },
        }),
        Hint(),
      ],
      { gap: 5 },
    ),
});
