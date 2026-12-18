package rimeweave.mod_mock;

public final class ParticleEffects {
    public static int calls;
    public static void spawn(Object server, String effect, String dimension, double x, double y, double z, String variables) {
        if (server == null || !effect.equals("mock:snow") || !dimension.equals("end") || x != 1 || y != 2 || z != 3)
            throw new AssertionError("Invalid particle bridge payload");
        if (!variables.equals("{\"scale\":2.5}")) throw new AssertionError("Invalid particle variables " + variables);
        calls++;
    }
}
