package net.fabricmc.loader.api;
public class FabricLoader {
    public static FabricLoader getInstance() { return new FabricLoader(); }
    public Mapping getMappingResolver() { return new Mapping(); }
    public static class Mapping implements MappingResolver {
        public String mapMethodName(String ns, String owner, String name, String desc) { return name; }
        public String mapFieldName(String ns, String owner, String name, String desc) { return name; }
        public String mapClassName(String ns, String name) { return name; }
    }
}
