import { render } from "@dec-development/rimeweave/render";
import { vec, type Player } from "@dec-development/rimeweave/runtime";

export function lookingGlass(player: Player) {
  const { x, z } = player.viewDirection;
  const forward = Math.hypot(x, z) > 0.001 ? vec.normalize(vec.of(x, 0, z)) : vec.of(0, 0, 1);
  const eye = player.eyePosition;
  const ahead = (distance: number) => vec.add(eye, vec.scale(forward, distance));

  return render.portal({
    entrance: {
      position: ahead(3),
      direction: vec.scale(forward, -1),
      size: [3, 2],
    },
    exit: {
      dimension: player.dimension,
      position: ahead(9),
      direction: forward,
    },
  });
}
