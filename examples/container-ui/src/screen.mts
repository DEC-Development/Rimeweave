import { defineContainerScreen, SlotGrid } from "@dec-development/rimeweave/ui";

export const storageScreen = defineContainerScreen({
  slots: SlotGrid(3, 9),
});
