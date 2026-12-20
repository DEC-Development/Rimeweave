/** Names only. Each game resolves these in the active resource pack. */
export const skins = {
  pig: "pig/pig",
  cow: "cow/cow",
  sheep: "sheep/sheep",
  chicken: "chicken",
} as const;
export type Skin = keyof typeof skins;
