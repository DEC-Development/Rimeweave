import { entityRef } from "../../../../sdk/resource.mts";
import {visualProperty,registerVisuals} from "../../../../sdk/visual-property.mts";
import {installWorldViews} from "../../../../sdk/render/world-view.mts";
import {projectWindow,stableWindowSlots} from "./window.mts";
import {render,type Surface} from "../../../../sdk/render.mts";
import {system,world,vec,type Player,type Vector3} from "@dec-development/rimeweave/runtime";
import {sampler,type BlockCache} from "./sampler.mts";
import {materials} from "./project.mts";
import {fields} from "./fields.mts";
declare const __RW_VIEW_ENTITY__:string;
const carrier = entityRef("rw_world_view");
const patches=fields.map(key=>visualProperty(key,0,[0,16777215]));
const eyeXY=visualProperty("eye_xy",0,[0,16777215]);
registerVisuals(__RW_VIEW_ENTITY__,[...patches,eyeXY]);

interface Pass extends BlockCache {
  dimension: string;
  ids: string[];
  screen: Surface;
  origin: Vector3;
  sample: (x: number, y: number, z: number) => Vector3;
  last: number[];
  eye?: number[];
}
const passes = new Map<string, Map<string, Pass>>();

let tick = 0;
function release(ids: string[]) {
  for (const id of ids) {
    const e = world.getEntity(id);
    if (e?.typeId === __RW_VIEW_ENTITY__) e.remove();
  }
  ids.length = 0;
}
function clear(p: Player, id: string) {
  const views = passes.get(p.id),
    pass = views?.get(id);
  release(pass?.ids ?? p.data.get<string[]>("rw.view." + id) ?? []);
  p.data.delete("rw.view." + id);
  views?.delete(id);
  if (!views?.size) passes.delete(p.id);
}
installWorldViews({
  clear,
  set(p, id, view, screen) {
    clear(p, id);
    const views = passes.get(p.id) ?? new Map<string, Pass>();
    passes.set(p.id, views);
    const { width, height, center } = screen;
    const { right, up, front } = render.surfaceAxes(screen);
    const origin = vec.subtract(center, vec.scale(up, height / 2));
    const transform = render.surfaceTransform(screen, view.window);
    const base = transform.point(
      vec.add(vec.add(origin, vec.scale(right, 0.5 - width / 2)), vec.scale(up, 0.5)),
    );
    const dx = transform.direction(right),
      dy = transform.direction(up),
      dz = transform.direction(vec.scale(front, -1));
    function sample(x: number, y: number, z: number) {
      const axis = (k: keyof Vector3) => Math.floor(base[k] + dx[k] * x + dy[k] * y + dz[k] * z);
      return vec.of(axis("x"), axis("y"), axis("z"));
    }
    views.set(id, {
      screen,
      dimension: p.dimension.id,
      origin,
      sample,
      ids: [],
      last: [],
      dirty: true,
      cells: [],
      cursor: 0,
      cache: new Map(),
    });
  },
});
function draw(p: Player, id: string, view: Pass) {
  const { screen, origin, ids } = view;
  const { right, up, front } = render.surfaceAxes(screen);
  const eye = vec.subtract(p.eyePosition, origin);
  const distance = vec.dot(eye, front);
  if (vec.length(eye) > 48 || distance <= 0.05) {
    if (ids.length) {
      release(ids);
      p.data.delete("rw.view." + id);
      view.last = [];
      view.eye = undefined;
    }
    return;
  }
  const x = vec.dot(eye, right),
    y = vec.dot(eye, up),
    d = Math.max(0.125, distance);
  const xy = Math.round(x * 63) + 4096 * Math.round(y * 63),
    depth = Math.round(d * 4096);
  const read = sampler(p, view, tick, view.sample);
  const signs =
    Number(x < 0) +
    2 * Number(eye.y < 0) +
    4 * screen.width +
    64 * Number(vec.dot(eye, vec.of(-right.z, 0, right.x)) < 0) +
    256 * Math.round(900 + (Math.asin(front.y) * 1800) / Math.PI);
  if (
    tick % 20 !== 0 &&
    !view.dirty &&
    view.eye?.[0] === xy &&
    view.eye[1] === depth &&
    view.eye[2] === signs
  )
    return;
  view.dirty = false;
  const frame = stableWindowSlots(
    projectWindow(materials, read, x + screen.width / 2, y, d, screen.width, screen.height, 140),
    view.last,
  );
  const dim = p.dimension;
  const actors = ids.map((key) => world.getEntity(key));
  if (actors.some((a) => !a)) {
    release(ids);
    actors.length = 0;
    view.last = [];
    view.eye = undefined;
  }
  const existing = ids.length;
  const required = Math.max(6, Math.ceil(frame.length / patches.length));
  if (ids.length < required) {
    const yaw = (Math.atan2(right.z, right.x) * 180) / Math.PI;
    try {
      for (let i = ids.length; i < required; i++) {
        const actor = dim.spawnEntity(carrier, origin);
        ids.push(actor.id);
        actors.push(actor);
        actor.rotation = { pitch: 0, yaw };
      }
      p.data.set("rw.view." + id, ids);
    } catch {
      release(ids);
      view.last = [];
      view.eye = undefined;
      view.dirty = true;
      return;
    }
  }
  for (const [i, actor] of actors.entries()) {
    const viewer = actor!.visuals.for(p);
    if (!viewer.supported) {
      clear(p, id);
      p.actionBar("当前版本不支持独立视图");
      return;
    }
    // Camera queries provide the magnitudes every render frame.
    if (i >= existing || view.eye?.[2] !== signs) viewer.set(eyeXY, signs);
    for (const [slot, prop] of patches.entries()) {
      const index = i * patches.length + slot,
        value = frame[index] ?? 0;
      if ((view.last[index] ?? 0) === value) continue;
      if (value) viewer.set(prop, value);
      else viewer.reset(prop);
    }
  }
  view.last = frame;
  view.eye = [xy, depth, signs];
}

system.runInterval(() => {
  tick++;
  for (const [owner, views] of passes) {
    const p = world.getPlayer(owner);
    if (!p) {
      for (const view of views.values()) release(view.ids);
      passes.delete(owner);
      continue;
    }
    for (const [id, pass] of views) {
      if (!p.isAlive || pass.dimension !== p.dimension.id) clear(p, id);
      else draw(p, id, pass);
    }
  }
}, 1);
