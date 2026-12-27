#pragma once

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <optional>
#include <string>
#include <unordered_set>
#include <utility>
#include <vector>

namespace aot_objects {
using std::size_t;
using std::string;

inline void requireObject(V v) {
    if (!v.p) throw V("TypeError: Expected an object");
}

inline void requireValue(V v) {
    if (v.nil()) throw V("TypeError: Cannot convert null or undefined to object");
}

inline bool same(V x, V y) {
    if (x.isNumber() && y.isNumber()) {
        double a = x.num(), b = y.num();
        if (a == 0 && b == 0) return std::signbit(a) == std::signbit(b);
        if (std::isnan(a)) return std::isnan(b);
    }
    return eq(x, y);
}

// Native fields outside order are traced but not enumerated. 0xff cannot
// occur in a UTF-8 property name. Keep attributes local to their owner.
constexpr int writable = 1, enumerable = 2, configurable = 4;
constexpr int ordinary = writable | enumerable | configurable;
constexpr const char* closed = "\xff\xff";
inline string attributesKey(const string& key) { return '\xff' + key; }

inline bool extensible(V v) { return v.p && !v.p->fields.contains(closed); }

inline V member(const std::unordered_map<string, V>& fields, const string& key) {
    auto it = fields.find(key);
    return it == fields.end() ? V() : it->second;
}

inline V prototype(V v) {
    if (v.p && !v.p->proto.isUndefined()) return v.p->proto;
    if (!current->global.p) return nullptr;
    auto& globals = current->global.p->fields;
    string name = v.isFunction() ? "Function" : v.isString() ? "String" :
                  v.isNumber() ? "Number" : v.isBool() ? "Boolean" :
                  v.p && !v.p->kind.empty() ? v.p->kind : "Object";
    V ctor = member(globals, name);
    if (!ctor.isFunction()) ctor = member(globals, "Object");
    return ctor.isFunction() ? get(ctor, "prototype") : V(nullptr);
}

inline bool hasOwn(V v, const string& key) {
    if (v.isString()) return key == "length" || indexOfKey(key) < get(v, "length").num();
    return own(v, key);
}

inline int attributes(V v, const string& key) {
    if (v.isString()) return key == "length" ? 0 : enumerable;
    V bits = member(v.p->fields, attributesKey(key));
    if (bits.isNumber()) return int(bits.num());
    if ((v.isArray() && key == "length") || (v.isFunction() && key == "prototype")) return writable;
    return ordinary;
}

// Include setter-only literals, lazy function prototypes and non-enumerable
// data fields. Reading the names must never evaluate a property getter.
inline Args names(V v) {
    requireValue(v);
    Args result;
    if (v.isString()) {
        double length = get(v, "length").num();
        for (size_t i = 0; i < length; ++i) result.emplace_back(std::to_string(i));
        result.emplace_back("length");
        return result;
    }
    if (!v.p) return result;
    if (v.p->vector3) return {"x", "y", "z"};
    std::unordered_set<string> seen;
    if (v.isArray()) {
        for (size_t i = 0; i < v.p->elements.size(); ++i) result.emplace_back(std::to_string(i));
        result.emplace_back("length");
        seen.insert("length");
    }
    for (const string& key : v.p->order) {
        if (seen.insert(key).second) result.emplace_back(key);
    }
    for (auto fields : {&v.p->getters, &v.p->setters, &v.p->fields}) {
        for (const auto& [key, value] : *fields) {
            if (!key.empty() && key.front() == '\xff') continue;
            if (seen.insert(key).second) result.emplace_back(key);
        }
    }
    // Integer indices precede ordinary strings in ECMAScript own-key order.
    std::stable_sort(result.begin(), result.end(), [](const V& a, const V& b) {
        auto i = indexOfKey(a.text), j = indexOfKey(b.text);
        return i < UINT32_MAX && i < j;
    });
    return result;
}

inline bool visible(V v, const string& key) {
    return hasOwn(v, key) && (attributes(v, key) & enumerable);
}

inline constexpr auto readOnly = +[](V, V, const Args&) -> V {
    throw V("TypeError: Cannot assign to a read-only property");
};
inline constexpr auto undefinedGetter = +[](V, V, const Args&) -> V { return {}; };

struct Property {
    V value, getter, setter;
    int flags = 0;
    bool accessor = false;
};

inline Property property(V v, const string& key) {
    Property p;
    p.flags = attributes(v, key);
    if (v.p) {
        p.getter = member(v.p->getters, key);
        p.setter = member(v.p->setters, key);
        if (p.setter.isFunction() && p.setter.p->code == readOnly) p.setter = V();
        p.accessor = v.p->getters.contains(key) || !p.setter.isUndefined();
        if (p.getter.isFunction() && p.getter.p->code == undefinedGetter) p.getter = V();
    }
    if (p.accessor) p.flags &= ~writable;
    else p.value = get(v, key);
    return p;
}

inline V describe(V v, const string& key) {
    if (!hasOwn(v, key)) return {};
    Property p = property(v, key);
    V d = obj();
    if (p.accessor) {
        set(d, "get", p.getter);
        set(d, "set", p.setter);
    } else {
        set(d, "value", p.value);
        set(d, "writable", bool(p.flags & writable));
    }
    set(d, "enumerable", bool(p.flags & enumerable));
    set(d, "configurable", bool(p.flags & configurable));
    return d;
}

// Missing descriptor members are distinct from explicit undefined.
struct Definition {
    std::optional<V> value, getter, setter;
    int mask = 0, flags = 0;
    bool data() const { return value || (mask & writable); }
    bool accessor() const { return getter || setter; }
};

inline std::optional<V> descriptorField(V d, const char* key) {
    for (V p = d; p.p; p = prototype(p)) if (own(p, key)) return get(d, key);
    return std::nullopt;
}

inline void readFlag(Definition& d, V source, const char* key, int flag) {
    if (auto x = descriptorField(source, key)) {
        d.mask |= flag;
        if (x->truth()) d.flags |= flag;
    }
}

inline Definition definition(V source) {
    requireObject(source);
    Definition d;
    readFlag(d, source, "enumerable", enumerable);
    readFlag(d, source, "configurable", configurable);
    d.value = descriptorField(source, "value");
    readFlag(d, source, "writable", writable);
    d.getter = descriptorField(source, "get");
    if (d.getter && !d.getter->isUndefined() && !d.getter->isFunction()) throw V("TypeError: Invalid getter");
    d.setter = descriptorField(source, "set");
    if (d.setter && !d.setter->isUndefined() && !d.setter->isFunction()) throw V("TypeError: Invalid setter");
    if (d.data() && d.accessor()) throw V("TypeError: Mixed data and accessor descriptor");
    return d;
}

inline void store(V v, const string& key, const Property& p) {
    expandVector(v.p);
    auto& node = *v.p;
    if (v.isArray() && (key == "length" || indexOfKey(key) < UINT32_MAX)) {
        if (p.accessor) throw V("TypeError: Native array indices require data properties");
        set(v, key, p.value);
    } else {
        if (std::find(node.order.begin(), node.order.end(), key) == node.order.end()) node.order.push_back(key);
        if (p.accessor) {
            node.fields.erase(key);
            node.getters[key] = p.getter.isUndefined() ? fn(undefinedGetter) : p.getter;
            node.setters[key] = p.setter.isUndefined() ? fn(readOnly) : p.setter;
        } else {
            // Define an own field directly. Assignment could invoke an inherited setter.
            node.getters.erase(key);
            node.fields[key] = p.value;
            if (p.flags & writable) node.setters.erase(key);
            else node.setters[key] = fn(readOnly);
        }
    }
    if (p.flags == ordinary) node.fields.erase(attributesKey(key));
    else node.fields[attributesKey(key)] = p.flags;
}

inline void define(V v, const string& key, const Definition& d) {
    const bool exists = own(v, key);
    if (!exists && !extensible(v)) throw V("TypeError: Object is not extensible");
    Property p = exists ? property(v, key) : Property{};
    bool changeKind = p.accessor ? d.data() : d.accessor();
    if (exists && !(p.flags & configurable)) {
        if (changeKind || (d.flags & configurable) || ((p.flags ^ d.flags) & d.mask & enumerable) ||
            (p.accessor && ((d.getter && !same(*d.getter, p.getter)) || (d.setter && !same(*d.setter, p.setter)))) ||
            (!p.accessor && !(p.flags & writable) && ((d.flags & writable) || (d.value && !same(*d.value, p.value)))))
            throw V("TypeError: Cannot redefine property " + key);
    }
    if (changeKind) {
        p.accessor = !p.accessor;
        p.flags &= ~writable;
        p.value = p.getter = p.setter = V();
    }
    p.flags = (p.flags & ~d.mask) | d.flags;
    if (d.value) p.value = *d.value;
    if (d.getter) p.getter = *d.getter;
    if (d.setter) p.setter = *d.setter;
    store(v, key, p);
}

// A complete descriptor includes both accessor slots, even when one is undefined.
inline Definition definition(Property p) {
    Definition d;
    d.flags = p.flags;
    if (p.accessor) {
        d.mask = enumerable | configurable;
        d.getter = std::move(p.getter);
        d.setter = std::move(p.setter);
    } else {
        d.mask = ordinary;
        d.value = std::move(p.value);
    }
    return d;
}

inline V defineMany(V v, V source, bool copyOwn = false) {
    requireObject(v);
    auto keys = names(source);
    std::vector<std::pair<string, Definition>> definitions;
    definitions.reserve(keys.size());
    for (const V& key : keys) {
        if (copyOwn) {
            if (hasOwn(source, key.text)) definitions.emplace_back(key.text, definition(property(source, key.text)));
        } else if (visible(source, key.text)) {
            definitions.emplace_back(key.text, definition(get(source, key)));
        }
    }
    for (const auto& [key, d] : definitions) define(v, key, d);
    return v;
}

// definition(V) can observe inherited members missing from a descriptor.
// Inspect the ordinary prototype without calling a replaced prototype getter.
inline bool plainDescriptorPrototype() {
    if (!current->global.p) return true;
    V object = member(current->global.p->fields, "Object");
    if (!object.isFunction() || object.p->getters.contains("prototype")) return false;
    V proto = member(object.p->fields, "prototype");
    return proto.p && proto.p->proto.tag == V::Null && !own(proto, "get") && !own(proto, "set") &&
           !own(proto, "value") && !own(proto, "writable");
}

inline V box(V x) {
    if (x.p) return x;
    V v = obj();
    if (x.nil()) return v;
    v.p->kind = x.isString() ? "String" : x.isNumber() ? "Number" : "Boolean";
    v.p->elements = {x};
    if (x.isString()) {
        for (V key : names(x)) store(v, key.str(), property(x, key.str()));
    }
    return v;
}

inline V setPrototype(V target, V proto) {
    requireValue(target);
    if (!proto.p && (!proto.nil() || proto.isUndefined())) throw V("TypeError: Invalid prototype");
    if (!target.p || eq(prototype(target), proto)) return target;
    if (!extensible(target)) throw V("TypeError: Object is not extensible");
    for (V p = proto; p.p; p = prototype(p)) {
        if (p.p == target.p) throw V("TypeError: Cyclic prototype");
    }
    target.p->proto = proto;
    return target;
}

inline V integrity(V target, const string& op) {
    if (op == "isExtensible") return extensible(target);
    bool check = op == "isFrozen" || op == "isSealed";
    if (check && extensible(target)) return false;
    if (!target.p) return check ? V(true) : target;
    if (!check) target.p->fields[closed] = true;
    if (op == "preventExtensions") return target;
    bool freeze = op == "freeze" || op == "isFrozen";
    for (V key : names(target)) {
        Property p = property(target, key.str());
        int remove = configurable | (freeze ? writable : 0);
        if (!(p.flags & remove)) continue;
        if (check) return false;
        p.flags &= ~remove;
        store(target, key.str(), p);
    }
    return check ? V(true) : target;
}

inline V objectStatic(V env, V, const Args& a) {
    string op = env.str();
    V x = arg(a, 0), y = arg(a, 1);
    if (op == "is") return same(x, y);
    if (op == "create") {
        if (!x.p && (!x.nil() || x.isUndefined())) throw V("TypeError: Invalid prototype");
        V result = obj();
        result.p->proto = x;
        return y.isUndefined() ? result : defineMany(result, y);
    }
    if (op == "defineProperty") {
        requireObject(x);
        define(x, y.str(), definition(arg(a, 2)));
        return x;
    }
    if (op == "defineProperties") return defineMany(x, y);
    if (op == "setPrototypeOf") return setPrototype(x, y);
    if (op == "freeze" || op == "seal" || op == "preventExtensions" ||
        op == "isFrozen" || op == "isSealed" || op == "isExtensible") return integrity(x, op);
    requireValue(x);
    if (op == "getPrototypeOf") return prototype(x);
    if (op == "hasOwn") return hasOwn(x, y.str());
    if (op == "getOwnPropertyDescriptor") return describe(x, y.str());
    if (op == "getOwnPropertyDescriptors") {
        V result = obj();
        for (V key : names(x)) {
            V d = describe(x, key.str());
            if (!d.isUndefined()) set(result, key, d);
        }
        return result;
    }
    if (op == "getOwnPropertyNames") return arr(names(x));
    if (op == "getOwnPropertySymbols") return arr({}); // Native keys are strings.
    if (op == "assign") {
        V target = box(x);
        for (size_t i = 1; i < a.size(); ++i) {
            V source = a[i];
            if (source.nil()) continue;
            for (V key : names(source)) {
                if (!visible(source, key.str())) continue;
                V value = get(source, key);
                if (!extensible(target) && !own(target, key)) throw V("TypeError: Object is not extensible");
                set(target, key, value);
            }
        }
        return target;
    }
    if (op == "fromEntries") {
        V result = obj();
        for (V entry : items(x)) {
            requireObject(entry);
            V key = get(entry, "0");
            set(result, key, get(entry, "1"));
        }
        return result;
    }
    if (op == "groupBy") {
        if (!y.isFunction()) throw V("TypeError: Invalid grouping callback");
        V result = obj();
        result.p->proto = nullptr;
        size_t i = 0;
        for (V item : items(x)) {
            V key = call(y, V(), {item, V(double(i++))});
            if (!own(result, key)) set(result, key, arr({}));
            get(result, key).p->elements.push_back(item);
        }
        return result;
    }
    Args result;
    for (V key : names(x)) {
        if (!visible(x, key.str())) continue;
        if (op == "keys") result.push_back(key);
        else if (op == "values") result.push_back(get(x, key));
        else result.push_back(arr({key, get(x, key)}));
    }
    return arr(std::move(result));
}

inline V objectInstance(V env, V self, const Args& a) {
    string op = env.str();
    if (op == "toString") {
        string tag = self.isUndefined() ? "Undefined" : self.nil() ? "Null" :
                     self.isString() ? "String" : self.isNumber() ? "Number" : self.isBool() ? "Boolean" :
                     self.isFunction() ? "Function" : self.p->kind.empty() ? "Object" : self.p->kind;
        return "[object " + tag + "]";
    }
    requireValue(self);
    V x = arg(a, 0);
    if (op == "hasOwnProperty") return hasOwn(self, x.str());
    if (op == "propertyIsEnumerable") return visible(self, x.str());
    if (op == "isPrototypeOf") {
        if (!x.p) return false;
        for (V p = prototype(x); p.p; p = prototype(p)) if (eq(p, self)) return true;
        return false;
    }
    if (op == "toLocaleString") return call(get(self, "toString"), self, {});
    if (self.p && (self.p->kind == "Number" || self.p->kind == "String" || self.p->kind == "Boolean"))
        return arg(self.p->elements, 0);
    return self;
}

inline V functionMethod(V env, V self, const Args& a) {
    if (!self.isFunction()) throw V("TypeError: Receiver is not callable");
    V receiver = arg(a, 0);
    if (env.str() == "apply") {
        V list = arg(a, 1);
        if (list.nil()) return call(self, receiver, {});
        requireObject(list);
        if (list.isArray()) return call(self, receiver, items(list));
        double length = std::floor(get(list, "length").num());
        if (length > UINT32_MAX) throw V("RangeError: Too many arguments");
        Args args;
        for (size_t i = 0; i < length; ++i) args.push_back(get(list, std::to_string(i)));
        return call(self, receiver, args);
    }
    Args args;
    if (a.size() > 1) args.assign(a.begin() + 1, a.end());
    if (env.str() == "call") return call(self, receiver, args);
    V proto = get(self, "prototype");
    V bound = fn([](V env, V self, const Args& a) -> V {
        const auto& state = env.p->elements;
        Args args = state[2].p->elements;
        args.insert(args.end(), a.begin(), a.end());
        bool constructing = self.p && self.p->proto.p && self.p->proto.p == state[3].p;
        return call(state[0], constructing ? self : state[1], args);
    }, arr({self, receiver, arr(std::move(args)), proto}));
    bound.p->fields["prototype"] = proto;
    return bound;
}

inline void builtin(V target, const string& key, V value) {
    target.p->fields[key] = value;
    target.p->fields[attributesKey(key)] = writable | configurable;
}

inline void installObject(V global) {
    V object = fn([](V, V, const Args& a) -> V { return box(arg(a, 0)); });
    set(global, "Object", object);
    V proto = get(object, "prototype");
    proto.p->proto = nullptr;
    builtin(proto, "constructor", object);
    for (auto key : {"hasOwnProperty", "propertyIsEnumerable", "isPrototypeOf", "toString", "toLocaleString", "valueOf"})
        builtin(proto, key, fn(objectInstance, key));
    for (auto key : {"assign", "create", "defineProperties", "defineProperty", "entries", "freeze", "fromEntries",
                     "getOwnPropertyDescriptor", "getOwnPropertyDescriptors", "getOwnPropertyNames", "getOwnPropertySymbols",
                     "getPrototypeOf", "groupBy", "hasOwn", "is", "isExtensible", "isFrozen", "isSealed", "keys",
                     "preventExtensions", "seal", "setPrototypeOf", "values"})
        builtin(object, key, fn(objectStatic, key));

    V function = fn([](V, V, const Args&) -> V { throw V("TypeError: Dynamic Function requires runtime compilation"); });
    set(global, "Function", function);
    V functionProto = fn([](V, V, const Args&) -> V { return {}; });
    functionProto.p->proto = proto;
    function.p->fields["prototype"] = functionProto;
    builtin(functionProto, "constructor", function);
    for (auto key : {"call", "apply", "bind"}) builtin(functionProto, key, fn(functionMethod, key));
}

// Promise slots are [state, result, ...reaction jobs]. Both pending jobs and
// their environments stay reachable through the heap across host callbacks.
enum State { pending, fulfilled, rejected };

inline V promise(V proto, V value = {}) {
    if (!value.p) value = obj();
    value.p->kind = "Promise";
    value.p->proto = proto;
    value.p->elements = {V(int(pending)), V()};
    return value;
}

inline bool isPromise(V v) { return v.p && v.p->kind == "Promise"; }

inline void subscribe(V source, V job) {
    auto& slots = source.p->elements;
    if (slots[0].truth()) current->jobs.push_back(job);
    else slots.push_back(job);
}

inline void settle(V target, State state, V value) {
    auto& slots = target.p->elements;
    if (slots[0].truth()) return;
    slots[0] = int(state);
    slots[1] = value;
    current->jobs.insert(current->jobs.end(), slots.begin() + 2, slots.end());
    slots.resize(2);
}

inline void resolve(V target, V value);

// Both functions share one slot. Claim it before reading then, since a getter
// can call either function again while the promise is still pending.
inline Args resolvers(V target) {
    V once = arr({target});
    return {
        fn([](V env, V, const Args& a) -> V {
            V p = std::exchange(env.p->elements[0], V());
            if (p.p) resolve(p, arg(a, 0));
            return {};
        }, once),
        fn([](V env, V, const Args& a) -> V {
            V p = std::exchange(env.p->elements[0], V());
            if (p.p) settle(p, rejected, arg(a, 0));
            return {};
        }, once)
    };
}

inline void execute(V target, V executor, V receiver) {
    Args callbacks = resolvers(target);
    try { call(executor, receiver, callbacks); }
    catch (const V& error) { call(callbacks[1], V(), {error}); }
}

inline void resolve(V target, V value) {
    if (eq(target, value)) {
        settle(target, rejected, V("TypeError: Promise cannot resolve to itself"));
        return;
    }
    if (value.p) {
        V then;
        try { then = get(value, "then"); }
        catch (const V& error) { settle(target, rejected, error); return; }
        if (then.isFunction()) {
            current->jobs.push_back(fn([](V env, V, const Args&) -> V {
                const auto& state = env.p->elements;
                execute(state[0], state[2], state[1]);
                return {};
            }, arr({target, value, then})));
            return;
        }
    }
    settle(target, fulfilled, value);
}

inline V resolved(V proto, V value) {
    if (isPromise(value) && eq(value.p->proto, proto)) return value;
    V p = promise(proto);
    resolve(p, value);
    return p;
}

inline V chain(V source, V success, V failure) {
    V next = promise(source.p->proto);
    subscribe(source, fn([](V env, V, const Args&) -> V {
        const auto& state = env.p->elements;
        const auto& slots = state[0].p->elements;
        bool failed = slots[0].num() == int(rejected);
        V next = state[1], handler = state[failed ? 3 : 2], value = slots[1];
        if (!handler.isFunction()) settle(next, failed ? rejected : fulfilled, value);
        else {
            try { resolve(next, call(handler, V(), {value})); }
            catch (const V& error) { settle(next, rejected, error); }
        }
        return {};
    }, arr({source, next, success, failure})));
    return next;
}

inline V finallyHandler(V proto, V handler, bool failed) {
    return fn([](V env, V, const Args& a) -> V {
        const auto& state = env.p->elements;
        V cleanup = resolved(state[0], call(state[1], V(), {}));
        V resume = fn([](V env, V, const Args&) -> V {
            if (env.p->elements[0].truth()) throw env.p->elements[1];
            return env.p->elements[1];
        }, arr({state[2], arg(a, 0)}));
        return chain(cleanup, resume, V());
    }, arr({proto, handler, failed}));
}

inline V promiseMethod(V env, V self, const Args& a) {
    if (!isPromise(self)) throw V("TypeError: Invalid Promise receiver");
    V handler = arg(a, 0);
    if (env.str() == "then") return chain(self, handler, arg(a, 1));
    if (env.str() == "catch") return chain(self, V(), handler);
    if (!handler.isFunction()) return chain(self, V(), V());
    return chain(self, finallyHandler(self.p->proto, handler, false), finallyHandler(self.p->proto, handler, true));
}

inline void finishGroup(V result, const string& op, V values) {
    if (op == "any") {
        V error = call(get(current->global, "AggregateError"), V(), {values, V("All promises were rejected")});
        settle(result, rejected, error);
    } else settle(result, fulfilled, values);
}

inline V combine(V proto, const string& op, V iterable) {
    V result = promise(proto);
    try {
        Args input = items(iterable);
        V values = arr(Args(input.size()));
        if (input.empty() && op != "race") finishGroup(result, op, values);
        V group = arr({result, op, values, V(double(input.size()))});
        for (size_t i = 0; i < input.size(); ++i) {
            V source = resolved(proto, input[i]);
            subscribe(source, fn([](V env, V, const Args&) -> V {
                const auto& state = env.p->elements;
                auto& group = state[0].p->elements;
                V result = group[0];
                if (result.p->elements[0].truth()) return {};
                string op = group[1].str();
                const auto& source = state[1].p->elements;
                bool failed = source[0].num() == int(rejected);
                V value = source[1];
                if (op == "race" || (op == "all" && failed) || (op == "any" && !failed)) {
                    settle(result, failed ? rejected : fulfilled, value);
                    return {};
                }
                if (op == "allSettled") {
                    V record = obj();
                    set(record, "status", failed ? "rejected" : "fulfilled");
                    set(record, failed ? "reason" : "value", value);
                    value = record;
                }
                group[2].p->elements[size_t(state[2].num())] = value;
                group[3] = group[3].num() - 1;
                if (!group[3].truth()) finishGroup(result, op, group[2]);
                return {};
            }, arr({group, source, V(double(i))})));
        }
    } catch (const V& error) { settle(result, rejected, error); }
    return result;
}

inline void installPromise(V global) {
    V proto = obj();
    V ctor = fn([](V proto, V self, const Args& a) -> V {
        V executor = arg(a, 0);
        if (!self.p || !eq(self.p->proto, proto)) throw V("TypeError: Promise requires new");
        if (!executor.isFunction()) throw V("TypeError: Promise executor is not callable");
        promise(proto, self);
        execute(self, executor, V());
        return self;
    }, proto);
    ctor.p->fields["prototype"] = proto;
    builtin(proto, "constructor", ctor);
    for (auto key : {"then", "catch", "finally"}) builtin(proto, key, fn(promiseMethod, key));
    builtin(ctor, "resolve", fn([](V proto, V, const Args& a) -> V {
        return resolved(proto, arg(a, 0));
    }, proto));
    builtin(ctor, "reject", fn([](V proto, V, const Args& a) -> V {
        V result = promise(proto);
        settle(result, rejected, arg(a, 0));
        return result;
    }, proto));
    for (auto key : {"all", "allSettled", "race", "any"}) {
        builtin(ctor, key, fn([](V env, V, const Args& a) -> V {
            return combine(env.p->elements[0], env.p->elements[1].str(), arg(a, 0));
        }, arr({proto, key})));
    }
    set(global, "Promise", ctor);
}

inline void installConsole(V global) {
    V console = obj();
    for (auto key : {"log", "info", "debug", "dir", "warn", "error", "assert"}) {
        builtin(console, key, fn([](V env, V, const Args& a) -> V {
            string op = env.str();
            bool assertion = op == "assert";
            if (assertion && arg(a, 0).truth()) return {};
            string line = assertion ? "Assertion failed" : "";
            for (size_t i = assertion ? 1 : 0; i < a.size(); ++i) {
                if (i) line += ' ';
                line += a[i].str();
            }
            line += '\n';
            auto stream = assertion || op == "warn" || op == "error" ? stderr : stdout;
            std::fwrite(line.data(), 1, line.size(), stream);
            std::fflush(stream);
            return {};
        }, key));
    }
    set(global, "console", console);
}
} // namespace aot_objects

inline V copyOwnDescriptors(V receiver, V define, V target, V sourceReceiver, V describe, V source) {
    auto original = [](const V& f, const char* name) {
        return f.isFunction() && f.p->code == aot_objects::objectStatic && f.p->env.text == name;
    };
    if (original(define, "defineProperties") && original(describe, "getOwnPropertyDescriptors") &&
        target.p && aot_objects::plainDescriptorPrototype()) {
        return aot_objects::defineMany(target, source, true);
    }
    V descriptors = call(describe, sourceReceiver, {source});
    return call(define, receiver, {target, descriptors});
}

inline V objectMethod(V self, std::string key) {
    if (self.nil()) return {};
    // get() has already searched the explicit prototype chain. Continue with
    // the implicit built-in prototype only when the chain ends in undefined.
    V last = self;
    while (last.p && last.p->proto.p) last = last.p->proto;
    for (V p = aot_objects::prototype(last); p.p; p = aot_objects::prototype(p)) {
        if (key == "__proto__") return aot_objects::prototype(self);
        auto getter = p.p->getters.find(key);
        if (getter != p.p->getters.end()) return call(getter->second, self, {});
        auto field = p.p->fields.find(key);
        if (field != p.p->fields.end()) return field->second;
    }
    return {};
}

inline void installObjects(V global) {
    aot_objects::installObject(global);
    aot_objects::installPromise(global);
    aot_objects::installConsole(global);
}

inline void drainJobs() {
    auto& jobs = current->jobs;
    size_t i = 0;
    try {
        // A handler can append more jobs, reallocating the vector.
        while (i < jobs.size()) {
            V job = jobs[i++];
            call(job, V(), {});
        }
    } catch (...) {
        jobs.erase(jobs.begin(), jobs.begin() + i);
        throw;
    }
    jobs.clear();
}
