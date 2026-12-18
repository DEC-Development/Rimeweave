package net.fabricmc.loader.api;
public interface MappingResolver {
    String mapMethodName(String namespace, String owner, String name, String descriptor);
    String mapFieldName(String namespace, String owner, String name, String descriptor);
    String mapClassName(String namespace, String name);
}
