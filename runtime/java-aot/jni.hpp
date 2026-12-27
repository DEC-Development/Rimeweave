#pragma once

#include <jni.h>
#include <limits>
#include <stdexcept>
#include <string>
#include <utility>

// Included after the generated gameplay(V) and its runtime in the same translation unit.
namespace rw_jni {
struct State {
  Heap heap;
  unsigned depth = 0;
  bool closing = false;
};

static thread_local JNIEnv* env = nullptr;
static thread_local jobject runtime = nullptr;

struct Scope {
  Heap* previousHeap = current;
  JNIEnv* previousEnv = env;
  jobject previousRuntime = runtime;

  Scope(JNIEnv* jni, jobject receiver, Heap& heap) {
    current = &heap;
    env = jni;
    runtime = receiver;
  }
  ~Scope() {
    current = previousHeap;
    env = previousEnv;
    runtime = previousRuntime;
  }
};

struct PendingException {};
static void check() {
  if (env->ExceptionCheck()) throw PendingException{};
}

static jmethodID method(const char* name, const char* signature) {
  check();
  jclass type = env->GetObjectClass(runtime);
  check();
  jmethodID id = env->GetMethodID(type, name, signature);
  env->DeleteLocalRef(type);
  check();
  return id;
}

static jbyteArray bytes(const std::string& text) {
  if (text.size() > static_cast<size_t>((std::numeric_limits<jsize>::max)()))
    throw std::length_error("String too long for JNI");
  auto length = static_cast<jsize>(text.size());
  jbyteArray result = env->NewByteArray(length);
  check();
  if (length) {
    env->SetByteArrayRegion(result, 0, length, reinterpret_cast<const jbyte*>(text.data()));
    check();
  }
  return result;
}

static V fromBytes(jbyteArray data) {
  if (!data) return V(nullptr);
  jsize length = env->GetArrayLength(data);
  check();
  std::string text(length, '\0');
  if (length) {
    env->GetByteArrayRegion(data, 0, length, reinterpret_cast<jbyte*>(text.data()));
    check();
  }
  return V(std::move(text));
}

// A host error can be caught by gameplay. Leave JNI infrastructure errors pending.
static void checkHost() {
  jthrowable error = env->ExceptionOccurred();
  if (!error) return;
  env->ExceptionClear();
  static const auto describe = method("describeFailure", "(Ljava/lang/Throwable;)[B");
  auto message = static_cast<jbyteArray>(env->CallObjectMethod(runtime, describe, error));
  check();
  throw fromBytes(message);
}

// Bound local references to one callback, even inside long ticks and caught exceptions.
struct Callback {
  const Args& args;
  explicit Callback(const Args& a) : args(a) {
    // A generated finally block may run while a JNI exception is pending.
    check();
    if (env->PushLocalFrame(12) < 0) throw PendingException{};
  }
  ~Callback() { env->PopLocalFrame(nullptr); }

  jbyteArray str(size_t i) { return bytes(arg(args, i).str()); }
  jdouble num(size_t i) { return arg(args, i).num(); }
  jboolean flag(size_t i) { return arg(args, i).truth() ? JNI_TRUE : JNI_FALSE; }

  template<class... T> V run(jmethodID id, T... params) {
    env->CallVoidMethod(runtime, id, params...);
    checkHost();
    return V();
  }
  template<class... T> V string(jmethodID id, T... params) {
    auto result = static_cast<jbyteArray>(env->CallObjectMethod(runtime, id, params...));
    checkHost();
    return fromBytes(result);
  }
  template<class... T> V list(jmethodID id, T... params) {
    auto result = static_cast<jobjectArray>(env->CallObjectMethod(runtime, id, params...));
    checkHost();
    jsize length = env->GetArrayLength(result);
    check();
    Args values;
    values.reserve(length);
    for (jsize i = 0; i < length; ++i) {
      auto item = static_cast<jbyteArray>(env->GetObjectArrayElement(result, i));
      check();
      values.push_back(fromBytes(item));
      env->DeleteLocalRef(item);
    }
    return arr(std::move(values));
  }
};

static V makeBridge() {
  V bridge = obj();
  set(bridge, "supportsEvent", fn([](V, V, const Args& a) -> V {
    static const auto id = method("supportsEvent", "([B)Z");
    Callback j(a);
    jboolean result = env->CallBooleanMethod(runtime, id, j.str(0));
    checkHost();
    return V(result != JNI_FALSE);
  }));
  set(bridge, "game", fn([](V, V, const Args& a) -> V {
    static const auto id = method("game", "([B[B)[B");
    Callback j(a);
    return j.string(id, j.str(0), j.str(1));
  }));
  set(bridge, "watchEvent", fn([](V, V, const Args& a) -> V {
    static const auto id = method("watchEvent", "([BZ)V");
    Callback j(a);
    return j.run(id, j.str(0), j.flag(1));
  }));
  set(bridge, "sendMessage", fn([](V, V, const Args& a) -> V {
    static const auto id = method("sendMessage", "([B)V");
    Callback j(a);
    return j.run(id, j.str(0));
  }));
  set(bridge, "spawnParticle", fn([](V, V, const Args& a) -> V {
    static const auto id = method("spawnParticle", "([BDDD[B[B)V");
    Callback j(a);
    return j.run(id, j.str(0), j.num(1), j.num(2), j.num(3), j.str(4), j.str(5));
  }));
  set(bridge, "spawnEntity", fn([](V, V, const Args& a) -> V {
    static const auto id = method("spawnEntity", "([BDDD[B)[B");
    Callback j(a);
    return j.string(id, j.str(0), j.num(1), j.num(2), j.num(3), j.str(4));
  }));
  set(bridge, "entityIds", fn([](V, V, const Args& a) -> V {
    static const auto id = method("entityIds", "([B)[[B");
    Callback j(a);
    return j.list(id, j.str(0));
  }));
  set(bridge, "entityState", fn([](V, V, const Args& a) -> V {
    static const auto id = method("entityState", "([B)[B");
    Callback j(a);
    return j.string(id, j.str(0));
  }));
  set(bridge, "held", fn([](V, V, const Args& a) -> V {
    static const auto id = method("held", "([B[B)[B");
    Callback j(a);
    return j.string(id, j.str(0), j.str(1));
  }));
  set(bridge, "changeHeld", fn([](V, V, const Args& a) -> V {
    static const auto id = method("changeHeld", "([B[BDZ)I");
    Callback j(a);
    jint result = env->CallIntMethod(runtime, id, j.str(0), j.str(1), j.num(2), j.flag(3));
    checkHost();
    return V(static_cast<int>(result));
  }));
  set(bridge, "sendHud", fn([](V, V, const Args& a) -> V {
    static const auto id = method("sendHud", "([B[B)V");
    Callback j(a);
    return j.run(id, j.str(0), j.str(1));
  }));
  set(bridge, "equipment", fn([](V, V, const Args& a) -> V {
    static const auto id = method("equipment", "([B)[[B");
    Callback j(a);
    return j.list(id, j.str(0));
  }));
  set(bridge, "contentEvents", fn([](V, V, const Args& a) -> V {
    static const auto id = method("contentEvents", "()[[B");
    Callback j(a);
    return j.list(id);
  }));
  set(bridge, "watchContentEvents", fn([](V, V, const Args& a) -> V {
    static const auto id = method("watchContentEvents", "(Z)V");
    Callback j(a);
    return j.run(id, j.flag(0));
  }));
  set(bridge, "entityEvents", fn([](V, V, const Args& a) -> V {
    static const auto id = method("entityEvents", "([B)[[B");
    Callback j(a);
    return j.list(id, j.str(0));
  }));
  set(bridge, "watchEntityEvents", fn([](V, V, const Args& a) -> V {
    static const auto id = method("watchEntityEvents", "([BZ)V");
    Callback j(a);
    return j.run(id, j.str(0), j.flag(1));
  }));
  set(bridge, "entityEvent", fn([](V, V, const Args& a) -> V {
    static const auto id = method("entityEvent", "([B[B)V");
    Callback j(a);
    return j.run(id, j.str(0), j.str(1));
  }));
  set(bridge, "players", fn([](V, V, const Args& a) -> V {
    static const auto id = method("players", "()[[B");
    Callback j(a);
    V snapshots = j.list(id);
    const auto& fields = snapshots.p->elements;
    Args players;
    players.reserve(fields.size()/2);
    for(size_t i=0; i+1<fields.size(); i+=2){
      V player=obj();
      set(player,"id",fields[i]);
      set(player,"name",fields[i+1]);
      set(player,"sendMessage",fn([](V key,V,const Args& args)->V {
        static const auto send=method("playerMessage","([B[B)V");
        Callback callback(args);
        return callback.run(send,bytes(key.text),callback.str(0));
      },fields[i]));
      set(player,"runCommand",fn([](V key,V,const Args& args)->V {
        static const auto run=method("playerCommand","([B[B)V");
        Callback callback(args);
        return callback.run(run,bytes(key.text),callback.str(0));
      },fields[i]));
      players.push_back(player);
    }
    return arr(std::move(players));
  }));
  set(bridge, "playerMessage", fn([](V, V, const Args& a) -> V {
    static const auto id = method("playerMessage", "([B[B)V");
    Callback j(a);
    return j.run(id, j.str(0), j.str(1));
  }));
  set(bridge, "playerCommand", fn([](V, V, const Args& a) -> V {
    static const auto id = method("playerCommand", "([B[B)V");
    Callback j(a);
    return j.run(id, j.str(0), j.str(1));
  }));
  return bridge;
}

static void fallback(JNIEnv* jni) noexcept {
  if (jni->ExceptionCheck()) return;
  if (jclass type = jni->FindClass("java/lang/IllegalStateException"))
    jni->ThrowNew(type, "Native gameplay failure");
}

static void fail(const std::string& message) {
  static const auto id = method("fail", "([B)V");
  env->CallVoidMethod(runtime, id, bytes(message));
}

template<class F> static void protect(F action) noexcept {
  try {
    try {
      action();
    } catch (V& error) {
      if (!env->ExceptionCheck()) fail(error.str());
    } catch (const std::exception& error) {
      if (!env->ExceptionCheck()) fail(error.what());
    }
  } catch (...) {
    // Includes failures while formatting an exception and already pending JNI errors.
    fallback(env);
  }
}

template<class F> static void invoke(JNIEnv* jni, jobject receiver, State* state, F action) noexcept {
  Scope scope(jni, receiver, state->heap);
  ++state->depth;
  protect([&] { action(state->heap); if (state->depth == 1) drainJobs(); });
  // A host callback can re-enter this heap, even via a different Runtime, or close it.
  if (--state->depth == 0) {
    if (state->closing) delete state;
    else protect([&] { state->heap.collect(); });
  }
}
} // namespace rw_jni

extern "C" JNIEXPORT jlong JNICALL Java_dev_rimeweave_Runtime_nativeInit(JNIEnv* jni, jobject receiver) noexcept {
  rw_jni::State* state;
  try {
    state = new rw_jni::State();
  } catch (...) {
    rw_jni::fallback(jni);
    return 0;
  }
  rw_jni::invoke(jni, receiver, state, [](Heap& heap) {
    heap.global = obj();
    install(heap.global);
    V bridge = rw_jni::makeBridge();
    set(heap.global, "__bridge", bridge);
    gameplay(heap.global);
  });
  if (jni->ExceptionCheck()) {
    delete state;
    return 0;
  }
  return reinterpret_cast<jlong>(state);
}

extern "C" JNIEXPORT jboolean JNICALL Java_dev_rimeweave_Runtime_nativeDispatch(
    JNIEnv* jni, jobject receiver, jlong handle, jbyteArray name, jbyteArray payload) noexcept {
  jboolean result = JNI_FALSE;
  rw_jni::invoke(jni, receiver, reinterpret_cast<rw_jni::State*>(handle), [&](Heap& heap) {
    result = call(get(heap.global, "__rimeweaveDispatch"), heap.global,
                  {rw_jni::fromBytes(name), rw_jni::fromBytes(payload)}).truth() ? JNI_TRUE : JNI_FALSE;
  });
  return result;
}

extern "C" JNIEXPORT void JNICALL Java_dev_rimeweave_Runtime_nativeTick(
    JNIEnv* jni, jobject receiver, jlong handle, jboolean dispatchTick) noexcept {
  rw_jni::invoke(jni, receiver, reinterpret_cast<rw_jni::State*>(handle), [&](Heap& heap) {
    call(get(heap.global, "__tick"), heap.global, {V(dispatchTick != JNI_FALSE)});
  });
}

extern "C" JNIEXPORT void JNICALL Java_dev_rimeweave_Runtime_nativeClose(
    JNIEnv* jni, jobject receiver, jlong handle) noexcept {
  rw_jni::invoke(jni, receiver, reinterpret_cast<rw_jni::State*>(handle), [](Heap& heap) {
    V dispose = get(heap.global, "__rimeweaveDispose");
    if (!dispose.nil()) call(dispose, heap.global, {});
  });
}

// No host calls here. Only an explicit, reentrant close can find an active frame.
extern "C" JNIEXPORT void JNICALL Java_dev_rimeweave_Runtime_nativeRelease(
    JNIEnv*, jclass, jlong handle) noexcept {
  auto* state = reinterpret_cast<rw_jni::State*>(handle);
  if (state->depth) state->closing = true;
  else delete state;
}
