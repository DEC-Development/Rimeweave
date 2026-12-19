import {
  defineContainerScreen,
  Column,
  Text,
  Rect,
  SlotGrid,
  Animate,
  FadeIn,
  SlideIn,
  EaseOut,
} from "@dec-development/rimeweave/ui";

export const storageScreen = defineContainerScreen({
  slots: SlotGrid(1, 9, [0, 18]),
  decoration: Column(
    [
      Text("EXPEDITION SUPPLIES", { width: 162, height: 16, color: "#a8ddff", align: "center" }),
      Rect("#19344b", 162, 18),
      Text("Store and retrieve equipment", {
        width: 162,
        height: 16,
        color: "#dceaf3",
        align: "center",
      }),
    ],
    { gap: 2, background: "#142433" },
  ),
  animation: Animate(12, FadeIn(), SlideIn(0, -4), EaseOut()),
});
