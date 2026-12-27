import { worldViewClient } from "./world/client.mts";
import { worldViewMixins } from "./world/mixins.mts";

export function worldViewSources(id: string) {
  const pkg = `rimeweave.mod_${id}`;
  const name = `${id}.world-view.mixins.json`;
  const config = {
    required: true,
    minVersion: "0.8",
    package: `${pkg}.mixin.view`,
    compatibilityLevel: "JAVA_21",
    client: ["WorldViewMixin", "ViewSectionsMixin", "ViewCameraMixin", "ViewMotionMixin"],
  };
  const { mixin, sections, camera, motion } = worldViewMixins(id, pkg);
  const client = worldViewClient(id, pkg);
  return { name, config, mixin, sections, camera, motion, client };
}
