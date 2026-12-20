import {
  Animated,
  Animate,
  Column,
  defineScreen,
  DragPath,
  EaseOut,
  FadeIn,
  Image,
  Pressable,
  SlideIn,
  Text,
} from "@dec-development/rimeweave/ui";

const hint = Pressable(Text("按住查看提示", { width: 109, align: "center" }), {
  pressed: Animated(
    Text("从左上角画 Z", { width: 109, align: "center", color: "#89f9df" }),
    Animate(4, FadeIn(), SlideIn(0, 3), EaseOut()),
  ),
});

export const lock = defineScreen({
  id: "runes",
  title: "星轨",
  body: Column(
    [
      DragPath({
        sequence: [1, 2, 3, 5, 7, 8, 9],
        dot: ({ selected }) =>
          selected
            ? Image("textures/ui/runes/lit.png", 21, 21)
            : Image("textures/ui/runes/idle.png", 21, 21),
        line: { color: "#68EBD3", width: 3 },
      }),
      hint,
    ],
    { gap: 5 },
  ),
});
