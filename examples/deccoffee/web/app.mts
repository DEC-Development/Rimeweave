import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  Simulation,
  SimulationClock,
  VoxelWorld,
  type ModelGeometry,
  type VoxelBlock,
} from "@dec-development/rimeweave/simulator";
import { createModel } from "@dec-development/rimeweave/simulator/three";
import { lighting } from "./light.mts";
import { atlasMaterial, fixtures } from "./materials.mts";
import { sunlight } from "./sky.mts";

const el = (id: string) => document.getElementById(id)!;
type MapData = {
  world: { blocks: VoxelBlock[]; spawn: T.Vector3Like };
  models: Record<string, ModelGeometry>;
  meta: Record<
    string,
    [string, false | import("@dec-development/rimeweave/simulator").CollisionBox, number, number]
  >;
  tex: string;
  tiles: string[];
};
async function openMap() {
  const bin = atob(el("data").textContent!);
  const stream = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const { world, models, meta, tex, tiles }: MapData = await new Response(stream).json();
  const voxels = new VoxelWorld(world.blocks);
  const sim = new Simulation({
    world: voxels,
    spawn: world.spawn,
    solid: (id) => meta[id.split(":")[1]][1],
  });
  const clock = new SimulationClock(sim);
  const renderer = new T.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  const pixelRatio = () =>
    Math.min(devicePixelRatio, 1.5, Math.sqrt(2304000 / (innerWidth * innerHeight)));
  renderer.setPixelRatio(pixelRatio());
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  document.body.append(canvas);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(54, 1, 0.035, 240);
  const orbit = new OrbitControls(camera, canvas);
  orbit.maxDistance = 110;
  orbit.minDistance = 0.25;
  const texture = await new T.TextureLoader().loadAsync(tex);
  texture.colorSpace = T.SRGBColorSpace;
  texture.magFilter = texture.minFilter = T.NearestFilter;
  const { surface, channels, deck } = atlasMaterial(texture, tiles);
  const sky = new T.HemisphereLight(0xd1e5ff, 0xffe2c8, 2.8);
  const sun = new T.DirectionalLight(0xffedcb, 3.2);
  sun.position.copy(sunlight).multiplyScalar(43);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -21,
    right: 21,
    top: 21,
    bottom: -21,
    near: 1,
    far: 90,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.02;
  scene.add(sky, sun);
  const lampPower = (i: number) => (i >= 9 ? 2.2 : i === 1 ? 2.8 : 11);
  const lamps = fixtures.map((p, i) => {
    const lamp = new T.PointLight(0xffd8a0, lampPower(i), 5.6, 1.75);
    lamp.position.copy(p);
    scene.add(lamp);
    return lamp;
  });
  const parts = new Map<string, VoxelBlock[]>();
  for (const b of voxels.blocks()) {
    const id = b.id.split(":")[1];
    if (!parts.has(id)) parts.set(id, []);
    parts.get(id)!.push(b);
  }
  const layers = new Map<number, T.BufferGeometry[]>();
  const forest = new T.Group();
  scene.add(forest);
  // Draw the opaque interior first so leaves behind the walls fail the depth test.
  forest.renderOrder = 2;
  const groves: { mesh: T.InstancedMesh; x: number; z: number }[] = [];
  const base = new T.Mesh(
    new T.BoxGeometry(110, 1, 101),
    new T.MeshLambertMaterial({ color: 0x43382c }),
  );
  base.position.set(1, -1.5, 0.5);
  scene.add(base);
  for (const [id, blocks] of parts) {
    const model = createModel(models[id], texture);
    const shape = new T.BufferGeometry();
    model.root.traverse((obj) => {
      if (obj instanceof T.Mesh) shape.copy(obj.geometry).applyMatrix4(obj.matrixWorld);
    });
    model.dispose();
    if (id.startsWith("piece_")) {
      for (const b of blocks) {
        if (!layers.has(b.y)) layers.set(b.y, []);
        layers.get(b.y)!.push(shape.clone().translate(b.x + 0.5, b.y, b.z + 0.5));
      }
      shape.dispose();
    } else {
      const trees = id.startsWith("bough") || id === "stem";
      // Keep culling local instead of submitting the entire 62k-block forest every frame.
      const clusters = new Map<number, VoxelBlock[]>();
      for (const b of blocks) {
        const key = trees ? Math.floor(b.x / 12) * 32 + Math.floor(b.z / 12) : 0;
        if (!clusters.has(key)) clusters.set(key, []);
        clusters.get(key)!.push(b);
      }
      const mat = new T.Matrix4();
      for (const group of clusters.values()) {
        const mesh = new T.InstancedMesh(shape, surface, group.length);
        group.forEach((b, i) =>
          mesh.setMatrixAt(i, mat.makeTranslation(b.x + 0.5, b.y, b.z + 0.5)),
        );
        mesh.receiveShadow = true;
        mesh.castShadow = trees;
        (trees ? forest : scene).add(mesh);
        if (trees)
          groves.push({
            mesh,
            x: Math.floor(group[0].x / 12) * 12 + 6,
            z: Math.floor(group[0].z / 12) * 12 + 6,
          });
      }
    }
  }
  const floors = new Map<number, T.Mesh>();
  for (const [level, chunks] of layers) {
    const mesh = new T.Mesh(mergeGeometries(chunks), surface);
    mesh.receiveShadow = mesh.castShadow = true;
    scene.add(mesh);
    floors.set(level, mesh);
    chunks.forEach((g) => g.dispose());
  }
  layers.clear();
  const views: [string, number[], number[], number][] = [
    ["正门", [17.5, 4.8, 2.8], [7, 4, 0.15], 100],
    ["咖啡吧", [6.4, 2.25, 1.4], [1.8, 1.5, -2.7], 100],
    ["二楼", [3, 6.8, 3.3], [-4, 6.2, -1.3], 100],
    ["剖面", [12, 18, 14], [0, 1, 0], 4],
    ["全景", [39, 58, 45], [4, 0, 0], 100],
    ["林间", [14, 1.7, 1], [19, 13, 3], 100],
    ["露台", [18.5, 4, 3.8], [13.9, 1.15, 0], 100],
    [
      "漫游",
      [world.spawn.x, world.spawn.y + 1.62, world.spawn.z],
      [0, world.spawn.y + 1.62, world.spawn.z],
      100,
    ],
  ];
  let walking = false,
    yaw = -Math.PI / 2,
    pitch = 0,
    night = false,
    cut = 100;
  const keys = new Set<string>();
  const buttons = views.map(([title, eye, at, height], index) => {
    const btn = document.createElement("button");
    btn.textContent = title;
    btn.onclick = () => {
      const changeCut = cut !== height;
      walking = index === views.length - 1;
      cut = height;
      orbit.enabled = !walking;
      orbit.maxPolarAngle = Math.PI * (at[1] > eye[1] ? 0.98 : 0.505);
      el("aim").hidden = !walking;
      buttons.forEach((b) => b.classList.toggle("active", b === btn));
      camera.position.fromArray(eye);
      orbit.target.fromArray(at);
      camera.lookAt(orbit.target);
      camera.fov = walking ? 73 : index === 4 || index === 6 ? 66 : 54;
      camera.updateProjectionMatrix();
      for (const [y, mesh] of floors) mesh.visible = y < cut;
      forest.visible = index !== 3;
      keys.clear();
      if (walking) {
        Object.assign(sim.player, world.spawn, { vertical: 0 });
        clock.reset();
        prev = performance.now();
        yaw = -Math.PI / 2;
        pitch = 0;
      }
      el("help").textContent = walking
        ? "WASD 行走　Shift 疾跑　空格跳跃　拖动转向"
        : "拖动旋转　滚轮缩放　WASD 漫游　点击查看方块";
      el("picked").hidden = true;
      if (changeCut) renderer.shadowMap.needsUpdate = true;
      if (!walking) orbit.update();
      redraw();
    };
    el("views").append(btn);
    return btn;
  });
  el("sun").onclick = () => {
    night = !night;
    sky.intensity = night ? 1.75 : 2.8;
    sky.color.setHex(night ? 0xb6ceff : 0xd1e5ff);
    sun.intensity = night ? 0.38 : 3.2;
    sun.color.setHex(night ? 0xcfdfff : 0xffedcb);
    lamps.forEach((l, i) => (l.intensity = lampPower(i) * (night ? 1.3 : 1)));
    el("sun").textContent = night ? "切换晴天" : "切换暮色";
    redraw();
  };
  const light = lighting(renderer, scene, camera, world.blocks, models, texture, channels, deck);
  let traced = true,
    dirty = true;
  el("ray").onclick = () => {
    traced = !traced;
    el("ray").textContent = traced ? "光追 · 开" : "光追 · 关";
    redraw();
  };
  function redraw() {
    dirty = true;
  }
  // Coalesce pointer events and the player update into one view per display frame.
  function render(ms: number) {
    if (!dirty && (!traced || light.finished())) return;
    const { x, z } = camera.position;
    const indoor =
      walking &&
      (traced || !renderer.shadowMap.needsUpdate) &&
      Math.abs(x) < 7.4 &&
      Math.abs(z) < 4.5;
    for (const g of groves) g.mesh.visible = !indoor || (g.x - x) ** 2 + (g.z - z) ** 2 < 28 ** 2;
    light.render(ms, night, cut, dirty, traced);
    dirty = false;
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(innerWidth, innerHeight);
    redraw();
  }
  let down = [0, 0];
  canvas.addEventListener("pointerdown", (e) => {
    down = [e.clientX, e.clientY];
    if (walking) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (walking && e.buttons) {
      yaw += e.movementX * 0.005;
      pitch = T.MathUtils.clamp(pitch - e.movementY * 0.005, -1.48, 1.48);
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const dir = new T.Vector3(
      (e.clientX / innerWidth) * 2 - 1,
      1 - (e.clientY / innerHeight) * 2,
      0.5,
    )
      .unproject(camera)
      .sub(camera.position);
    const hit = voxels.raycast(
      camera.position,
      dir,
      150,
      (b) => b.y < cut && (forest.visible || !/(bough\d|stem)$/.test(b.id)),
    );
    el("picked").hidden = !hit;
    if (hit) {
      const { x, y, z, id } = hit.block;
      el("picked").textContent = meta[id.split(":")[1]][0] + "　" + [x, y, z].join(" / ");
    }
  });
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!walking && /^Key[WASD]$/.test(e.code)) buttons.at(-1)!.click();
    keys.add(e.code);
    if (walking && e.code === "Space") e.preventDefault();
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => keys.clear());
  let prev = performance.now();
  function move(ms: number) {
    if (!walking) {
      prev = ms;
      return;
    }
    const dt = T.MathUtils.clamp((ms - prev) / 1000, 0, 0.15);
    prev = ms;
    const f = +keys.has("KeyW") - +keys.has("KeyS"),
      r = +keys.has("KeyD") - +keys.has("KeyA");
    clock.advance(dt, {
      x: f * Math.sin(yaw) + r * Math.cos(yaw),
      z: -f * Math.cos(yaw) + r * Math.sin(yaw),
      jump: keys.has("Space"),
      sprint: keys.has("ShiftLeft") || keys.has("ShiftRight"),
      stepHeight: 0.6,
    });
    if (sim.player.y < -6) {
      Object.assign(sim.player, world.spawn, { vertical: 0 });
      clock.reset();
    }
    const p = clock.player;
    if (
      camera.position.x !== p.x ||
      camera.position.y !== p.y + 1.62 ||
      camera.position.z !== p.z ||
      camera.rotation.x !== pitch ||
      camera.rotation.y !== -yaw
    ) {
      camera.position.copy(p);
      camera.position.y += 1.62;
      camera.rotation.set(pitch, -yaw, 0, "YXZ");
      redraw();
    }
  }
  function frame(ms: number) {
    move(ms);
    render(ms);
    requestAnimationFrame(frame);
  }
  orbit.addEventListener("change", redraw);
  addEventListener("resize", resize);
  renderer.shadowMap.needsUpdate = true;
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  buttons[0].click();
  render(performance.now());
  el("loading").hidden = true;
  requestAnimationFrame(frame);
}
openMap().catch((e) => {
  el("loading").textContent = "无法打开地图 · " + e.message;
  console.error(e);
});
