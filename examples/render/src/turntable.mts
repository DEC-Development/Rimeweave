import { render } from "@dec-development/rimeweave/render";
import { vec } from "@dec-development/rimeweave/runtime";

export function turntable() {
  const scene = render.scene({ interval: 2 });
  const cube = scene.box({
    size: vec.of(1.2, 1.2, 1.2),
    material: "minecraft:grass_block",
    rotation: vec.of(-20, 35, 0),
  });

  scene.onFrame(({ delta, seconds }) => {
    cube.rotation.y += delta * 45;
    cube.position = vec.of(0, Math.sin(seconds * 2) * 0.12, 0);
  });
  return scene;
}
