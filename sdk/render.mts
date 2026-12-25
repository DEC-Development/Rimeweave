import {
  drawRects,
  clearSurface,
  sampleSpace,
  sampleWarp,
  mapVector,
  setWorldView,
  clearWorldView,
  supportsWorldView,
} from "./render/world-view.mts";
import { surfaceAxes } from "./render/geometry.mts";
import { surfaceTransform, intersectSurface } from "./render/crossing.mts";
export type { WorldView, SpaceGrid, ViewWarp } from "./render/world-view.mts";
import { onFrame } from "./render/frame.mts";
import { scene, portal } from "./render/scene.mts";
import { Camera, portalCamera, type CameraOptions } from "./render/camera.mts";
import { present } from "./render/display.mts";
import { box, model, plane } from "./render/geometry.mts";
import { RenderTarget } from "./render/target.mts";
import { capture } from "./render/world.mts";

export { Camera, type CameraOptions, type RenderPass } from "./render/camera.mts";
export { RenderTarget, transparent } from "./render/target.mts";
export type { Mesh, Vertex, Surface } from "./render/geometry.mts";
export type { Display } from "./render/display.mts";
export type { Region, EntityRenderer } from "./render/world.mts";

export type { PortalCrossing } from "./render/crossing.mts";
export type { Frame } from "./render/frame.mts";
export type {
  Scene,
  SceneOptions,
  PortalOptions,
  PortalScene,
  SceneDisplay,
  CaptureOptions,
  SceneCamera,
} from "./render/scene.mts";
export type { BoxOptions, SceneMesh } from "./render/object.mts";

export const render = {
  drawRects,
  clearSurface,
  sampleSpace,
  sampleWarp,
  mapVector,
  get supportsWorldView(){return supportsWorldView;},
  setWorldView,
  clearWorldView,
  surfaceAxes,
  surfaceTransform,
  intersectSurface,
  scene,
  portal,
  createTarget: (width: number, height: number) => new RenderTarget(width, height),
  createCamera: (options: CameraOptions) => new Camera(options),
  portalCamera,
  box,
  model,
  plane,
  capture,
  present,
  onFrame,
};
