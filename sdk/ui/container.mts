import type { HudNode } from "./index.mts";
import type { UiAnimation } from "./animation.mts";

export interface ContainerSlot {
  readonly index: number;
  /** Position in the container's storage area, in logical pixels. */
  readonly x: number;
  readonly y: number;
}

/** Custom presentation of a native block container. Slots retain native item behavior. */
export interface ContainerScreen {
  readonly slots: readonly ContainerSlot[];
  readonly decoration?: HudNode;
  readonly animation?: UiAnimation;
}

export function Slot(index: number, x: number, y: number): ContainerSlot {
  return { index, x, y };
}

export function SlotGrid(
  rows: number,
  columns = 9,
  offset: readonly [number, number] = [0, 0],
  gap = 18,
): ContainerSlot[] {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows * columns > 54
  )
    throw Error("Invalid container slot grid");
  return Array.from({ length: rows * columns }, (_, index) =>
    Slot(index, offset[0] + (index % columns) * gap, offset[1] + Math.floor(index / columns) * gap),
  );
}

export function defineContainerScreen(screen: ContainerScreen): ContainerScreen {
  return screen;
}
