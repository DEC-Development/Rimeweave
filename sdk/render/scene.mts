import { vec, type Dimension, type DimensionId, type Vector3 } from "../game.mts";
import type { Player } from "../runtime.d.mts";
import { Camera, portalCamera, type CameraOptions } from "./camera.mts";
import { crossing, type PortalCrossing } from "./crossing.mts";
import { present, validateDisplay, type Display } from "./display.mts";
import { onFrame, type Frame } from "./frame.mts";
import { unit, type Mesh } from "./geometry.mts";
import { renderContext, type RenderContext } from "./host.mts";
import { instance, createBox, type BoxOptions, type SceneMesh } from "./object.mts";
import { RenderTarget, transparent } from "./target.mts";
import { capture, type EntityRenderer, type Region } from "./world.mts";

export interface SceneDisplay {
  position: Vector3;
  /** Horizontal normal towards the viewer. */
  direction: Vector3;
  size?: readonly [width: number, height: number];
}

export type SceneCamera = Camera | CameraOptions | ((viewer: Player, display: Display) => Camera | undefined);
export interface SceneOptions {
  id?: string;
  display?: SceneDisplay;
  camera?: SceneCamera;
  resolution?: readonly [width: number, height: number];
  interval?: number;
  maxTiles?: number;
  clear?: number;
}

export interface CaptureOptions extends Region {
  blocksPerFrame?: number;
  entities?: boolean | EntityRenderer;
}

export interface Scene {
  /** Vertex buffers are shared. Each instance has its own transform. */
  add(mesh: Mesh): SceneMesh;
  box(options?: BoxOptions): SceneMesh;
  remove(mesh: SceneMesh): void;
  /** Add a live world region. Calling the returned function detaches it. */
  capture(dimension: Dimension, options: CaptureOptions): () => void;
  onFrame(callback: (frame: Frame) => void): () => void;
  show(player: Player, display?: SceneDisplay): void;
  hide(player: Player): void;
  dispose(): void;
}

let serial = 0;
function ahead(player: Player): SceneDisplay {
  const { x, z } = player.viewDirection;
  const forward = Math.hypot(x, z) > 0.001 ? unit(vec.of(x, 0, z)) : vec.of(0, 0, 1);
  return { position: vec.add(player.eyePosition, vec.scale(forward, 3)), direction: vec.scale(forward, -1) };
}

// Default to an origin-centred stage. A supplied camera can instead film
// arbitrary world coordinates or compute a different view for every player.
function stage(player: Player, screen: Display) {
  return portalCamera(player.eyePosition, screen, { center: vec.of(0, 0, -1.5), normal: vec.of(0, 0, 1) });
}

type Viewer = { dimension: DimensionId; display: Display };
type Source = (meshes: Mesh[]) => void;

export function scene(options: SceneOptions = {}): Scene {
  const {
    id = "scene_" + ++serial,
    interval = 4,
    clear = transparent,
    maxTiles = 192,
    resolution = [144, 96],
  } = options;
  const view = options.camera ?? stage;
  const camera = typeof view === "function" || view instanceof Camera ? view : new Camera(view);
  const objects = new Set<SceneMesh>();
  const sources = new Set<Source>();
  const callbacks = new Set<(frame: Frame) => void>();
  const viewers = new Map<string, Viewer>();
  let runtime: RenderContext | undefined;
  let target: RenderTarget | undefined;
  let stop: (() => void) | undefined;
  let disposed = false;
  let tick = 0;

  function check() {
    if (disposed) throw Error("Scene disposed");
  }
  function idle() {
    if (viewers.size) return;
    stop?.();
    stop = undefined;
    target?.dispose();
    target = undefined;
  }
  function draw({ delta }: Frame) {
    if (!runtime || disposed) return;
    const active = new Map<Player, Viewer>();
    for (const [id, viewer] of viewers) {
      const player = runtime.getPlayer(id);
      if (!player || player.dimension.id !== viewer.dimension) viewers.delete(id);
      else active.set(player, viewer);
    }
    if (!active.size) return idle();
    tick += interval;
    const frame = { tick, seconds: tick / 20, delta };
    for (const callback of callbacks) callback(frame);
    if (!target) return;
    // Update shared animation, terrain and entity poses just once per tick.
    const meshes: Mesh[] = [];
    for (const object of objects) if (object.visible) meshes.push(object);
    for (const source of sources) source(meshes);
    let rendered = false;
    for (const [player, viewer] of active) {
      if (viewers.get(player.id) !== viewer) continue;
      const current = typeof camera === "function" ? camera(player, viewer.display) : camera;
      if (!current || !target) continue;
      if (!rendered || typeof camera === "function") {
        current.render({ target, scene: meshes, clear });
        rendered = true;
      }
      present(player, target, viewer.display);
    }
  }
  function add(mesh: Mesh) {
    check();
    const object = instance(mesh);
    objects.add(object);
    return object;
  }
  return {
    add,
    box(options = {}) {
      return add(createBox(options));
    },
    remove(object) {
      objects.delete(object);
    },
    capture(dimension, options) {
      check();
      const { blocksPerFrame = 384, entities = true } = options;
      if (!Number.isInteger(blocksPerFrame) || blocksPerFrame < 1 || blocksPerFrame > 4096)
        throw RangeError("Expected 1..4096 blocks per frame");
      const region = capture(dimension, options);
      const source: Source = (meshes) => {
        region.refresh(blocksPerFrame);
        meshes.push(region.terrain);
        if (entities) meshes.push(...region.entities(entities === true ? undefined : entities));
      };
      sources.add(source);
      return () => {
        sources.delete(source);
      };
    },
    onFrame(callback) {
      check();
      callbacks.add(callback);
      return () => {
        callbacks.delete(callback);
      };
    },
    show(player, display = options.display) {
      check();
      const host = renderContext(player);
      if (runtime && host !== runtime) throw Error("Cannot share a scene between runtimes");
      const dimension = player.dimension.id;
      if (!display && viewers.get(player.id)?.dimension === dimension) return;
      const { position, direction, size = [3, 2] } = display ?? ahead(player);
      const screen = {
        id,
        center: position,
        normal: direction,
        width: size[0],
        height: size[1],
        ticks: interval,
        maxTiles,
      };
      validateDisplay(screen);
      runtime = host;
      target ??= new RenderTarget(...resolution);
      viewers.set(player.id, { dimension, display: screen });
      stop ??= onFrame(host.clock, interval, draw);
    },
    hide(player) {
      viewers.delete(player.id);
      idle();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      viewers.clear();
      idle();
      objects.clear();
      sources.clear();
      callbacks.clear();
      runtime = undefined;
    },
  };
}

export interface PortalOptions extends Omit<SceneOptions, "camera" | "display"> {
  entrance: SceneDisplay;
  exit: { position: Vector3; direction: Vector3; dimension: Dimension };
  region?: Partial<CaptureOptions>;
}

export interface PortalScene extends Scene {
  /** Trace a movement segment through the configured entrance without moving the entity. */
  crossing(from: Vector3, to: Vector3): PortalCrossing | undefined;
}

/** A scene preset with an off-axis camera and a world source. */
export function portal({ entrance, exit, region = {}, ...options }: PortalOptions): PortalScene {
  const normal = unit(exit.direction);
  if (normal.y !== 0) throw RangeError("Expected a horizontal exit direction");
  const size = region.size ?? vec.of(11, 9, 11);
  const middle = vec.add(exit.position, vec.scale(normal, 4));
  const origin = vec.of(
    Math.floor(middle.x) - Math.floor(size.x / 2),
    Math.floor(middle.y) - Math.floor(size.y / 2),
    Math.floor(middle.z) - Math.floor(size.z / 2),
  );
  const [width, height] = entrance.size ?? [3, 2];
  const opening = { center: entrance.position, normal: entrance.direction, width, height };
  const destination = { center: exit.position, normal };
  const result = scene({
    clear: 0x93d3ff,
    ...options,
    display: entrance,
    camera: (viewer, screen) => portalCamera(viewer.eyePosition, screen, destination),
  });
  result.capture(exit.dimension, { ...region, origin: region.origin ?? origin, size });
  return { ...result, crossing: (from, to) => crossing(opening, destination, from, to) };
}
