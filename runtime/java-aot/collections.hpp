#pragma once

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <initializer_list>
#include <string>
#include <utility>

namespace aot_collections {
using std::size_t;

inline V number(size_t n) { return V(static_cast<double>(n)); }

inline double integer(V value) {
    double n = value.num();
    return std::isnan(n) ? 0 : std::trunc(n);
}

inline double relative(V value, size_t length) {
    double i = integer(value);
    return i < 0 ? length + i : i;
}

inline size_t bound(V value, size_t length, size_t fallback = 0) {
    if (value.isUndefined()) return fallback;
    double i = relative(value, length);
    return i <= 0 ? 0 : i >= length ? length : static_cast<size_t>(i);
}

inline size_t arrayLength(double n) {
    if (!(n >= 0 && n <= 4294967295.0 && n == std::trunc(n)))
        throw V("RangeError: Invalid array length");
    return static_cast<size_t>(n);
}

inline void requireCallback(V cb) {
    if (!cb.isFunction()) throw V("TypeError: Callback is not a function");
}

inline bool sameValueZero(V a, V b) {
    return eq(a, b) || (a.isNumber() && b.isNumber() && std::isnan(a.num()) && std::isnan(b.num()));
}

inline bool weak(V value) {
    return value.p->kind == "WeakMap" || value.p->kind == "WeakSet";
}

inline bool isMap(V value) {
    return value.p->kind == "Map" || value.p->kind == "WeakMap";
}

inline bool objectKey(V value) {
    return value.p && !value.nil() && !value.isString() && !value.isNumber() && !value.isBool();
}

// Large Map/Set instances own a private index in env. Its fields contain only
// slot numbers. Object addresses are stable while entries keep the keys alive.
// The GC prunes weak collections independently, so they stay dense and unindexed.
inline std::string indexKey(const V& key) {
    std::string token(1, static_cast<char>(key.tag));
    if (key.isString()) token += key.text;
    else if (key.p) token.append(reinterpret_cast<const char*>(&key.p), sizeof(key.p));
    else if (!std::isnan(key.n)) {
        // SameValueZero gives both zeros one representation and all NaNs the tag alone.
        double n = key.n == 0 ? 0 : key.n;
        token.append(reinterpret_cast<const char*>(&n), sizeof(n));
    }
    return token;
}

inline size_t lookup(V self, V key) {
    const auto& entries = self.p->entries;
    if (auto* index = self.p->env.p) {
        auto it = index->fields.find(indexKey(key));
        return it == index->fields.end() ? entries.size() : static_cast<size_t>(it->second.n);
    }
    for (size_t i = 0; i < entries.size(); ++i)
        if (sameValueZero(entries[i].first, key)) return i;
    return entries.size();
}

// elements[0] is the last insertion number, preserved across clear(). The
// remaining numbers parallel entries, with a negative sign for deleted slots.
inline void put(V self, V key, V value) {
    const bool isWeak = weak(self);
    if (isWeak && !objectKey(key)) throw V("TypeError: Invalid weak collection key");
    if (key.isNumber() && key.num() == 0) key = V(0);
    auto& node = *self.p;
    size_t i = lookup(self, key);
    if (i < node.entries.size()) {
        if (isMap(self)) node.entries[i].second = std::move(value);
        return;
    }
    if (!isWeak) {
        if (i == 16 && !node.env.p) {
            node.env = obj();
            for (size_t j = 0; j < i; ++j)
                node.env.p->fields.emplace(indexKey(node.entries[j].first), number(j));
        }
        if (node.env.p) node.env.p->fields.emplace(indexKey(key), number(i));
        if (node.elements.empty()) node.elements.emplace_back(0);
        node.elements.push_back(V(++node.elements[0].n));
    }
    node.entries.emplace_back(std::move(key), std::move(value));
}

inline void clearEntries(Node& node) {
    decltype(node.entries){}.swap(node.entries);
    if (!node.elements.empty()) node.elements = Args{node.elements[0]};
    if (node.env.p) decltype(node.fields){}.swap(node.env.p->fields);
}

inline void removeEntry(Node& node, size_t i) {
    auto& entries = node.entries;
    auto& ids = node.elements;
    if (!node.env.p) {
        entries.erase(entries.begin() + i);
        if (!ids.empty()) ids.erase(ids.begin() + i + 1);
        return;
    }
    auto& index = node.env.p->fields;
    index.erase(indexKey(entries[i].first));
    entries[i] = {};
    ids[i + 1].n = -ids[i + 1].n;
    if (index.empty()) return clearEntries(node);
    if (index.size() * 2 > entries.size()) return;

    // Compact in insertion order once half the slots are dead. Release excess
    // capacity on sustained shrinkage without reallocating on every rotation.
    size_t out = 0;
    for (size_t j = 0; j < entries.size(); ++j) {
        if (ids[j + 1].n < 0) continue;
        if (out != j) {
            entries[out] = std::move(entries[j]);
            ids[out + 1] = ids[j + 1];
            index.at(indexKey(entries[out].first)) = number(out);
        }
        ++out;
    }
    entries.resize(out);
    ids.resize(out + 1);
    if (entries.capacity() > 4 * out) {
        entries.shrink_to_fit();
        ids.shrink_to_fit();
    }
    if (index.bucket_count() > 4 * out) {
        decltype(node.fields) smaller;
        smaller.reserve(out);
        smaller.merge(index);
        index.swap(smaller);
    }
}

enum class View { Keys, Values, Entries };

inline size_t count(V source) {
    if (source.isArray()) return source.p->elements.size();
    return source.p->env.p ? source.p->env.p->fields.size() : source.p->entries.size();
}

inline V read(V source, size_t i, View view) {
    if (source.isArray()) {
        if (view == View::Entries) return arr({number(i), source.p->elements[i]});
        return view == View::Keys ? number(i) : source.p->elements[i];
    }
    const auto& [key, stored] = source.p->entries[i];
    if (view == View::Keys) return key;
    const V& value = isMap(source) ? stored : key;
    return view == View::Entries ? arr({key, value}) : value;
}

// A cursor holds no key or value. Usually the slot still matches the last
// insertion number. After an erase, compaction or clear, resume by number.
inline size_t nextEntry(const Node& node, size_t i, double last) {
    const auto& ids = node.elements;
    if (i && (i >= ids.size() || std::abs(ids[i].n) != last)) {
        auto begin = ids.begin() + 1;
        i = std::upper_bound(begin, ids.end(), last,
            [](double n, const V& id) { return n < std::abs(id.n); }) - begin;
    }
    while (i < node.entries.size() && ids[i + 1].n < 0) ++i;
    return i;
}

// Keep the source and cursor in the iterator so next() and spread consume the same sequence.
inline bool advance(V iterator, V& value) {
    auto& state = iterator.p->elements;
    const V& source = state[0];
    if (source.isUndefined()) return false;
    size_t i = static_cast<size_t>(state[1].n);
    const bool array = source.isArray();
    if (!array) i = nextEntry(*source.p, i, state[3].n);
    if (i >= (array ? source.p->elements.size() : source.p->entries.size())) {
        state[0] = V();
        return false;
    }
    state[1] = number(i + 1);
    if (!array) state[3] = source.p->elements[i + 1];
    value = read(source, i, static_cast<View>(static_cast<int>(state[2].n)));
    return true;
}

inline V iterator(V source, const std::string& name) {
    View view = name == "keys" ? View::Keys : name == "entries" ? View::Entries : View::Values;
    V it = obj();
    it.p->kind = "CollectionIterator";
    it.p->elements = {source, V(0), V(static_cast<int>(view)), V(0)};
    set(it, "next", fn([](V, V self, const Args&) -> V {
        if (!self.p || self.p->kind != "CollectionIterator") throw V("TypeError: Invalid iterator");
        V value, result = obj();
        bool done = !advance(self, value);
        set(result, "value", value);
        set(result, "done", V(done));
        return result;
    }));
    return it;
}

inline bool iterable(V value) {
    return value.isArray() || value.isString() || (value.p && (value.p->kind == "Map" ||
        value.p->kind == "Set" || value.p->kind == "CollectionIterator" || own(value,"@@iterator")));
}

inline Args collect(V value) {
    if (value.isArray()) return value.p->elements;
    Args result;
    if (value.isString()) {
        const std::string text = value.str();
        for (size_t i = 0; i < text.size();) {
            size_t start = i++;
            while (i < text.size() && (text[i] & 0xc0) == 0x80) ++i;
            result.emplace_back(text.substr(start, i - start));
        }
    } else if (value.p && value.p->kind == "CollectionIterator") {
        const auto& state = value.p->elements;
        if (!state[0].isUndefined() && state[1].n == 0) result.reserve(count(state[0]));
        V item;
        while (advance(value, item)) result.push_back(std::move(item));
    } else if (value.p && (value.p->kind == "Map" || value.p->kind == "Set")) {
        View view = isMap(value) ? View::Entries : View::Values;
        result.reserve(count(value));
        for (size_t i = 0; i < value.p->entries.size(); ++i)
            if (value.p->elements[i + 1].n > 0) result.push_back(read(value, i, view));
    } else {
        if (!value.p || !own(value, "@@iterator")) throw V("TypeError: Value is not iterable");
        V it = call(get(value, "@@iterator"), value, {});
        V next = get(it,"next");
        for (;;) {
            V step = call(next,it,{});
            if(get(step,"done").truth()) break;
            result.push_back(get(step,"value"));
        }
    }
    return result;
}

inline V associative(V self, const std::string& name, const Args& a) {
    auto& entries = self.p->entries;
    V key = arg(a, 0);
    if (name == "set" || name == "add") {
        put(self, key, name == "set" ? arg(a, 1) : V());
        return self;
    }
    if (name == "clear") {
        clearEntries(*self.p);
        return V();
    }
    if (name == "forEach") {
        requireCallback(key);
        const bool map = isMap(self);
        V receiver = arg(a, 1);
        double last = 0;
        for (size_t i = 0; (i = nextEntry(*self.p, i, last)) < entries.size();) {
            const auto& [k, v] = entries[i++];
            last = self.p->elements[i].n;
            call(key, receiver, {map ? v : k, k, self});
        }
        return V();
    }
    if (name == "keys" || name == "values" || name == "entries") return iterator(self, name);
    size_t i = lookup(self, key);
    bool found = i < entries.size();
    if (name == "get") return found ? entries[i].second : V();
    if (name == "delete" && found) removeEntry(*self.p, i);
    return V(found);
}

inline void append(Args& out, V value, double depth) {
    if (depth <= 0 || !value.isArray()) {
        out.push_back(value);
        return;
    }
    const auto& elements = value.p->elements;
    if (depth == 1) out.insert(out.end(), elements.begin(), elements.end());
    else for (V child : elements) append(out, child, depth - 1);
}

inline V callbacks(V self, const std::string& name, const Args& a) {
    V callback = arg(a, 0), thisArg = arg(a, 1);
    requireCallback(callback);
    const auto& elements = self.p->elements;
    const size_t length = elements.size();
    const bool reduce = name == "reduce" || name == "reduceRight";
    const bool reverse = name == "reduceRight" || name == "findLast" || name == "findLastIndex";
    const bool findIndex = name == "findIndex" || name == "findLastIndex";
    const bool find = name == "find" || name == "findLast" || findIndex;
    Args result;
    if (name == "map") result.resize(length);
    V accumulator = arg(a, 1);
    bool initialized = a.size() >= 2;
    // Snapshot the length only. A callback can resize or replace the backing storage.
    for (size_t step = 0; step < length; ++step) {
        size_t i = reverse ? length - 1 - step : step;
        if (i >= elements.size() && !find) continue;
        V value = arg(elements, i);
        if (reduce) {
            if (initialized) accumulator = call(callback, V(), {accumulator, value, number(i), self});
            else accumulator = value;
            initialized = true;
            continue;
        }
        V r = call(callback, thisArg, {value, number(i), self});
        if (name == "map") result[i] = r;
        else if (name == "flatMap") append(result, r, 1);
        else if (name == "filter" && r.truth()) result.push_back(value);
        else if (find && r.truth()) return findIndex ? number(i) : value;
        else if (name == "some" && r.truth()) return V(true);
        else if (name == "every" && !r.truth()) return V(false);
    }
    if (reduce) {
        if (!initialized) throw V("TypeError: Reduce of empty array with no initial value");
        return accumulator;
    }
    if (name == "map" || name == "flatMap" || name == "filter") return arr(std::move(result));
    if (name == "every" || name == "some") return V(name == "every");
    return findIndex ? V(-1) : V();
}

struct ArrayLess {
    V compare;
    bool operator()(const V& a, const V& b) const {
        if (a.isUndefined()) return false;
        if (b.isUndefined()) return true;
        if (compare.isUndefined()) return a.str() < b.str();
        return call(compare, V(), {a, b}).num() < 0;
    }
};

inline V arrayMethod(V self, const std::string& name, const Args& a) {
    auto& elements = self.p->elements;
    const size_t n = elements.size();
    V first = arg(a, 0), second = arg(a, 1);
    if (name == "keys" || name == "values" || name == "entries") return iterator(self, name);
    if (name == "push" || name == "unshift") {
        elements.insert(name == "push" ? elements.end() : elements.begin(), a.begin(), a.end());
        return number(elements.size());
    }
    if (name == "pop" || name == "shift") {
        if (!n) return V();
        auto it = name == "pop" ? elements.end() - 1 : elements.begin();
        V result = *it;
        elements.erase(it);
        return result;
    }
    if (name == "at" || name == "with") {
        double index = relative(first, n);
        if (index < 0 || index >= n) {
            if (name == "with") throw V("RangeError: Invalid array index");
            return V();
        }
        size_t i = static_cast<size_t>(index);
        if (name == "at") return elements[i];
        Args copy = elements;
        copy[i] = second;
        return arr(std::move(copy));
    }
    if (name == "includes" || name == "indexOf") {
        bool includes = name == "includes";
        for (size_t i = bound(second, n); i < n; ++i) {
            if (includes ? sameValueZero(elements[i], first) : eq(elements[i], first))
                return includes ? V(true) : number(i);
        }
        return includes ? V(false) : V(-1);
    }
    if (name == "lastIndexOf") {
        double start = a.size() < 2 ? static_cast<double>(n) - 1 : relative(second, n);
        if (start < 0) return V(-1);
        size_t end = start >= n ? n : static_cast<size_t>(start) + 1;
        while (end > 0) {
            --end;
            if (eq(elements[end], first)) return number(end);
        }
        return V(-1);
    }
    if (name == "slice") {
        size_t start = bound(first, n), end = bound(second, n, n);
        if (end <= start) return arr({});
        return arr(Args(elements.begin() + start, elements.begin() + end));
    }
    if (name == "splice" || name == "toSpliced") {
        size_t start = bound(first, n);
        double requested = a.empty() ? 0 : a.size() == 1 ? static_cast<double>(n - start) : integer(second);
        size_t remove = requested <= 0 ? 0 : requested >= n - start ? n - start : static_cast<size_t>(requested);
        const auto begin = elements.begin() + start, end = begin + remove;
        if (name == "toSpliced") {
            Args out(elements.begin(), begin);
            if (a.size() > 2) out.insert(out.end(), a.begin() + 2, a.end());
            out.insert(out.end(), end, elements.end());
            return arr(std::move(out));
        }
        Args deleted(begin, end);
        auto pos = elements.erase(begin, end);
        if (a.size() > 2) elements.insert(pos, a.begin() + 2, a.end());
        return arr(std::move(deleted));
    }
    if (name == "fill") {
        size_t start = bound(second, n), end = bound(arg(a, 2), n, n);
        if (end > start) std::fill(elements.begin() + start, elements.begin() + end, first);
        return self;
    }
    if (name == "copyWithin") {
        size_t to = bound(first, n), start = bound(second, n), end = bound(arg(a, 2), n, n);
        if (end <= start || to == start) return self;
        size_t len = (std::min)(end - start, n - to);
        auto src = elements.begin() + start, dest = elements.begin() + to;
        if (to > start) std::copy_backward(src, src + len, dest + len);
        else std::copy(src, src + len, dest);
        return self;
    }
    if (name == "reverse") {
        std::reverse(elements.begin(), elements.end());
        return self;
    }
    if (name == "toReversed") return arr(Args(elements.rbegin(), elements.rend()));
    if (name == "sort" || name == "toSorted") {
        if (!first.isUndefined()) requireCallback(first);
        Args sorted = elements;
        std::stable_sort(sorted.begin(), sorted.end(), ArrayLess{first});
        if (name == "toSorted") return arr(std::move(sorted));
        if (elements.size() <= n) elements = std::move(sorted);
        else std::move(sorted.begin(), sorted.end(), elements.begin());
        return self;
    }
    if (name == "join" || name == "toString") {
        const std::string separator = name == "toString" || first.isUndefined() ? "," : first.str();
        std::string result;
        for (size_t i = 0; i < n; ++i) {
            if (i) result += separator;
            if (!elements[i].nil()) result += elements[i].str();
        }
        return V(std::move(result));
    }
    if (name == "concat" || name == "flat") {
        Args result;
        if (name == "concat") {
            result = elements;
            for (V value : a) append(result, value, 1);
        } else {
            double depth = first.isUndefined() ? 1 : integer(first);
            for (V value : elements) append(result, value, depth);
        }
        return arr(std::move(result));
    }
    return callbacks(self, name, a);
}

inline V from(const Args& a) {
    V source = arg(a, 0), mapper = arg(a, 1), thisArg = arg(a, 2);
    const bool mapping = !mapper.isUndefined();
    if (mapping) requireCallback(mapper);
    if (source.nil()) throw V("TypeError: Array.from requires a source");
    Args result;
    if (source.isString() || own(source,"@@iterator") || (!mapping && iterable(source))) {
        result = collect(source);
        if (mapping) {
            for (size_t i = 0; i < result.size(); ++i)
                result[i] = call(mapper, thisArg, {result[i], number(i)});
        }
    } else if (iterable(source)) {
        if (source.p->kind != "CollectionIterator")
            source = iterator(source, source.p->kind == "Map" ? "entries" : "values");
        V value;
        while (advance(source, value))
            result.push_back(call(mapper, thisArg, {value, number(result.size())}));
    } else {
        double length = integer(get(source, "length"));
        size_t n = length > 0 ? arrayLength(length) : 0;
        result.reserve(n);
        for (size_t i = 0; i < n; ++i) {
            V value = get(source, number(i));
            result.push_back(mapping ? call(mapper, thisArg, {value, number(i)}) : value);
        }
    }
    return arr(std::move(result));
}

inline V construct(const std::string& kind, V self, const Args& a) {
    if (kind == "Array") {
        Args values;
        if (a.size() == 1 && a[0].isNumber()) values.resize(arrayLength(a[0].num()));
        else values = a;
        if (!self.p || self.p->proto.nil()) return arr(std::move(values));
        self.p->kind = kind;
        self.p->elements = std::move(values);
        return self;
    }
    if (!self.p || self.p->proto.nil()) throw V("TypeError: Constructor " + kind + " requires new");
    self.p->kind = kind;
    V source = arg(a, 0);
    if (!source.nil()) {
        for (V item : collect(source)) {
            if (isMap(self)) {
                if (!objectKey(item)) throw V("TypeError: Map entry must be an object");
                V key = get(item, "0");
                put(self, key, get(item, "1"));
            } else put(self, item, V());
        }
    }
    return self;
}

// Only names are shared. Each runtime owns its functions and prototypes.
struct Builtin {
    const char* kind;
    std::initializer_list<const char*> names;
};
inline const Builtin builtins[] = {
    {"Array", {
        "at", "concat", "copyWithin", "entries", "every", "fill", "filter", "find", "findIndex",
        "findLast", "findLastIndex", "flat", "flatMap", "forEach", "includes", "indexOf", "join",
        "keys", "lastIndexOf", "map", "pop", "push", "reduce", "reduceRight", "reverse", "shift",
        "slice", "some", "sort", "splice", "toReversed", "toSorted", "toSpliced", "toString",
        "unshift", "values", "with"
    }},
    {"Map", {"get", "set", "has", "delete", "clear", "forEach", "keys", "values", "entries"}},
    {"Set", {"add", "has", "delete", "clear", "forEach", "keys", "values", "entries"}},
    {"WeakMap", {"get", "set", "has", "delete"}},
    {"WeakSet", {"add", "has", "delete"}}
};

inline V method(const std::string& kind, const std::string& key) {
    if (kind == "Array") return fn([](V env, V self, const Args& a) -> V {
        if (!self.isArray()) throw V("TypeError: Invalid array receiver");
        return arrayMethod(self, env.str(), a);
    }, V(key));
    return fn([](V env, V self, const Args& a) -> V {
        const auto& info = env.p->elements;
        if (!self.p || self.p->kind != info[0].str()) throw V("TypeError: Invalid collection receiver");
        return associative(self, info[1].str(), a);
    }, arr({V(kind), V(key)}));
}
} // namespace aot_collections

inline Args items(V value) {
    return aot_collections::collect(value);
}

inline V collectionMethod(V self, std::string key) {
    if (!self.p) return V();
    const auto& kind = self.p->kind;
    if(key=="@@iterator") {
        if(kind=="CollectionIterator") return fn([](V,V self,const Args&){return self;});
        if(kind=="Map"||kind=="Set"||kind=="Array") return get(self,kind=="Map"?"entries":"values");
    }
    if (key == "size" && (kind == "Map" || kind == "Set"))
        return aot_collections::number(aot_collections::count(self));
    for (const auto& builtin : aot_collections::builtins) {
        if (kind != builtin.kind) continue;
        for (const char* name : builtin.names)
            if (key == name) return aot_collections::method(kind, key);
        break;
    }
    return V();
}

inline void installCollections(V global) {
    for (const auto& builtin : aot_collections::builtins) {
        V ctor = fn([](V env, V self, const Args& a) -> V {
            return aot_collections::construct(env.str(), self, a);
        }, V(builtin.kind));
        set(global, builtin.kind, ctor);
        V prototype = get(ctor, "prototype");
        for (const char* name : builtin.names)
            set(prototype, name, aot_collections::method(builtin.kind, name));
    }
    V array = get(global, "Array");
    set(array, "isArray", fn([](V, V, const Args& a) -> V { return V(arg(a, 0).isArray()); }));
    set(array, "of", fn([](V, V, const Args& a) -> V { return arr(a); }));
    set(array, "from", fn([](V, V, const Args& a) -> V { return aot_collections::from(a); }));
}
