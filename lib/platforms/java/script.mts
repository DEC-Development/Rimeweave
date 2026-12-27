import type { ContentDefinitions } from "../../compiler/content.mts";
import type { Config } from "../../project/types.mts";
import { bundleNativeRuntime } from "../native-runtime.mts";
export { bundleNativeRuntime, javaRuntimeFacade } from "../native-runtime.mts";

/** Bundle the SDK facade against the Java host supplied by ServerAdapter. */
export async function bundleJavaRuntime(c: Config, nativeEntityIds?: string[],content:ContentDefinitions={blocks:[],items:[]}, fabric=false): Promise<string> {
  return bundleNativeRuntime(c,nativeEntityIds,content,"java",fabric);
}
