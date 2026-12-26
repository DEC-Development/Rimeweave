package dev.rimeweave.particles;

import com.mojang.blaze3d.platform.GlStateManager;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.BufferBuilder;
import com.mojang.blaze3d.vertex.BufferUploader;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.MeshData;
import com.mojang.blaze3d.vertex.Tesselator;
import com.mojang.blaze3d.vertex.VertexConsumer;
import com.mojang.blaze3d.vertex.VertexFormat;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.IdentityHashMap;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.particle.*;
import net.minecraft.client.renderer.texture.TextureAtlas;
import net.minecraft.util.RandomSource;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.phys.Vec3;
import org.joml.Quaternionf;
import org.joml.Vector3f;
import org.joml.Matrix4f;

/** Shared Java 1.21.1 client simulation for compiled Bedrock particle resources. */
public final class ParticleClient {
    @FunctionalInterface public interface Expr { double eval(Context p); }
    public static final class Context {
        final RandomSource rng;
        final Map<String,Double> variables;
        final Context emitter;
        final double[] randoms = new double[4];
        double age, lifetime, frame;
        Context(RandomSource rng, Map<String,Double> variables, Context emitter) {
            this.rng = rng;
            this.variables = variables;
            this.emitter = emitter == null ? this : emitter;
            for (int i = 0; i < randoms.length; i++) randoms[i] = rng.nextDouble();
        }
        double random(double min, double max) { return min + rng.nextDouble() * (max - min); }
        double variable(String name, double fallback) { return variables.getOrDefault(name, fallback); }
    }

    public record Flipbook(Expr[] step, Expr fps, Expr frames, boolean stretch, boolean loop) {}
    public record Tint(Expr[] color, Expr interpolant, double[] stops, Expr[][] colors) {}
    public enum Material { OPAQUE, TRANSLUCENT, ADDITIVE }

    public record Plan(boolean steady, Expr count, Expr rate, Expr limit, Expr duration, int loopTicks,
                       String shape, Expr[] dimensions, Expr[] offset, boolean surface,
                       String direction, Expr[] directionVector, Expr life, Expr speed, Expr[] initialVelocity,
                       Expr[] acceleration, Expr drag, Expr angle, Expr spin, Expr angularAcceleration, Expr angularDrag,
                       Expr[] size, String facing,
                       Expr[] uv, Expr[] uvSize, double width, double height, Flipbook flipbook, Tint tint,
                       Material material, boolean lit, boolean collision, Expr collisionEnabled,
                       Expr collisionRadius, Expr collisionDrag, Expr restitution, boolean expireOnContact) {}

    private record Registered(Plan plan,SpriteSet sprites) {}
    private static final Map<ParticleEffectType,Registered> REGISTERED=new IdentityHashMap<>();

    public static ParticleProvider<ParticleEffectType.Options> provider(ParticleEffectType type,Plan plan, SpriteSet sprites) {
        REGISTERED.put(type,new Registered(plan,sprites));
        return (options, level, x, y, z, vx, vy, vz) -> new Emitter(level, x, y, z, plan, sprites, options.variables());
    }

    /** State-owned emitter. The model refreshes its pose on render; client ticks own spawning and cleanup. */
    public static final class Attachment implements AutoCloseable {
        private final ClientLevel level;
        private final boolean local;
        private final Matrix4f basis=new Matrix4f();
        private Vec3 origin;
        private long lastUpdate;
        private Emitter emitter;
        private boolean closed;
        private Attachment(ClientLevel level,boolean local,Vec3 origin,Matrix4f basis){this.level=level;this.local=local;update(origin,basis);}
        public void update(Vec3 origin,Matrix4f basis){this.origin=origin;this.basis.set(basis);lastUpdate=level.getGameTime();}
        public boolean isAlive(){return !closed&&emitter!=null&&emitter.isAlive();}
        private boolean fresh(){return !closed&&level.getGameTime()-lastUpdate<=3;}
        private Vec3 direction(Vec3 value){Vector3f transformed=basis.transformDirection(new Vector3f((float)value.x,(float)value.y,(float)value.z));return new Vec3(transformed.x,transformed.y,transformed.z);}
        private Vec3 point(Vec3 offset){return origin.add(direction(offset));}
        @Override public void close(){if(closed)return;closed=true;if(emitter!=null){if(local)emitter.live.forEach(Visual::remove);emitter.remove();emitter=null;}}
    }

    public static Attachment attach(ParticleEffectType.Options options,ClientLevel level,Vec3 origin,Matrix4f basis,boolean local){
        Registered registered=REGISTERED.get(options.type());
        if(registered==null||!registered.plan.steady||registered.plan.loopTicks>0)throw new IllegalArgumentException("Attached particle requires a registered steady emitter without finite loops");
        if(local&&registered.plan.collision)throw new IllegalArgumentException("Local attachments cannot use world particle collision");
        Attachment attachment=new Attachment(level,local,origin,basis);
        attachment.emitter=new Emitter(level,origin.x,origin.y,origin.z,registered.plan,registered.sprites,options.variables(),attachment);
        Minecraft.getInstance().particleEngine.add(attachment.emitter);
        return attachment;
    }

    private static double value(Expr expression, Context context) {
        double result = expression.eval(context);
        return Double.isFinite(result) ? result : 0;
    }
    private static Vec3 vec(Expr[] values, Context context) {
        return new Vec3(value(values[0], context), value(values[1], context), value(values[2], context));
    }
    private static int count(double value) { return (int)Math.max(0, Math.min(4096, value)); }
    private static int ticks(double seconds) { return (int)Math.max(1, Math.min(Integer.MAX_VALUE, Math.ceil(seconds * 20))); }
    private static Vec3 unit(RandomSource random) {
        double y = random.nextDouble() * 2 - 1;
        double angle = random.nextDouble() * Math.PI * 2;
        double radius = Math.sqrt(1 - y * y);
        return new Vec3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    }

    private static final class Emitter extends NoRenderParticle {
        private final Plan plan;
        private final SpriteSet sprites;
        private final Context context;
        private final List<Visual> live = new ArrayList<>();
        private final Attachment attachment;
        private double remainder;

        Emitter(ClientLevel level, double x, double y, double z, Plan plan, SpriteSet sprites, Map<String,Double> variables) {
            this(level,x,y,z,plan,sprites,variables,null);
        }
        Emitter(ClientLevel level, double x, double y, double z, Plan plan, SpriteSet sprites, Map<String,Double> variables,Attachment attachment) {
            super(level, x, y, z);
            this.plan = plan;
            this.sprites = sprites;
            this.context = new Context(random, variables, null);
            this.attachment=attachment;
            this.lifetime = plan.loopTicks > 0 ? plan.loopTicks : ticks(value(plan.duration, context));
            this.context.lifetime = lifetime / 20.0;
        }

        @Override public void tick() {
            if(attachment!=null){if(!attachment.fresh()){attachment.close();return;}setPos(attachment.origin.x,attachment.origin.y,attachment.origin.z);}
            else if (age >= lifetime) { remove(); return; }
            context.age = age / 20.0;
            if (plan.steady) {
                long now = level.getGameTime();
                live.removeIf(particle -> !particle.isAlive() || now >= particle.expires);
                remainder += Math.max(0, value(plan.rate, context)) / 20;
                int requested = count(remainder);
                remainder -= Math.floor(remainder);
                int available = Math.max(0, count(value(plan.limit, context)) - live.size());
                for (int i = 0; i < Math.min(requested, available); i++) emit();
            } else {
                int amount = count(value(plan.count, context));
                for (int i = 0; i < amount; i++) emit();
                remove();
            }
            age=attachment==null?age+1:(age+1)%lifetime;
        }

        @Override public void remove() {
            super.remove();
            live.clear();
        }

        private void emit() {
            Context particle = new Context(random, context.variables, context);
            Vec3 extent = vec(plan.dimensions, particle), outward = unit(random), relative = Vec3.ZERO;
            if (plan.shape.equals("sphere")) {
                double radius = Math.max(0, extent.x) * (plan.surface ? 1 : Math.cbrt(random.nextDouble()));
                relative = outward.scale(radius);
            } else if (plan.shape.equals("disc")) {
                double angle = random.nextDouble() * 2 * Math.PI;
                double radius = Math.max(0, extent.x) * (plan.surface ? 1 : Math.sqrt(random.nextDouble()));
                outward = new Vec3(Math.cos(angle), 0, Math.sin(angle));
                relative = outward.scale(radius);
            } else if (plan.shape.equals("box")) {
                double a = Math.abs(extent.x), b = Math.abs(extent.y), c = Math.abs(extent.z);
                double px = particle.random(-a, a), py = particle.random(-b, b), pz = particle.random(-c, c);
                if (plan.surface) {
                    double total = a*b + b*c + a*c, face = random.nextDouble() * total;
                    double sign = random.nextBoolean() ? 1 : -1;
                    if (face < b*c) px = sign*a;
                    else if (face < b*c + a*c) py = sign*b;
                    else pz = sign*c;
                }
                relative = new Vec3(px, py, pz);
                if (relative.lengthSqr() > 1e-12) outward = relative.normalize();
            }
            Vec3 direction = switch (plan.direction) {
                case "inwards" -> outward.reverse();
                case "vector" -> vec(plan.directionVector, particle).normalize();
                default -> outward;
            };
            Vec3 offset=vec(plan.offset,particle).add(relative);
            Vec3 position=attachment==null?new Vec3(x,y,z).add(offset):attachment.point(offset);
            Vec3 worldDirection=attachment==null?direction:attachment.direction(direction).normalize();
            Visual visual = new Visual(level, position, worldDirection, plan, particle, sprites, attachment, offset, direction);
            Minecraft.getInstance().particleEngine.add(visual);
            if (plan.steady) live.add(visual);
        }
    }

    private static final class Visual extends TextureSheetParticle {
        private final Plan plan;
        private final Context context;
        private final float[] rgba = new float[4];
        private final Attachment attachment;
        private Vec3 localPosition,localPrevious,localVelocity;
        private final Vec3 initialDirection;
        private final long expires;
        private double angle, previousAngle, angularVelocity;

        Visual(ClientLevel level, Vec3 position, Vec3 direction, Plan plan, Context context, SpriteSet sprites,Attachment attachment,Vec3 localOffset,Vec3 localDirection) {
            super(level, position.x, position.y, position.z);
            this.plan = plan;
            this.context = context;
            this.attachment = attachment != null && attachment.local ? attachment : null;
            context.lifetime = Math.max(0.05, value(plan.life, context));
            this.lifetime = ticks(context.lifetime);
            // The engine can evict a queued particle without ticking it to removal.
            this.expires = level.getGameTime() + lifetime + 2L;
            double speed = plan.speed == null ? 0 : value(plan.speed, context) / 20;
            Vec3 localSpeed = plan.initialVelocity == null
                    ? localDirection.scale(speed)
                    : vec(plan.initialVelocity, context).scale(1.0 / 20);
            Vec3 velocity = plan.initialVelocity == null
                    ? direction.scale(speed)
                    : attachment == null ? localSpeed : attachment.direction(localSpeed);
            initialDirection = direction;
            angle = previousAngle = value(plan.angle, context);
            angularVelocity = value(plan.spin, context);
            if (this.attachment != null) {
                localPosition = localPrevious = localOffset;
                localVelocity = localSpeed;
            }
            setParticleSpeed(velocity.x, velocity.y, velocity.z);
            setSprite(sprites.get(0, 1));
            float radius = (float)Math.max(0.001, value(plan.collisionRadius, context));
            setSize(radius * 2, radius * 2);
            setPos(x, y, z);
        }

        @Override public float getQuadSize(float partialTick) {
            context.frame = partialTick;
            context.age = Math.min(context.lifetime, (age + partialTick) / 20.0);
            return (float)Math.max(0, Math.max(value(plan.size[0], context), value(plan.size[1], context)));
        }

        @Override public ParticleRenderType getRenderType() {
            return switch (plan.material) {
                case ADDITIVE -> ParticleRenderType.CUSTOM;
                case TRANSLUCENT -> ParticleRenderType.PARTICLE_SHEET_TRANSLUCENT;
                case OPAQUE -> ParticleRenderType.PARTICLE_SHEET_OPAQUE;
            };
        }

        @Override public void tick() {
            xo = x; yo = y; zo = z;
            if (age++ >= lifetime) { remove(); return; }
            context.age = age / 20.0;
            context.frame = 0;
            previousAngle = angle;
            angularVelocity = (angularVelocity + value(plan.angularAcceleration, context) / 20)
                    * Math.max(0, 1 - value(plan.angularDrag, context) / 20);
            angle += angularVelocity / 20;
            Vec3 acceleration = vec(plan.acceleration, context).scale(1.0 / 400);
            double drag = Math.max(0, 1 - value(plan.drag, context) / 20);
            if(attachment!=null){
                if(attachment.closed){remove();return;}
                localPrevious=localPosition;localVelocity=localVelocity.add(acceleration).scale(drag);localPosition=localPosition.add(localVelocity);
                Vec3 position=attachment.point(localPosition);setPos(position.x,position.y,position.z);return;
            }
            Vec3 velocity = new Vec3(xd, yd, zd).add(acceleration).scale(drag);
            Vec3 movement = velocity;
            if (plan.collision && value(plan.collisionEnabled, context) != 0) {
                movement = Entity.collideBoundingBox(null, velocity, getBoundingBox(), level, List.of());
                if (!movement.equals(velocity)) {
                    if (plan.expireOnContact) { remove(); return; }
                    double bounce = Math.max(0, value(plan.restitution, context));
                    double friction = Math.max(0, 1 - value(plan.collisionDrag, context) / 20);
                    velocity = new Vec3(movement.x == velocity.x ? velocity.x * friction : -velocity.x * bounce,
                            movement.y == velocity.y ? velocity.y * friction : -velocity.y * bounce,
                            movement.z == velocity.z ? velocity.z * friction : -velocity.z * bounce);
                }
            }
            setBoundingBox(getBoundingBox().move(movement));
            setLocationFromBoundingbox();
            setParticleSpeed(velocity.x, velocity.y, velocity.z);
        }

        @Override public void render(VertexConsumer vertices, Camera camera, float partialTick) {
            if (plan.material != Material.ADDITIVE) {
                renderQuad(vertices, camera, partialTick);
                return;
            }
            // CUSTOM starts with depth writes on and blending off. Its batch can also
            // hold other particles, so flush our quad independently of that batch.
            Tesselator tessellator = RenderSystem.renderThreadTesselator();
            int texture = RenderSystem.getShaderTexture(0);
            try {
                BufferBuilder buffer = tessellator.begin(VertexFormat.Mode.QUADS, DefaultVertexFormat.PARTICLE);
                renderQuad(buffer, camera, partialTick);
                MeshData mesh = buffer.buildOrThrow();
                RenderSystem.setShaderTexture(0, TextureAtlas.LOCATION_PARTICLES);
                RenderSystem.enableBlend();
                if (Minecraft.useShaderTransparency()) {
                    // Fabulous composites a separate particle target using alpha.
                    RenderSystem.defaultBlendFunc();
                } else {
                    RenderSystem.depthMask(false);
                    RenderSystem.blendFuncSeparate(GlStateManager.SourceFactor.SRC_ALPHA, GlStateManager.DestFactor.ONE,
                            GlStateManager.SourceFactor.ZERO, GlStateManager.DestFactor.ONE);
                }
                BufferUploader.drawWithShader(mesh);
            } finally {
                tessellator.clear();
                RenderSystem.setShaderTexture(0, texture);
                RenderSystem.depthMask(true);
                RenderSystem.defaultBlendFunc();
                RenderSystem.disableBlend();
            }
        }

        private void renderQuad(VertexConsumer vertices, Camera camera, float partialTick) {
            context.frame = partialTick;
            context.age = Math.min(context.lifetime, (age + partialTick) / 20.0);
            float halfWidth = (float)Math.max(0, value(plan.size[0], context));
            float halfHeight = (float)Math.max(0, value(plan.size[1], context));
            double u = value(plan.uv[0], context), v = value(plan.uv[1], context);
            if (plan.flipbook != null) {
                Flipbook book = plan.flipbook;
                int frames = Math.max(1, count(value(book.frames, context)));
                double progress = book.stretch ? context.age / context.lifetime * frames : context.age * value(book.fps, context);
                int frame = (int)Math.max(0, Math.floor(progress));
                frame = book.loop ? frame % frames : Math.min(frame, frames - 1);
                u += frame * value(book.step[0], context);
                v += frame * value(book.step[1], context);
            }
            float u0 = (float)(u / plan.width);
            float v0 = (float)(v / plan.height);
            float u1 = u0 + (float)(value(plan.uvSize[0], context) / plan.width);
            float v1 = v0 + (float)(value(plan.uvSize[1], context) / plan.height);
            Quaternionf rotation = new Quaternionf(camera.rotation());
            if (plan.facing.endsWith("_y")) rotation.rotationY((float)Math.toRadians(-camera.getYRot()));
            if (plan.facing.equals("direction_z")) {
                Vec3 direction = attachment == null ? new Vec3(xd, yd, zd) : attachment.direction(localVelocity);
                if (direction.lengthSqr() < 1e-12) direction = initialDirection;
                if (direction.lengthSqr() >= 1e-12) {
                    Vec3 normal = direction.normalize();
                    rotation.rotationTo(0, 0, 1, (float)normal.x, (float)normal.y, (float)normal.z);
                }
            }
            rotation.rotateZ((float)Math.toRadians(previousAngle + (angle - previousAngle) * partialTick));
            Vec3 eye = camera.getPosition();
            Vec3 rendered=attachment==null?new Vec3(xo+(x-xo)*partialTick,yo+(y-yo)*partialTick,zo+(z-zo)*partialTick):attachment.point(localPrevious.lerp(localPosition,partialTick));
            float px=(float)(rendered.x-eye.x),py=(float)(rendered.y-eye.y),pz=(float)(rendered.z-eye.z);
            updateColor();
            float r = rgba[0], g = rgba[1], b = rgba[2], a = rgba[3];
            int light = plan.lit ? getLightColor(partialTick) : 0xF000F0;
            vertex(vertices, rotation, px, py, pz, halfWidth, -halfHeight, u1, v1, r,g,b,a,light);
            vertex(vertices, rotation, px, py, pz, halfWidth, halfHeight, u1, v0, r,g,b,a,light);
            vertex(vertices, rotation, px, py, pz, -halfWidth, halfHeight, u0, v0, r,g,b,a,light);
            vertex(vertices, rotation, px, py, pz, -halfWidth, -halfHeight, u0, v1, r,g,b,a,light);
        }

        private void updateColor() {
            Tint tint = plan.tint;
            if (tint.color != null) {
                for (int i = 0; i < 4; i++) rgba[i] = clampColor(value(tint.color[i], context));
                return;
            }
            double position = value(tint.interpolant, context);
            int upper = 0;
            while (upper < tint.stops.length - 1 && position > tint.stops[upper]) upper++;
            int lower = Math.max(0, upper - 1);
            double mix = lower == upper ? 0 : Math.max(0, Math.min(1, (position-tint.stops[lower])/(tint.stops[upper]-tint.stops[lower])));
            for (int i = 0; i < 4; i++) {
                double a = value(tint.colors[lower][i], context), b = value(tint.colors[upper][i], context);
                rgba[i] = clampColor(a + (b-a)*mix);
            }
        }
        private static float clampColor(double value) { return (float)Math.max(0, Math.min(1, value)); }
        private void vertex(VertexConsumer consumer, Quaternionf rotation, float x, float y, float z, float dx, float dy,
                            float u, float v, float r, float g, float b, float a, int light) {
            Vector3f position = new Vector3f(dx, dy, 0).rotate(rotation).add(x, y, z);
            consumer.addVertex(position.x(), position.y(), position.z())
                .setUv(sprite.getU0() + (sprite.getU1()-sprite.getU0())*u, sprite.getV0() + (sprite.getV1()-sprite.getV0())*v)
                .setColor(r, g, b, a).setLight(light);
        }
    }
}
