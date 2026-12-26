type Kind = "rw_plant" | "rw_template";
type Attachment = { tag: string; feature: string; step: string };

/** Shared Java 1.21.1 features for placement rules that need behavior beyond the vanilla codecs. */
export function javaFeatureSource(namespace: string, loader: "fabric" | "forge" | "neoforge", kinds: Set<Kind>, attachments: Attachment[]) {
  const fabric = loader === "fabric";
  const features = [...kinds].map(kind => ({ kind, impl: kind === "rw_plant" ? "Plant" : "Template" }));
  return `package rimeweave.mod_${namespace};

import com.mojang.serialization.Codec;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import java.util.List;
import java.util.Optional;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.util.RandomSource;
import net.minecraft.world.level.WorldGenLevel;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.levelgen.feature.Feature;
import net.minecraft.world.level.levelgen.feature.FeaturePlaceContext;
import net.minecraft.world.level.levelgen.feature.configurations.FeatureConfiguration;
import net.minecraft.world.level.levelgen.structure.templatesystem.BlockIgnoreProcessor;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructurePlaceSettings;

public final class ContentWorldgen {
    private static final String NS = "${namespace}";

    public static void register(${fabric ? "" : "net.neoforged.bus.api.IEventBus bus"}) {
${fabric ? features.map(({ kind, impl }) => `        Registry.register(BuiltInRegistries.FEATURE, ResourceLocation.fromNamespaceAndPath(NS, "${kind}"), new ${impl}Feature());`).join("\n") : `        var features = net.neoforged.neoforge.registries.DeferredRegister.create(Registries.FEATURE, NS);
${features.map(({ kind, impl }) => `        features.register("${kind}", ${impl}Feature::new);`).join("\n")}
        features.register(bus);`}
${attachments.map(({ tag, feature, step }) => `        net.fabricmc.fabric.api.biome.v1.BiomeModifications.addFeature(
            net.fabricmc.fabric.api.biome.v1.BiomeSelectors.tag(net.minecraft.tags.TagKey.create(Registries.BIOME, ResourceLocation.parse("${tag}"))),
            net.minecraft.world.level.levelgen.GenerationStep.Decoration.${step.toUpperCase()},
            net.minecraft.resources.ResourceKey.create(Registries.PLACED_FEATURE, ResourceLocation.parse("${feature}")));`).join("\n")}
    }
${kinds.has("rw_plant") ? `
    private record Scatter(int attempts, double chance, int min, int max) {
        static final Codec<Scatter> CODEC = RecordCodecBuilder.create(i -> i.group(
            Codec.intRange(1, 256).fieldOf("attempts").forGetter(Scatter::attempts),
            Codec.doubleRange(0, 100).fieldOf("chance").forGetter(Scatter::chance),
            Codec.INT.fieldOf("min").forGetter(Scatter::min),
            Codec.INT.fieldOf("max").forGetter(Scatter::max)
        ).apply(i, Scatter::new));
    }

    private record Plant(BlockState state, List<ResourceLocation> ground, List<ResourceLocation> replace,
                         double chance, boolean survival, boolean surface, int search, int minY, Optional<Scatter> scatter)
            implements FeatureConfiguration {
        static final Codec<Plant> CODEC = RecordCodecBuilder.create(i -> i.group(
            BlockState.CODEC.fieldOf("state").forGetter(Plant::state),
            ResourceLocation.CODEC.listOf().fieldOf("ground").forGetter(Plant::ground),
            ResourceLocation.CODEC.listOf().fieldOf("replace").forGetter(Plant::replace),
            Codec.doubleRange(0, 100).fieldOf("chance").forGetter(Plant::chance),
            Codec.BOOL.fieldOf("survival").forGetter(Plant::survival),
            Codec.BOOL.optionalFieldOf("surface", false).forGetter(Plant::surface),
            Codec.intRange(0, 64).optionalFieldOf("search", 0).forGetter(Plant::search),
            Codec.INT.optionalFieldOf("min_y", Integer.MIN_VALUE).forGetter(Plant::minY),
            Scatter.CODEC.optionalFieldOf("scatter").forGetter(Plant::scatter)
        ).apply(i, Plant::new));
    }

    private static final class PlantFeature extends Feature<Plant> {
        PlantFeature() { super(Plant.CODEC); }

        @Override public boolean place(FeaturePlaceContext<Plant> context) {
            Plant config = context.config();
            RandomSource random = context.random();
            if (random.nextDouble() * 100 >= config.chance()) return false;
            WorldGenLevel level = context.level();
            BlockPos origin = context.origin();
            if (config.scatter().isEmpty()) return placeAt(level, origin, config) ||
                config.surface() && placeAt(level, origin.below(), config);
            Scatter scatter = config.scatter().get();
            if (scatter.min() > scatter.max()) return false;
            boolean placed = false;
            for (int i = 0; i < scatter.attempts(); i++) {
                if (random.nextDouble() * 100 >= scatter.chance()) continue;
                int x = origin.getX() + random.nextIntBetweenInclusive(scatter.min(), scatter.max());
                int z = origin.getZ() + random.nextIntBetweenInclusive(scatter.min(), scatter.max());
                BlockPos column = new BlockPos(x, origin.getY(), z);
                if (!level.ensureCanWrite(column)) continue;
                int y = level.getHeight(Heightmap.Types.WORLD_SURFACE_WG, x, z);
                BlockPos pos = new BlockPos(x, y, z);
                placed |= placeAt(level, pos, config) || placeAt(level, pos.below(), config);
            }
            return placed;
        }

        private boolean placeAt(WorldGenLevel level, BlockPos origin, Plant config) {
            if (!level.ensureCanWrite(origin)) return false;
            BlockPos pos = origin;
            for (int i = 0; i <= config.search() && pos.getY() > level.getMinBuildHeight() && pos.getY() >= config.minY(); i++, pos = pos.below()) {
                if (level.isOutsideBuildHeight(pos) || !config.replace().contains(blockId(level.getBlockState(pos)))) return false;
                if (!config.ground().contains(blockId(level.getBlockState(pos.below())))) continue;
                if (config.survival() && !config.state().canSurvive(level, pos)) return false;
                return level.setBlock(pos, config.state(), Block.UPDATE_CLIENTS);
            }
            return false;
        }

        private ResourceLocation blockId(BlockState state) {
            return BuiltInRegistries.BLOCK.getKey(state.getBlock());
        }
    }
` : ""}${kinds.has("rw_template") ? `
    private record Variant(ResourceLocation location, int radius, boolean grounded) {
        static final Codec<Variant> CODEC = RecordCodecBuilder.create(i -> i.group(
            ResourceLocation.CODEC.fieldOf("location").forGetter(Variant::location),
            Codec.intRange(0, 64).fieldOf("radius").forGetter(Variant::radius),
            Codec.BOOL.fieldOf("grounded").forGetter(Variant::grounded)
        ).apply(i, Variant::new));
    }

    private record Template(List<Variant> templates, double chance, Optional<Integer> ceilingOffset)
            implements FeatureConfiguration {
        static final Codec<Template> CODEC = RecordCodecBuilder.create(i -> i.group(
            Variant.CODEC.listOf().fieldOf("templates").forGetter(Template::templates),
            Codec.doubleRange(0, 100).fieldOf("chance").forGetter(Template::chance),
            Codec.INT.optionalFieldOf("ceiling_offset").forGetter(Template::ceilingOffset)
        ).apply(i, Template::new));
    }

    private static final class TemplateFeature extends Feature<Template> {
        TemplateFeature() { super(Template.CODEC); }

        @Override public boolean place(FeaturePlaceContext<Template> context) {
            Template config = context.config();
            RandomSource random = context.random();
            if (config.templates().isEmpty() || random.nextDouble() * 100 >= config.chance()) return false;
            Variant variant = config.templates().get(random.nextInt(config.templates().size()));
            WorldGenLevel level = context.level();
            BlockPos origin = context.origin();
            var template = level.getLevel().getStructureManager().get(variant.location()).orElse(null);
            if (template == null) return false;
            var settings = new StructurePlaceSettings().setRotation(Rotation.getRandom(random))
                .addProcessor(BlockIgnoreProcessor.STRUCTURE_BLOCK);
            int radius = variant.grounded() ? variant.radius() : 0;
            for (int distance = 0; distance <= radius; distance++) {
                for (int dy : distance == 0 ? new int[]{0} : new int[]{-distance, distance}) {
                    BlockPos pos = origin.offset(0, dy, 0);
                    var box = template.getBoundingBox(settings, pos);
                    BlockPos min = new BlockPos(box.minX(), box.minY(), box.minZ());
                    BlockPos max = new BlockPos(box.maxX(), box.maxY(), box.maxZ());
                    if (level.isOutsideBuildHeight(min) || level.isOutsideBuildHeight(max) ||
                        !level.ensureCanWrite(min) || !level.ensureCanWrite(max)) continue;
                    BlockPos ground = new BlockPos(box.getCenter().getX(), box.minY() - 1, box.getCenter().getZ());
                    if (variant.grounded() && !level.getBlockState(ground).isFaceSturdy(level, ground, net.minecraft.core.Direction.UP)) continue;
                    if (config.ceilingOffset().isPresent() && pos.getY() >
                        level.getHeight(Heightmap.Types.OCEAN_FLOOR_WG, pos.getX(), pos.getZ()) - config.ceilingOffset().get()) continue;
                    return template.placeInWorld(level, pos, pos, settings, random, Block.UPDATE_CLIENTS);
                }
            }
            return false;
        }
    }
` : ""}}
`;
}
