import { render, type PortalScene } from "@dec-development/rimeweave/render";
import {
  system,
  world,
  vec,
  type Dimension,
  type Player,
  type Vector3,
} from "@dec-development/rimeweave/runtime";

const width = 3,
  height = 3;
const chest = vec.of(0, 0.9, 0);
const key = "minecraft:amethyst_shard";

interface Gate {
  position: Vector3;
  direction: Vector3;
  color: number;
}

// The trim belongs to the exit scene. It shares the camera's perspective,
// and leaves the actual blocks on both sides untouched.
function frame(scene: PortalScene, exit: Gate, color: number) {
  const { position, direction } = exit;
  const right = vec.of(-direction.z, 0, direction.x);
  const yaw = (Math.atan2(direction.x, direction.z) * 180) / Math.PI;
  function bar(x: number, y: number, w: number, h: number, material: number) {
    scene.box({
      position: vec.add(
        vec.add(position, vec.scale(right, x)),
        vec.add(vec.of(0, y, 0), vec.scale(direction, 0.025)),
      ),
      rotation: vec.of(0, yaw, 0),
      size: vec.of(w, h, 0.035),
      material,
    });
  }
  for (const sign of [-1, 1]) {
    bar(sign * (width / 2 - 0.045), 0, 0.09, height, 0x272343);
    bar(0, sign * (height / 2 - 0.045), width - 0.18, 0.09, 0x272343);
    bar(sign * (width / 2 - 0.11), 0, 0.04, height - 0.18, color);
    bar(0, sign * (height / 2 - 0.11), width - 0.26, 0.04, color);
    for (const y of [-1, 1]) {
      bar(sign * (width / 2 - 0.19), y * (height / 2 - 0.19), 0.12, 0.12, 0xffedba);
    }
  }
}

function link(dimension: Dimension, from: Gate, to: Gate) {
  const scene = render.portal({
    entrance: { position: from.position, direction: from.direction, size: [width, height] },
    exit: { dimension, position: to.position, direction: to.direction },
    resolution: [112, 112],
    interval: 2,
    maxTiles: 224,
    region: { size: vec.of(15, 9, 15), blocksPerFrame: 512 },
  });
  frame(scene, to, from.color);
  return scene;
}

const air = new Set(["minecraft:air", "minecraft:cave_air", "minecraft:void_air"]);
export function clearLanding(dimension: Dimension, p: Vector3, floor: number) {
  // Test the player's footprint, not just the single block under their centre.
  if (p.y < floor - 0.001 || p.y > floor + height - 1.8) return false;
  for (let x = Math.floor(p.x - 0.3); x <= Math.floor(p.x + 0.3); x++) {
    for (let z = Math.floor(p.z - 0.3); z <= Math.floor(p.z + 0.3); z++) {
      const ground = dimension.getBlock(vec.of(x, floor - 1, z));
      if (
        !ground ||
        air.has(ground.typeId) ||
        /water|lava|fire|powder_snow|magma|cactus|campfire|portal|berries|pointed_dripstone/.test(
          ground.typeId,
        )
      )
        return false;
      for (let y = floor; y < Math.ceil(p.y + 1.8); y++) {
        const block = dimension.getBlock(vec.of(x, y, z));
        if (!block || !air.has(block.typeId) && !/:(short_grass|tall_grass|fern|large_fern)$/.test(block.typeId)) return false;
      }
    }
  }
  return true;
}

export function gates(owner: Player) {
  const dimension = owner.dimension;
  const { x, z } = owner.viewDirection;
  const forward = Math.hypot(x, z) > 0.001 ? vec.normalize(vec.of(x, 0, z)) : vec.of(0, 0, 1);
  const floor = Math.floor(owner.position.y + 0.001);
  const center = vec.of(owner.position.x, floor + height / 2, owner.position.z);
  const front = {
    position: vec.add(center, vec.scale(forward, 3)),
    direction: vec.scale(forward, -1),
    color: 0x39eee1,
  };
  const back = { position: vec.add(center, vec.scale(forward, -4)), direction: forward, color: 0xffb540 };
  const outbound = link(dimension, front, back);
  const inbound = link(dimension, back, front);
  let visible: PortalScene | undefined;
  let previous = vec.add(owner.position, chest);
  let timer: number | undefined;

  function face(player: Player) {
    const alignment = vec.dot(player.viewDirection, forward);
    if (visible && Math.abs(alignment) < 0.08) return;
    const next = alignment >= 0 ? outbound : inbound;
    if (next === visible) return;
    visible?.hide(player);
    visible = next;
    visible.show(player);
  }

  function update() {
    const player = world.getPlayer(owner.id);
    if (!player || player.dimension.id !== dimension.id || player.equipment.get("mainhand")?.typeId !== key)
      return;
    face(player);
    const current = vec.add(player.position, chest);
    const start = previous;
    previous = current;
    if (vec.distance(start, current) > 3) return;
    const out = outbound.crossing(start, current);
    const hit = out ?? inbound.crossing(start, current);
    if (!hit || Math.abs(hit.horizontal) > width / 2 - 0.4 || Math.abs(hit.vertical) > height / 2 - 0.89)
      return;
    const exit = out ? back : front;
    const feet = vec.subtract(hit.position, chest);
    const landing = vec.add(feet, vec.scale(exit.direction, 0.45));
    if (!clearLanding(dimension, landing, floor)) {
      player.actionBar("出口被挡住或没有落脚点，换到平地重新拿起碎片");
      return;
    }
    const velocity = player.velocity;
    // The two gates face each other, so the current look direction is preserved.
    player.teleport({ ...landing, dimension: dimension.id });
    previous = vec.add(landing, chest);
    player.velocity = hit.transform(velocity);
  }
  return {
    show(player: Player) {
      face(player);
      player.actionBar("前后各一扇门 · 直走穿过，转身走回 · 收起碎片关闭");
      timer = system.runInterval(update, 1);
    },
    dispose() {
      if (timer !== undefined) system.clearRun(timer);
      outbound.dispose();
      inbound.dispose();
    },
  };
}
