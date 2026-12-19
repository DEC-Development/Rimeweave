import type { ContentDefinitions } from "../../compiler/content.mts";
import type { Config } from "../../project/types.mts";
import { javaArmorMesh, loadItemGeometry } from "../../compiler/models/item-geometry.mts";

const float = (value: number) => String(value) + "f";
const tuple = (values: readonly number[]) => values.map(float).join(",");
const partNames = ["head", "hat", "body", "right_arm", "left_arm", "right_leg", "left_leg"];

/** Client-only generated armor meshes, using the loader's real armor renderer hooks. */
export function javaArmorClient(
  c: Config,
  content: ContentDefinitions,
  target: "fabric" | "neoforge" | "forge",
): string | undefined {
  const neo = target === "neoforge",
    builders: string[] = [],
    registrations: string[] = [];
  for (const [index, item] of content.items.entries()) {
    const gear = item.equipment;
    if (!gear || gear.slot === "offhand" || !gear.geometry) continue;
    const geometry = loadItemGeometry(c, { geometry: gear.geometry });
    const parts = javaArmorMesh(geometry, gear.slot),
      method = "armor" + index;
    const setup = partNames.map(
      (name) =>
        `PartDefinition ${name}=root.addOrReplaceChild("${name}",CubeListBuilder.create(),PartPose.ZERO);`,
    );
    for (const part of parts) {
      const cubes =
        "CubeListBuilder.create()" +
        part.cubes
          .map(
            (cube) =>
              `.texOffs(${cube.uv.join(",")}).mirror(${cube.mirror}).addBox(${tuple(cube.origin)},${tuple(cube.size)},new CubeDeformation(${float(cube.inflate)}))`,
          )
          .join("");
      setup.push(
        `PartDefinition ${part.name}=${part.parent}.addOrReplaceChild("${part.name}",${cubes},PartPose.offsetAndRotation(${tuple(part.offset)},${tuple(part.rotation)}));`,
      );
    }
    builders.push(`private static HumanoidModel<LivingEntity> ${method}(){
      MeshDefinition mesh=new MeshDefinition();PartDefinition root=mesh.getRoot();
      ${setup.join("\n")}
      return new HumanoidModel<>(LayerDefinition.create(mesh,${geometry.description.texture_width},${geometry.description.texture_height}).bakeRoot());
    }`);
    const field = "ContentInit.ITEM_" + index;
    if (target === "forge")
      registrations.push(`public static IClientItemExtensions extension${index}(){return new IClientItemExtensions(){
      private HumanoidModel<LivingEntity> model;
      @Override public HumanoidModel<?> getHumanoidArmorModel(LivingEntity entity,ItemStack stack,EquipmentSlot slot,HumanoidModel<?> original){if(model==null)model=${method}();return model;}
    };}`);
    else if (neo)
      registrations.push(`event.registerItem(new IClientItemExtensions(){
      private final HumanoidModel<LivingEntity> model=${method}();
      @Override public HumanoidModel<?> getHumanoidArmorModel(LivingEntity entity,ItemStack stack,EquipmentSlot slot,HumanoidModel<?> original){return model;}
    },${field}.get());`);
    else {
      const texture =
        c.id +
        ":textures/models/armor/" +
        item.id +
        "_layer_" +
        (gear.slot === "legs" ? 2 : 1) +
        ".png";
      registrations.push(`ArmorRenderer.register(new ArmorRenderer(){
        private final HumanoidModel<LivingEntity> model=${method}();
        @Override public void render(PoseStack matrices,MultiBufferSource buffers,ItemStack stack,LivingEntity entity,EquipmentSlot slot,int light,HumanoidModel<LivingEntity> original){
          original.copyPropertiesTo(model);model.setAllVisible(true);
          ArmorRenderer.renderPart(matrices,buffers,light,stack,model,ResourceLocation.parse("${texture}"));
        }
      },${field});`);
    }
  }
  if (!builders.length) return;
  const loader = target === "forge" ? "import net.minecraftforge.client.extensions.common.IClientItemExtensions;" : neo
    ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.client.extensions.common.*;"
    : "import net.fabricmc.fabric.api.client.rendering.v1.ArmorRenderer;import com.mojang.blaze3d.vertex.PoseStack;import net.minecraft.client.renderer.MultiBufferSource;";
  const registration = target === "forge" ? registrations.join("\n") : neo
    ? `public static void register(IEventBus bus){bus.addListener(ContentArmorClient::extensions);}public static void extensions(RegisterClientExtensionsEvent event){${registrations.join("\n")}}`
    : `public static void register(){${registrations.join("\n")}}`;
  return `package rimeweave.mod_${c.id};
  import net.minecraft.client.model.HumanoidModel;
  import net.minecraft.client.model.geom.PartPose;
  import net.minecraft.client.model.geom.builders.*;
  import net.minecraft.resources.ResourceLocation;
  import net.minecraft.world.entity.*;
  import net.minecraft.world.item.ItemStack;
  ${loader}
  public final class ContentArmorClient {
    ${registration}
    ${builders.join("\n")}
  }`;
}
