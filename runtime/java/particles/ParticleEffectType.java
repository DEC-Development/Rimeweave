package dev.rimeweave.particles;

import com.google.gson.JsonParser;
import com.mojang.serialization.Codec;
import com.mojang.serialization.MapCodec;
import java.util.LinkedHashMap;
import java.util.Map;
import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.core.particles.ParticleType;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;

/** Particle payload sent by the game with the emitter's typed numeric variables. */
public final class ParticleEffectType extends ParticleType<ParticleEffectType.Options> {
    public record Options(ParticleEffectType type, Map<String,Double> variables) implements ParticleOptions {
        public Options {
            if (variables.size() > 128) throw new IllegalArgumentException("Too many particle variables");
            variables.forEach((name,value) -> {
                if (!name.matches("[a-z_][a-z0-9_]{0,63}") || !Double.isFinite(value))
                    throw new IllegalArgumentException("Invalid particle variable: " + name);
            });
            variables = Map.copyOf(variables);
        }
        @Override public ParticleType<?> getType() { return type; }
    }

    private final MapCodec<Options> codec = Codec.unboundedMap(Codec.STRING, Codec.DOUBLE)
        .optionalFieldOf("vars", Map.of()).xmap(values -> new Options(this, values), Options::variables);
    private final StreamCodec<RegistryFriendlyByteBuf, Options> stream = new StreamCodec<>() {
        @Override public Options decode(RegistryFriendlyByteBuf buffer) {
            int count = buffer.readVarInt();
            if (count < 0 || count > 128) throw new IllegalArgumentException("Invalid particle variables count");
            Map<String,Double> values = new LinkedHashMap<>();
            for (int i = 0; i < count; i++) {
                String name = buffer.readUtf(64);
                if (values.put(name, buffer.readDouble()) != null) throw new IllegalArgumentException("Duplicate particle variable: " + name);
            }
            return new Options(ParticleEffectType.this, values);
        }
        @Override public void encode(RegistryFriendlyByteBuf buffer, Options options) {
            buffer.writeVarInt(options.variables.size());
            options.variables.forEach((name,value) -> { buffer.writeUtf(name,64); buffer.writeDouble(value); });
        }
    };

    public ParticleEffectType() { super(false); }
    @Override public MapCodec<Options> codec() { return codec; }
    @Override public StreamCodec<? super RegistryFriendlyByteBuf, Options> streamCodec() { return stream; }
    public Options options(String json) {
        Map<String,Double> values = new LinkedHashMap<>();
        JsonParser.parseString(json).getAsJsonObject().entrySet().forEach(entry -> values.put(entry.getKey(), entry.getValue().getAsDouble()));
        return new Options(this, values);
    }
}
