import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createModel, createTerrain, createPlayerModel } from "../../simulator/three.mts";
import { portraits } from "./portraits.mts";
import { createBelt } from "./belt.mts";
import { createLook } from "./look.mts";
import { foliage } from "./foliage.mts";
import {
  Simulation,
  SimulationClock,
  ticksPerSecond,
  VoxelWorld,
  type Position,
} from "../../simulator/index.mts";
import type { Catalog, Entry, Clip } from "./catalog.mts";

const box = new T.BoxGeometry();
const v = (p: Position) => new T.Vector3(p.x, p.y, p.z);
function landscape() {
  const scenery = new T.Group();
  let seed = 197;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const shapes: { pos: T.Matrix4; color: T.Color }[] = [];
  function voxel(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    const pos = new T.Matrix4().makeScale(w, h, d);
    pos.setPosition(x, y + h / 2, z);
    shapes.push({ pos, color: new T.Color(color) });
  }
  function pine(x: number, y: number, z: number, s: number) {
    voxel(x, y, z, 0.28 * s, 2.4 * s, 0.28 * s, 0x594543);
    for (let i = 0; i < 4; i++) {
      const size = s * (1.85 - i * 0.41);
      voxel(
        x,
        y + s * (0.72 + i * 0.58),
        z,
        size,
        s * 0.73,
        size,
        [0x205454, 0x286765, 0x35786b, 0x70a280][i],
      );
    }
  }
  for (let i = 0; i < 155; i++) {
    const a = i * 2.4,
      r = 15 + random() * 42;
    const x = Math.round(Math.sin(a) * r),
      z = Math.round(Math.cos(a) * r);
    const height = Math.round(1 + random() * r * 0.27);
    voxel(x, -5, z, 4, height, 4, 0x526f86);
    voxel(x, height - 5, z, 4, 0.65, 4, height > 9 ? 0xd9eced : 0x599287);
    if (random() < 0.75) pine(x, height - 4.35, z, 0.75 + random() * 0.93);
  }
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4;
    voxel(
      Math.sin(a) * 30,
      7 + random() * 8,
      Math.cos(a) * 30,
      3 + random() * 9,
      0.4 + random(),
      2 + random() * 2,
      0xffedd2,
    );
  }
  const instances = new T.InstancedMesh(box, new T.MeshLambertMaterial(), shapes.length);
  shapes.forEach(({ pos, color }, i) => {
    instances.setMatrixAt(i, pos);
    instances.setColorAt(i, color);
  });
  scenery.add(instances);
  const water = new T.Mesh(
    new T.PlaneGeometry(250, 250),
    new T.MeshBasicMaterial({ color: 0x468ca3 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -2.8;
  scenery.add(water);
  return scenery;
}
function island() {
  const world = new VoxelWorld();
  for (let x = -10; x < 10; x++)
    for (let z = -10; z < 10; z++) {
      const r = Math.hypot(x + 0.5, z + 0.5);
      if (r > 9.7) continue;
      const height = r < 5 || r > 8 ? 0 : Math.floor(Math.sin(x * 7 + z * 3) * 0.8 + 0.85);
      for (let y = -3; y < height; y++)
        world.setBlock(
          x,
          y,
          z,
          "minecraft:" + (y === height - 1 ? "grass_block" : y === height - 2 ? "dirt" : "stone"),
        );
      if (
        [
          [5, 4],
          [-6, 3],
          [-4, 7],
          [7, -2],
          [-7, -4],
          [4, -7],
        ].some(([a, b]) => x === a && z === b)
      ) {
        for (let y = 0; y < 4; y++) world.setBlock(x, height + y, z, "minecraft:oak_log");
        for (let y = 3; y <= 5; y++) {
          const radius = y === 5 ? 1 : 2;
          for (let a = -radius; a <= radius; a++)
            for (let b = -radius; b <= radius; b++)
              if (Math.abs(a) + Math.abs(b) <= radius + 1 && (a || b || y > 3))
                world.setBlock(x + a, height + y, z + b, "minecraft:oak_leaves");
        }
      }
    }
  return world;
}

export function createStage(
  container: HTMLElement,
  data: Catalog,
  notify: (message: string) => void,
) {
  const renderer = new T.WebGLRenderer({
    antialias: false,
    alpha: true,
    powerPreference: "high-performance",
  });
  const belt = createBelt(data);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  container.append(renderer.domElement);
  const camera = new T.PerspectiveCamera(39, 1, 0.05, 180);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 2.6;
  controls.maxDistance = 36;
  controls.maxPolarAngle = Math.PI * 0.55;
  const scene = new T.Scene();
  // A world-space sky keeps the horizon level with the terrain while looking up or down.
  const dome = new T.Mesh(
    new T.SphereGeometry(135, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 direction;
      void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec3 direction;
      void main(){
        vec3 d=normalize(direction);
        vec3 sky=mix(vec3(.287,.558,.694),vec3(.057,.228,.662),smoothstep(.0,.74,d.y));
        float sun=max(0.,dot(d,normalize(vec3(.5,.58,-.46))));
        sky+=vec3(.74,.56,.34)*pow(sun,20.)+vec3(.9)*smoothstep(.996,.997,sun);
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  dome.renderOrder = 2;
  scene.add(dome);
  scene.fog = new T.Fog(0x92c5d9, 9, 38);
  const light = new T.DirectionalLight(0xffecd4, 2.05);
  light.position.set(9, 15, -6);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  Object.assign(light.shadow.camera, {
    left: -12,
    right: 12,
    top: 12,
    bottom: -12,
    near: 0.1,
    far: 55,
  });
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.018;
  const sky = new T.HemisphereLight(0xeafaff, 0xe2caa7, 1.95);
  const horizon = landscape();
  const placeholder = createPlayerModel();
  const terrain = new T.Group(),
    subject = new T.Group(),
    player = createPlayerModel();
  scene.add(light, sky, horizon, terrain, subject, player.root);
  const textures = new Map<string, T.Texture>();
  const loader = new T.TextureLoader();
  function image(key: string) {
    if (!textures.has(key)) {
      const t = loader.load(data.textures[key]);
      t.magFilter = T.NearestFilter;
      t.minFilter = T.NearestMipmapLinearFilter;
      t.colorSpace = T.SRGBColorSpace;
      textures.set(key, t);
    }
    return textures.get(key)!;
  }
  const thumbs = portraits(renderer, image);
  const mats = new Map<string, T.MeshLambertMaterial>();
  const custom = new Map(
    data.entries.filter((e) => e.kind === "blocks").map((e) => [data.id + ":" + e.id, e]),
  );
  function tile(name: string) {
    const path = "textures/blocks/" + name + ".png";
    if (!mats.has(path))
      mats.set(
        path,
        new T.MeshLambertMaterial({
          map: image(path),
          alphaTest: 0.4,
          side: /^(grass_[35]|rose|dandelion_)/.test(name) ? T.DoubleSide : T.FrontSide,
        }),
      );
    return mats.get(path)!;
  }
  function block(id: string) {
    const item = custom.get(id),
      key = item?.texture;
    if (key) {
      if (!mats.has(key))
        mats.set(
          key,
          new T.MeshLambertMaterial({ map: image(key), alphaTest: 0.35, side: T.DoubleSide }),
        );
      return { material: mats.get(key)!, geometry: item.model };
    }
    const name = id.split(":").at(-1)!;
    if (name === "grass_block")
      return {
        material: tile("grass_block_side"),
        caps: { top: tile("grass_block_top"), bottom: tile("dirt") },
      };
    if (name === "oak_log")
      return {
        material: tile("oak_log"),
        caps: { top: tile("oak_log_top"), bottom: tile("oak_log_top") },
      };
    const face = name === "bricks" ? "brick" : name;
    return { material: tile(data.textures["textures/blocks/" + face + ".png"] ? face : "stone") };
  }
  const plants = foliage(tile);
  const look = createLook(camera, (id) => custom.get(id)?.details.collision !== false);
  const outline = new T.LineSegments(
    new T.EdgesGeometry(new T.BoxGeometry(1.004, 1.004, 1.004)),
    new T.LineBasicMaterial({ color: 0x142027, transparent: true, opacity: 0.75 }),
  );
  const hand = new T.Group();
  function sleeve(y: number, height: number, color: number) {
    const mesh = new T.Mesh(
      box,
      new T.MeshLambertMaterial({ color, depthTest: false, depthWrite: false }),
    );
    mesh.renderOrder = 10;
    mesh.scale.set(0.19, height, 0.19);
    mesh.position.y = y;
    hand.add(mesh);
  }
  sleeve(0, 0.34, 0xecac7b);
  sleeve(-0.065, 0.07, 0x254857);
  sleeve(-0.21, 0.22, 0x13847e);
  scene.add(plants.root, outline, camera);
  camera.add(hand);
  let sim: Simulation, selected: Entry, model: ReturnType<typeof createModel> | undefined;
  let clock: SimulationClock;
  let swing = 0;
  let demo = false,
    animation: Clip | undefined,
    spin = false;
  let elapsed = 0,
    playing = true,
    rate = 1;
  let checkpoint: ReturnType<Simulation["snapshot"]>;
  let visual: T.Object3D | undefined;
  let ground = 0;
  const keys = look.keys;
  const ray = new T.Raycaster();
  let groundMesh: ReturnType<typeof createTerrain> | undefined;
  function buildGround() {
    groundMesh?.dispose();
    groundMesh = undefined;
    plants.root.visible = false;
    if (!demo) return;
    groundMesh = createTerrain(sim.world, block);
    terrain.add(groundMesh.root);
    plants.root.visible = !(data.world && demo);
    if (plants.root.visible) plants.update(sim.world);
  }
  function home() {
    if (demo) {
      look.reset(sim.player, data.world?.camera, selected.flying ? 0.06 : -0.15);
      return;
    }
    controls.target.set(0, ground - 0.24, 0);
    camera.position.copy(controls.target).add(new T.Vector3(8.9, 3.45, -7.4));
    controls.update();
  }
  function start(e: Entry, worldMode: boolean) {
    if (locked()) document.exitPointerLock();
    look.first = false;
    swing = 0;
    controls.enabled = !worldMode;
    camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
    camera.fov = worldMode ? 61 : plateFov();
    camera.updateProjectionMatrix();
    demo = worldMode;
    belt.reset(e, demo);
    selected = e;
    elapsed = 0;
    clearInput();
    playing = true;
    model?.dispose();
    model = undefined;
    if (visual instanceof T.Mesh && visual.geometry !== box) visual.geometry.dispose();
    if (visual instanceof T.Mesh && visual.material instanceof T.Material)
      visual.material.dispose();
    subject.clear();
    subject.rotation.set(0, 0, 0);
    subject.scale.setScalar(1);
    animation =
      e.clips.find((c) => c.id.split(".").at(-1) === e.info.animation) ??
      e.clips.find((c) => !c.partial) ??
      e.clips[0];
    const map = demo ? data.world : undefined;
    renderer.shadowMap.enabled = demo && !map;
    const world = map ? new VoxelWorld(map.blocks) : demo ? island() : new VoxelWorld();
    const spawn = map?.spawn ?? { x: 0, y: 0, z: -3 };
    sim = new Simulation({
      world,
      spawn,
      solid: (id) =>
        (custom.get(id)?.details.collision as
          import("../../simulator/index.mts").CollisionBox | false | undefined) ?? true,
      definitions: data.entries.filter((x) => x.kind === "entities"),
      rules: data.rules,
    });
    clock = new SimulationClock(sim);
    sim.subscribe((event) =>
      notify(
        event.tick +
          "t · " +
          (
            {
              hurt: "受击",
              attack: "玩家受到伤害",
              state: "切换状态",
              interact: "交互",
              restore: "恢复快照",
              block: "更改方块",
              death: "实体倒下",
              spawn: "生成",
              use: "使用",
              message: "消息",
              give: "获得",
              unsupported: "未模拟",
            } as Record<string, string>
          )[event.type]?.concat("  ", event.message),
      ),
    );
    if (e.kind === "entities")
      sim.spawn(e.id, { ...spawn, z: spawn.z + (e.flying ? 4.3 : 3) }).yaw = Math.PI;
    checkpoint = sim.snapshot();
    buildGround();
    if (e.model && e.texture) {
      model = createModel(e.model, image(e.texture), (e.layers ?? []).map(image));
      visual = model.root;
    } else if (e.texture) {
      const block = e.kind === "blocks";
      visual = new T.Mesh(
        block ? box : new T.PlaneGeometry(1, 1),
        new T.MeshBasicMaterial({ map: image(e.texture), side: T.DoubleSide, alphaTest: 0.2 }),
      );
    } else if (e.kind === "entities") {
      const size = e.details.size as { width: number; height: number };
      visual = new T.Mesh(
        new T.BoxGeometry(size.width, size.height, size.width),
        new T.MeshBasicMaterial({ wireframe: true, color: 0xf8eead }),
      );
    } else visual = placeholder.root;
    const bounds = new T.Box3().setFromObject(visual);
    const size = bounds.getSize(new T.Vector3()),
      center = bounds.getCenter(new T.Vector3());
    const factor = Math.min(
      (demo ? 4.4 : 6.1) / Math.max(size.x, size.z, 0.01),
      (demo ? 4.15 : 3.8) / Math.max(size.y, 0.01),
    );
    const scale = demo ? Math.min(factor, e.kind === "entities" ? 1 : 1.3) : factor;
    visual.position.sub(center);
    visual.position.y += size.y / 2;
    subject.add(visual);
    subject.scale.setScalar(scale);
    ground = (size.y * scale) / 2 + (e.flying ? 0.93 : 0.21);
    subject.position.set(0, 0, 0);
    player.root.visible = demo;
    horizon.visible = demo && !map;
    dome.visible = demo;
    sky.intensity = demo ? 1.95 : 2.3;
    light.intensity = demo ? 2.05 : 2.45;
    scene.fog = map ? new T.Fog(0x9fc8d6, 18, 50) : new T.Fog(0x92c5d9, 10, 33);
    if (!demo) scene.fog = null;
    const pos = map?.spawn ?? { x: 0, y: 0, z: 0 };
    light.target.position.copy(v(pos));
    scene.add(light.target);
    light.position.copy(v(pos)).add(new T.Vector3(9, 15, -6));
    home();
    last = performance.now();
    draw(0);
  }
  function advance(dt: number, manual = false) {
    elapsed += dt;
    if (!demo) return;
    const tick = sim.tick;
    if (manual) {
      sim.step(1, look.input());
      clock.reset();
    } else clock.advance(dt, look.input());
    if (tick !== sim.tick) look.consumeJump();
    if (sim.player.y < checkpoint.player.y - 12) rewind();
  }
  function draw(dt: number) {
    if (!selected) return;
    const a = sim.actors[0],
      actor = a && clock.actor(a);
    hand.visible = demo && look.first;
    outline.visible = false;
    if (demo) {
      const p = clock.player;
      const { yaw, pitch, sneak, phase, weight, showBody } = look.update(
        p,
        sim.world,
        clock.distance,
        dt,
      );
      swing = Math.max(0, swing - dt * 4.5);
      const strike = Math.sin(swing * Math.PI);
      player.root.position.copy(p);
      player.root.rotation.y = yaw;
      player.walk(phase, weight, pitch, sneak, strike);
      player.root.visible = showBody;
      hand.position.set(
        Math.min(0.39, 0.46 * camera.aspect) - 0.16 * strike,
        -0.32 + 0.025 * weight * Math.sin(phase) + strike * 0.095,
        -0.66 - 0.18 * strike,
      );
      hand.rotation.set(-1.05 - strike * 0.49, -0.36, 0.22 + 0.07 * weight * Math.sin(phase));
    } else controls.update();
    subject.visible = demo ? (a ? a.health > 0 : !data.world && !!selected.texture) : true;
    const at = demo ? (actor ?? { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 };
    const t = elapsed;
    subject.position.set(at.x, at.y + (selected.flying ? 0.93 : demo ? 0 : 0.21), at.z);
    if (!model && !!selected.texture && selected.kind !== "blocks")
      subject.position.y += Math.sin(t * 2) * 0.1;
    if (!model && selected.texture && selected.kind !== "blocks") {
      subject.quaternion.copy(camera.quaternion);
      if (spin && !demo) subject.rotateY(t * 0.46);
    } else
      subject.rotation.set(
        0,
        demo && actor ? actor.yaw - Math.PI : spin && !demo ? t * 0.46 : 0,
        0,
      );
    if (model) {
      const play = a && demo ? selected.states?.states[a.state]?.animation?.play : [];
      const clips = (play ?? []).flatMap((n) =>
        selected.clips.filter(
          (c) => c.id.split(".").at(-1) === (typeof n === "string" ? n : n.clip),
        ),
      );
      model.pose(
        clips.length ? clips : animation ? [animation] : [],
        clips.length && actor
          ? actor.age / ticksPerSecond
          : animation
            ? !playing && t === animation.duration
              ? t
              : t % animation.duration
            : t,
      );
    }
    if (demo && (look.first || locked())) {
      camera.updateMatrixWorld();
      ray.setFromCamera(center, camera);
      const hit = sim.world.raycast(ray.ray.origin, ray.ray.direction, 16);
      if (hit && inReach(hit.block) && !nearerPart(hit.distance)) {
        outline.position.copy(hit.block).addScalar(0.5);
        outline.visible = true;
      }
    }
    dome.position.copy(camera.position);
    thumbs.flush();
    renderer.render(scene, camera);
  }
  const center = new T.Vector2();
  function inReach(pos: Position) {
    return v(pos).distanceTo(v(sim.player)) <= 5;
  }
  function action(kind: "hurt" | "interact") {
    swing = 1;
    const a = sim.actors[0];
    if (a) {
      if (!sim.interact(a, kind, 3)) notify("请靠近存活的实体。");
      else if (kind === "interact" && !selected.triggers?.interact)
        notify("没有声明交互跳转，可在右侧试播动作。");
    } else {
      const rule = selected.kind === "rules" ? selected.details.item : undefined;
      sim.use(String(rule ?? data.id + ":" + selected.id));
      if (!rule) notify("模拟使用物品，未执行原生脚本。");
    }
  }
  function nearerPart(distance = Infinity) {
    if (!subject.visible || !sim.actors[0]) return;
    subject.updateMatrixWorld();
    const part = ray.intersectObject(subject)[0];
    return part && part.distance < distance ? part : undefined;
  }
  function pick(x: number, y: number, place: boolean, sample = false) {
    if (!demo) return;
    const bounds = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(
      look.first || locked()
        ? new T.Vector2(0, 0)
        : new T.Vector2(
            (2 * (x - bounds.left)) / bounds.width - 1,
            1 - (2 * (y - bounds.top)) / bounds.height,
          ),
      camera,
    );
    const hit = sim.world.raycast(ray.ray.origin, ray.ray.direction, 16);
    if (sample) {
      if (hit && inReach(hit.block)) belt.sample(hit.block.id);
      return;
    }
    swing = 1;
    const part = nearerPart(hit?.distance);
    if (part) {
      if (part.object.name) notify("命中部位 · " + part.object.name);
      action(place ? "interact" : "hurt");
      return;
    }
    if (!hit) return;
    if (place && belt.current.item && !inReach(hit.block)) {
      notify("请靠近方块后使用物品。");
      return;
    }
    if (place && belt.current.item) {
      sim.use(belt.current.id);
      return;
    }
    const pos = v(hit.block);
    if (place) pos.add(v(hit.normal));
    const id = belt.current.id;
    if (sim.block(pos, place ? id : "minecraft:air")) {
      groundMesh?.rebuild(pos);
      if (plants.root.visible) plants.update(sim.world);
    } else notify("在玩家 5 格内操作，并避开脚下位置。");
  }
  const canvas = renderer.domElement;
  const locked = () => document.pointerLockElement === canvas;
  let drag: { x: number; y: number; id: number; moved: boolean } | undefined;
  let repeat: { place: boolean; next: number } | undefined;
  let lastForward = -Infinity;
  function clearInput() {
    keys.clear();
    look.consumeJump();
    repeat = undefined;
    drag = undefined;
    lastForward = -Infinity;
  }
  const lockError = () => notify("浏览器未允许锁定鼠标，可按住画面拖动视角。");
  async function lock() {
    if (!demo) return;
    if (!canvas.requestPointerLock) return lockError();
    try {
      await canvas.requestPointerLock();
    } catch {
      lockError();
    }
  }
  document.addEventListener("pointerlockerror", lockError);
  document.addEventListener("pointerlockchange", () => {
    document.body.classList.toggle("locked", locked());
    clearInput();
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!demo) return;
      e.preventDefault();
      if (look.first || locked()) belt.cycle(e.deltaY);
      else look.zoom(e.deltaY);
    },
    { passive: false },
  );
  canvas.addEventListener("mousedown", (e) => {
    if (!demo) return;
    if (e.button === 1) {
      e.preventDefault();
      pick(e.clientX, e.clientY, false, true);
      return;
    }
    if (!locked()) return;
    pick(0, 0, e.button === 2);
    repeat = { place: e.button === 2, next: performance.now() + 300 };
  });
  window.addEventListener("mouseup", () => (repeat = undefined));
  document.addEventListener("mousemove", (e) => {
    if (demo && locked()) look.turn(e.movementX, e.movementY);
  });
  canvas.addEventListener("pointerdown", (e) => {
    if (!demo || locked() || !e.isPrimary) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    look.turn(dx * 1.6, dy * 1.6);
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: true };
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved && e.button !== 1) pick(e.clientX, e.clientY, e.button === 2);
    drag = undefined;
  });
  canvas.addEventListener("pointercancel", () => (drag = undefined));
  window.addEventListener("blur", clearInput);
  window.addEventListener("keydown", (e) => {
    if (
      !demo ||
      (e.target as Element).matches("input,select,textarea") ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey
    )
      return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", " ", "shift", "r"].includes(k)) {
      keys.add(k);
      e.preventDefault();
    }
    if (e.repeat) return;
    if (/^[1-9]$/.test(k)) belt.select(Number(k) - 1);
    if (k === "w") {
      if (performance.now() - lastForward < 280) keys.add("double");
      lastForward = performance.now();
    }
    if (k === " ") look.queueJump();
    if (k === "e") action("interact");
    if (k === "f") action("hurt");
    if (k === "l" && !locked()) void lock();
  });
  window.addEventListener("keyup", (e) => {
    keys.delete(e.key.toLowerCase());
    if (e.key.toLowerCase() === "w") keys.delete("double");
  });
  function plateFov() {
    return T.MathUtils.radToDeg(2 * Math.atan(0.249 * Math.max(1, 1.24 / camera.aspect)));
  }
  new ResizeObserver(() => {
    const w = container.clientWidth,
      h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    if (!demo) camera.fov = plateFov();
    camera.updateProjectionMatrix();
    // Cap fill rate for high DPI and full-screen displays. UI remains at native resolution.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35, Math.sqrt(1600000 / (w * h))));
    renderer.setSize(w, h, false);
  }).observe(container);
  let last = performance.now();
  function frame(now: number) {
    const dt = T.MathUtils.clamp((now - last) / 1000, 0, 0.25);
    last = now;
    if (playing) advance(dt * rate);
    if (playing && locked() && repeat && now >= repeat.next) {
      pick(0, 0, repeat.place);
      repeat.next = now + 220;
    }
    draw(dt);
    requestAnimationFrame(frame);
  }
  document.addEventListener("visibilitychange", () => {
    last = performance.now();
    clearInput();
  });
  requestAnimationFrame(frame);
  function view() {
    look.first = demo && !look.first;
    draw(0);
    return look.first;
  }
  function rewind() {
    sim.restore(checkpoint);
    clock.reset();
    elapsed = sim.tick / ticksPerSecond;
    buildGround();
    home();
    draw(0);
  }
  return {
    start,
    thumbs,
    lock,
    home,
    action,
    view,
    get sim() {
      return sim;
    },
    get animation() {
      return animation;
    },
    get time() {
      return elapsed;
    },
    get playing() {
      return playing;
    },
    get spinning() {
      return spin;
    },
    step() {
      playing = false;
      advance(1 / ticksPerSecond, true);
    },
    toggle() {
      playing = !playing;
    },
    spin() {
      spin = !spin;
    },
    speed(value: number) {
      rate = value;
    },
    seek(time: number) {
      playing = false;
      elapsed = time;
    },
    clip(c: Clip) {
      animation = c;
      elapsed = 0;
      playing = true;
    },
    checkpoint() {
      checkpoint = sim.snapshot();
      notify("已保存快照 · " + sim.tick + "t");
    },
    rewind,
  };
}
