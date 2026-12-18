#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include "quickjs.h"

/* Experimental synchronous JSON boundary. Never use this without validating
   the embedding environment's native-library policy and thread model. */
typedef int (*HostCall)(const char *, const char *, char *, int);
typedef struct { JSRuntime *rt; JSContext *ctx; HostCall host; } Bridge;
static JSValue call_host(JSContext *ctx, JSValueConst self, int argc, JSValueConst *argv) {
  Bridge *b = JS_GetContextOpaque(ctx);
  if (argc != 2) return JS_ThrowTypeError(ctx, "host call expects operation and JSON");
  const char *op = JS_ToCString(ctx, argv[0]);
  const char *arg = JS_ToCString(ctx, argv[1]);
  if (!op || !arg) { if (op) JS_FreeCString(ctx, op); if (arg) JS_FreeCString(ctx, arg); return JS_EXCEPTION; }
  char out[65536]; out[0] = 0;
  int result = b->host(op, arg, out, (int)sizeof(out));
  JS_FreeCString(ctx, op); JS_FreeCString(ctx, arg);
  if (result != 0) return JS_ThrowInternalError(ctx, "native host call failed");
  out[sizeof(out)-1] = 0;
  return JS_NewString(ctx, out);
}
__declspec(dllexport) Bridge *rime_open(HostCall call) {
  Bridge *b = calloc(1, sizeof(*b)); if (!b) return NULL;
  b->rt = JS_NewRuntime(); if (!b->rt) { free(b); return NULL; }
  b->ctx = JS_NewContext(b->rt); if (!b->ctx) { JS_FreeRuntime(b->rt); free(b); return NULL; }
  b->host = call; JS_SetContextOpaque(b->ctx, b);
  JSValue global = JS_GetGlobalObject(b->ctx);
  JS_SetPropertyStr(b->ctx, global, "__rimeCall", JS_NewCFunction(b->ctx, call_host, "__rimeCall", 2));
  JS_FreeValue(b->ctx, global); return b;
}
__declspec(dllexport) int rime_eval(Bridge *b, const char *source, char *error, int capacity) {
  JSValue value = JS_Eval(b->ctx, source, strlen(source), "rimeweave.js", JS_EVAL_TYPE_GLOBAL);
  int failed = JS_IsException(value);
  if (failed) {
    JSValue exception = JS_GetException(b->ctx);
    const char *message = JS_ToCString(b->ctx, exception);
    if (capacity > 0) snprintf(error, capacity, "%s", message ? message : "JavaScript exception");
    if (message) JS_FreeCString(b->ctx, message);
    JS_FreeValue(b->ctx, exception);
  }
  JS_FreeValue(b->ctx, value); return failed ? -1 : 0;
}
__declspec(dllexport) void rime_close(Bridge *b) {
  if (b) { JS_FreeContext(b->ctx); JS_FreeRuntime(b->rt); free(b); }
}
