import * as T from "three";

export function createPlayerModel() {
  const box = new T.BoxGeometry();
  const root = new T.Group(),
    head = new T.Group(),
    body = new T.Group();
  const materials = new Map<number, T.MeshLambertMaterial>();
  function part(
    parent: T.Group,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    if (!materials.has(color)) materials.set(color, new T.MeshLambertMaterial({ color }));
    const mesh = new T.Mesh(box, materials.get(color));
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    mesh.castShadow = true;
    parent.add(mesh);
  }
  root.add(body);
  body.position.y = 0.68;
  body.add(head);
  head.position.y = 0.67;
  const skin = 0xefaa78,
    coat = 0x127f82,
    hair = 0x392b35;
  part(body, coat, 0, 0.34, 0, 0.5, 0.68, 0.26);
  part(body, 0x205465, 0, 0.065, 0, 0.505, 0.12, 0.27);
  part(body, 0xf19c43, 0, 0.634, 0, 0.54, 0.1, 0.32);
  part(body, 0x33616b, 0, 0.326, -0.166, 0.38, 0.39, 0.12);
  part(body, 0x794630, 0, 0.394, -0.181, 0.39, 0.15, 0.13);
  part(body, 0xf3ac52, 0, 0.34, -0.253, 0.075, 0.087, 0.02);
  part(head, skin, 0, 0.23, 0, 0.49, 0.49, 0.49);
  part(head, hair, 0, 0.445, 0, 0.51, 0.145, 0.514);
  part(head, hair, 0, 0.232, -0.16, 0.51, 0.31, 0.2);
  part(head, 0x4b3438, 0.12, 0.26, -0.268, 0.13, 0.27, 0.022);
  const limbs: T.Group[] = [];
  for (const side of [-1, 1]) {
    part(head, 0x172238, 0.115 * side, 0.216, 0.25, 0.064, 0.064, 0.015);
    part(head, hair, 0.235 * side, 0.294, 0.035, 0.04, 0.166, 0.21);
    const leg = new T.Group(),
      arm = new T.Group();
    leg.position.set(0.125 * side, 0.68, 0);
    arm.position.set(0.365 * side, 0.57, 0);
    root.add(leg);
    body.add(arm);
    limbs.push(leg, arm);
    part(leg, 0x314569, 0, -0.307, 0, 0.24, 0.612, 0.24);
    part(leg, 0x453042, 0, -0.601, 0.009, 0.245, 0.158, 0.267);
    part(arm, skin, 0, -0.313, 0, 0.217, 0.56, 0.224);
    part(arm, coat, 0, -0.055, 0, 0.232, 0.32, 0.263);
    part(arm, 0x254857, 0, -0.443, 0, 0.225, 0.08, 0.232);
  }
  return {
    root,
    dispose() {
      root.removeFromParent();
      box.dispose();
      materials.forEach((m) => m.dispose());
    },
    walk(phase: number, weight = 1, pitch = 0, crouch = 0, swing = 0) {
      head.rotation.x = -pitch - 0.32 * crouch;
      body.rotation.x = 0.32 * crouch;
      body.position.y = 0.68 - 0.13 * crouch;
      limbs.forEach(
        (m, i) =>
          (m.rotation.x =
            Math.sin(phase) * 0.64 * weight * (i === 0 || i === 3 ? 1 : -1) -
            (i === 1 ? swing : 0) +
            (i % 2 === 0 ? 0.48 * crouch : 0)),
      );
    },
  };
}
