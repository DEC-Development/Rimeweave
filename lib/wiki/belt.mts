import type { Catalog, Entry } from "./catalog.mts";

type Slot = { title: string; id: string; texture?: string; item?: boolean };

/** Debug palette. Selecting a tool never changes the simulation inventory or respawns the actor. */
export function createBelt(data: Catalog) {
  const bar = document.getElementById("belt")!;
  const tile = (id: string, title: string, file = id): Slot => ({
    id: "minecraft:" + id,
    title,
    texture: "textures/blocks/" + file + ".png",
  });
  const defaults = [
    tile("grass_block", "草方块", "grass_block_side"),
    tile("stone", "石头"),
    tile("dirt", "泥土"),
    tile("oak_log", "原木"),
    tile("oak_leaves", "树叶"),
  ];
  let slots: Slot[] = [],
    active = 0;
  function select(index: number) {
    if (!slots[index]) return;
    active = index;
    Array.from(bar.children).forEach((el, i) =>
      el.setAttribute("aria-pressed", String(i === index)),
    );
  }
  function reset(e: Entry, demo: boolean) {
    bar.replaceChildren();
    if (!demo) return;
    slots = [...defaults];
    if (e.kind === "blocks" || e.kind === "items")
      slots.unshift({
        title: e.title,
        id: data.id + ":" + e.id,
        texture: e.texture,
        item: e.kind === "items",
      });
    slots.forEach((slot, i) => {
      const button = document.createElement("button");
      button.title = slot.title + " (" + (i + 1) + ")";
      button.setAttribute("aria-label", button.title);
      if (slot.texture) {
        const img = document.createElement("img");
        img.alt = "";
        img.src = data.textures[slot.texture];
        button.append(img);
      }
      const key = document.createElement("small");
      key.textContent = String(i + 1);
      button.append(key);
      button.onclick = () => {
        select(i);
        button.blur();
      };
      bar.append(button);
    });
    select(0);
  }
  return {
    reset,
    select,
    get current() {
      return slots[active];
    },
    cycle(delta: number) {
      select((active + Math.sign(delta) + slots.length) % slots.length);
    },
    sample(id: string) {
      select(slots.findIndex((s) => s.id === id));
    },
  };
}
