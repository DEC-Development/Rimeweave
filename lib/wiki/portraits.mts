import * as T from "three";
import { createModel } from "../../simulator/three.mts";
import type { Entry } from "./catalog.mts";

/** Reuse the stage's context. Draw at most one visible catalogue portrait before each main frame. */
export function portraits(renderer: T.WebGLRenderer, image: (path: string) => T.Texture) {
  const pending = new Set<HTMLCanvasElement>();
  const entries = new WeakMap<HTMLCanvasElement, Entry>();
  const cache = new Map<Entry, HTMLCanvasElement>();
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(32, 1, 0.01, 100);
  const sun = new T.DirectionalLight(0xfff2df, 2.6);
  sun.position.set(5, 10, -6);
  scene.add(sun, new T.HemisphereLight(0xf4faff, 0xfbe6cd, 2));
  const observer = new IntersectionObserver((changes) => {
    for (const change of changes) {
      const canvas = change.target as HTMLCanvasElement;
      if (change.isIntersecting) pending.add(canvas);
      else pending.delete(canvas);
    }
  });
  function watch(canvas: HTMLCanvasElement, e: Entry) {
    entries.set(canvas, e);
    observer.observe(canvas);
  }
  function flush() {
    for (const canvas of pending) {
      if (!canvas.isConnected) {
        pending.delete(canvas);
        observer.unobserve(canvas);
        continue;
      }
      const e = entries.get(canvas)!;
      let icon = cache.get(e);
      if (!icon) {
        const texture = image(e.texture!);
        if (!texture.image) continue;
        const model = createModel(e.model!, texture);
        const bounds = new T.Box3().setFromObject(model.root);
        const center = bounds.getCenter(new T.Vector3());
        const size = bounds.getSize(new T.Vector3());
        const scale = 3 / Math.max(size.x, size.y, size.z, 0.001);
        model.root.position.sub(center).multiplyScalar(scale);
        model.root.scale.multiplyScalar(scale);
        camera.position.set(3.55, 2.15, -4.45);
        camera.lookAt(0, 0, 0);
        scene.add(model.root);
        const src = renderer.domElement,
          n = Math.min(src.width, src.height, 144);
        if (!n) {
          model.dispose();
          return;
        }
        const old = renderer.getViewport(new T.Vector4());
        renderer.setViewport(0, 0, n / renderer.getPixelRatio(), n / renderer.getPixelRatio());
        renderer.render(scene, camera);
        icon = document.createElement("canvas");
        icon.width = icon.height = n;
        icon.getContext("2d")!.drawImage(src, 0, src.height - n, n, n, 0, 0, n, n);
        renderer.setViewport(old);
        model.dispose();
        if (cache.size >= 96) cache.delete(cache.keys().next().value!);
        cache.set(e, icon);
      }
      canvas.width = canvas.height = icon.width;
      canvas.getContext("2d")!.drawImage(icon, 0, 0);
      observer.unobserve(canvas);
      pending.delete(canvas);
      return;
    }
  }
  return {
    watch,
    flush,
    clear() {
      observer.disconnect();
      pending.clear();
    },
  };
}
