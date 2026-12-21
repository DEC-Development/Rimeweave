import * as T from "three";
import { movement, type Position, type VoxelWorld } from "../../simulator/index.mts";

/** Gameplay never borrows the gallery's orbit target or damping state. */
export function createLook(camera: T.PerspectiveCamera, solid: (id: string) => boolean) {
  let yaw = 0,
    pitch = 0,
    distance = 4.5,
    first = false;
  const forward = new T.Vector3(),
    right = new T.Vector3(),
    boom = new T.Vector3(),
    focus = new T.Vector3(),
    eye = new T.Vector3();
  const keys = new Set<string>();
  let sneak = 0,
    weight = 0,
    lastDistance = 0,
    held = false,
    clearance = Infinity;
  const clamp = T.MathUtils.clamp;
  function reset(p: Position, at?: Position, initialPitch = -0.065) {
    yaw = at ? Math.atan2(p.x - at.x, p.z - at.z) : 0;
    pitch = at ? Math.atan2(p.y + 1.62 - at.y, Math.hypot(p.x - at.x, p.z - at.z)) : initialPitch;
    distance = at ? clamp(Math.hypot(p.x - at.x, p.y + 1.62 - at.y, p.z - at.z), 2, 12) : 5.35;
    weight = sneak = lastDistance = 0;
    clearance = Infinity;
    keys.clear();
    held = false;
  }
  function turn(dx: number, dy: number) {
    yaw -= dx * 0.0026;
    pitch = clamp(pitch - dy * 0.0026, -Math.PI / 2 + 0.008, Math.PI / 2 - 0.008);
  }
  function input() {
    const forward = Number(keys.has("w")) - Number(keys.has("s"));
    return {
      ...movement(yaw, forward, Number(keys.has("d")) - Number(keys.has("a"))),
      stepHeight: 0.6,
      jump: keys.has(" ") || held,
      sneak: keys.has("shift"),
      sprint: forward > 0 && (keys.has("r") || keys.has("double")) && !keys.has("shift"),
    };
  }
  function update(p: Position, world: VoxelWorld, walked: number, dt: number) {
    const ease = 1 - Math.exp(-16 * dt);
    const speed = dt > 0 ? clamp((walked - lastDistance) / (dt * 4.3), 0, 1) : 0;
    weight += (speed - weight) * ease;
    lastDistance = walked;
    const controls = input();
    sneak += (Number(controls.sneak) - sneak) * ease;
    const fov = (first ? 70 : 61) + (controls.sprint ? 6 * weight : 0);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov += dt ? (fov - camera.fov) * ease : fov - camera.fov;
      camera.updateProjectionMatrix();
    }
    camera.rotation.set(pitch, yaw + Math.PI, 0, "YXZ");
    forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    eye.set(p.x, p.y + 1.62 - 0.23 * sneak, p.z);
    const phase = walked * 3.25;
    camera.position.copy(eye);
    if (first) {
      camera.position.addScaledVector(right, 0.022 * weight * Math.sin(phase));
      camera.position.y += 0.028 * weight * Math.sin(phase * 2);
    } else {
      // Both cameras converge at interaction distance. Apply the shoulder
      // offset in view space so looking straight up never flips the camera.
      focus.copy(eye).addScaledVector(forward, 4.3);
      boom.set(1.12, 1.18, distance).applyQuaternion(camera.quaternion);
      const length = boom.length();
      const hit = world.raycast(eye, boom, length + 0.24, (b) => solid(b.id));
      const limit = hit ? clamp(hit.distance - 0.24, 0, length) : length;
      // Retract immediately against a wall. Ease back out when the corner clears.
      clearance = dt && clearance < limit ? clearance + (limit - clearance) * ease : limit;
      camera.position.addScaledVector(boom, clearance / length);
      camera.lookAt(focus);
    }
    return {
      yaw,
      pitch,
      sneak,
      weight,
      phase,
      showBody: !first && camera.position.distanceTo(eye) > 0.72,
    };
  }
  return {
    keys,
    reset,
    turn,
    input,
    update,
    get first() {
      return first;
    },
    set first(value: boolean) {
      first = value;
    },
    queueJump() {
      held = true;
    },
    consumeJump() {
      held = false;
    },
    zoom(delta: number) {
      if (!first) distance = clamp(distance * Math.exp(delta * 0.001), 1.5, 10);
    },
  };
}
