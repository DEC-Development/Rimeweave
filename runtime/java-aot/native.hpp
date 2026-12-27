#pragma once
#include <algorithm>
#include <charconv>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

struct Node;
struct V {
  enum Tag { Undefined, Null, Boolean, Number, String, Object } tag = Undefined;
  double n = 0;
  Node *p = nullptr;
  std::string text;
  V() = default;
  V(std::nullptr_t) : tag(Null) {}
  V(bool b) : tag(Boolean), n(b) {}
  template <typename N>
    requires std::is_arithmetic_v<N>
  V(N value) : tag(Number), n(double(value)) {}
  V(std::string s) : tag(String), text(std::move(s)) {}
  V(const char *s) : V(std::string(s)) {}
  bool isUndefined() const { return tag == Undefined; }
  bool nil() const { return tag <= Null; }
  bool isBool() const { return tag == Boolean; }
  bool isNumber() const { return tag == Number; }
  bool isString() const { return tag == String; }
  bool isArray() const;
  bool isFunction() const;
  bool truth() const {
    return p || !text.empty() || (n != 0 && !std::isnan(n));
  }
  double num() const;
  std::string str() const;
};
using Args = std::vector<V>;
using Code = V (*)(V, V, const Args &);
struct Node {
  std::string kind;
  Args elements;
  std::vector<std::pair<V, V>> entries;
  V proto, env;
  Code code = nullptr;
  std::unordered_map<std::string, V> fields, getters, setters;
  std::vector<std::string> order;
  bool marked = false;
};
// Native callbacks are the only persistent roots. Collect between outer JNI
// calls, when no generated function still has live temporaries on the C++
// stack.
struct Heap {
  V global;
  Args jobs;
  std::vector<std::unique_ptr<Node>> nodes;
  void collect() {
    std::vector<Node *> todo, weak;
    auto mark = [&](const V &v) {
      if (v.p && !v.p->marked) {
        v.p->marked = true;
        todo.push_back(v.p);
      }
    };
    mark(global);
    for (auto &j : jobs)
      mark(j);
    do {
      while (!todo.empty()) {
        auto p = todo.back();
        todo.pop_back();
        mark(p->env);
        mark(p->proto);
        for (auto &e : p->elements)
          mark(e);
        for (auto m : {&p->fields, &p->getters, &p->setters})
          for (auto &[k, v] : *m)
            mark(v);
        if (p->kind == "WeakMap" || p->kind == "WeakSet")
          weak.push_back(p);
        else
          for (auto &[k, v] : p->entries) {
            mark(k);
            mark(v);
          }
      }
      for (auto p : weak)
        for (auto &[k, v] : p->entries)
          if (k.p && k.p->marked)
            mark(v);
    } while (!todo.empty());
    for (auto p : weak)
      std::erase_if(p->entries,
                    [](auto &e) { return !e.first.p || !e.first.p->marked; });
    std::erase_if(nodes, [](auto &p) { return !p->marked; });
    for (auto &p : nodes)
      p->marked = false;
  }
};
thread_local Heap *current = nullptr;
bool V::isArray() const { return p && p->kind == "Array"; }
bool V::isFunction() const { return p && p->code; }
std::string V::str() const {
  if (isString())
    return text;
  if (isUndefined())
    return "undefined";
  if (nil())
    return "null";
  if (isBool())
    return n ? "true" : "false";
  if (isNumber()) {
    if (n == 0)
      return "0";
    if (!std::isfinite(n))
      return std::isnan(n) ? "NaN" : n < 0 ? "-Infinity" : "Infinity";
    char buf[128];
    auto end = std::to_chars(buf, buf + 128, n,
                             std::abs(n) >= 1e-6 && std::abs(n) < 1e21
                                 ? std::chars_format::fixed
                                 : std::chars_format::scientific)
                   .ptr;
    std::string result(buf, end);
    auto i = result.find("e-0");
    if (i != std::string::npos)
      result.erase(i + 2, 1);
    return result;
  }
  if (isArray()) {
    std::string s;
    size_t i = 0;
    for (auto &e : p->elements) {
      if (i++)
        s += ",";
      if (!e.nil())
        s += e.str();
    }
    return s;
  }
  if (auto m = p->fields.find("message");
      m != p->fields.end() && m->second.isString())
    return m->second.text;
  return "[object Object]";
}
double V::num() const {
  if (isUndefined())
    return NAN;
  if (isArray())
    return V(str()).num();
  if (p)
    return NAN;
  if (!isString())
    return n;
  char *end;
  double x = std::strtod(text.c_str(), &end);
  while (*end && std::isspace((unsigned char)*end))
    ++end;
  return *end ? NAN : x;
}
bool eq(V a, V b) {
  return a.tag == b.tag && a.p == b.p && a.n == b.n && a.text == b.text;
}
V arg(const Args &a, size_t i) { return i < a.size() ? a[i] : V(); }
V obj() {
  V v;
  v.tag = V::Object;
  v.p = current->nodes.emplace_back(std::make_unique<Node>()).get();
  return v;
}
V arr(Args a) {
  V v = obj();
  v.p->kind = "Array";
  v.p->elements = std::move(a);
  return v;
}
V fn(Code code, V env = {}) {
  V f = obj();
  f.p->env = env;
  f.p->code = code;
  return f;
}
V call(V f, V self, const Args &a) {
  if (!f.isFunction())
    throw V("Not callable: " + f.str());
  return f.p->code(f.p->env, self, a);
}
int32_t bits(V);
V get(V, V);
V set(V, V, V);
Args items(V);
V collectionMethod(V, std::string);
V objectMethod(V, std::string);
V scalarMethod(V, std::string);
size_t indexOfKey(const std::string &k) {
  if (k.empty() || (k.size() > 1 && k[0] == '0'))
    return SIZE_MAX;
  size_t i;
  auto r = std::from_chars(k.data(), k.data() + k.size(), i);
  return r.ec == std::errc() && r.ptr == k.data() + k.size() ? i : SIZE_MAX;
}
bool own(V v, V key) {
  auto k = key.str();
  return v.p && (v.p->fields.contains(k) || v.p->getters.contains(k) ||
                 v.p->setters.contains(k) ||
                 (v.isArray() &&
                  (k == "length" || indexOfKey(k) < v.p->elements.size())));
}
Args keys(V v) {
  Args a;
  if (v.isArray())
    for (size_t i = 0; i < v.p->elements.size(); ++i)
      a.emplace_back(std::to_string(i));
  if (v.p) {
    for (auto &k : v.p->order)
      a.emplace_back(k);
    for (auto &[k, f] : v.p->getters)
      if (std::find(v.p->order.begin(), v.p->order.end(), k) ==
          v.p->order.end())
        a.emplace_back(k);
  }
  return a;
}
V get(V v, V key) {
  auto k = key.str();
  if (v.nil())
    throw V("Cannot read " + k + " of " + v.str());
  if (v.isArray()) {
    if (k == "length")
      return v.p->elements.size();
    auto i = indexOfKey(k);
    if (i != SIZE_MAX)
      return arg(v.p->elements, i);
  }
  for (Node *p = v.p; p; p = p->proto.p) {
    if (auto it = p->getters.find(k); it != p->getters.end())
      return call(it->second, v, {});
    if (auto it = p->fields.find(k); it != p->fields.end())
      return it->second;
  }
  if (v.isFunction() && k == "prototype")
    return v.p->fields[k] = obj();
  if (v.p && !v.p->kind.empty()) {
    auto m = collectionMethod(v, k);
    if (!m.isUndefined())
      return m;
  }
  if (!v.p) {
    auto m = scalarMethod(v, k);
    if (!m.isUndefined())
      return m;
  }
  return objectMethod(v, k);
}
V set(V v, V key, V x) {
  auto k = key.str();
  if (!v.p)
    throw V("Cannot set " + k + " on " + v.str());
  if (v.isArray()) {
    auto &a = v.p->elements;
    if (k == "length") {
      double n = x.num();
      if (!(n >= 0 && n <= UINT32_MAX && std::floor(n) == n))
        throw V("Invalid length");
      a.resize(size_t(n));
      return x;
    }
    auto i = indexOfKey(k);
    if (i < UINT32_MAX) {
      if (v.p->env.isString()) {
        if (i < a.size())
          a[i] =
              v.p->env.text == "Float32Array" ? V(float(x.num())) : V(bits(x));
      } else {
        if (i >= a.size())
          a.resize(i + 1);
        a[i] = x;
      }
      return x;
    }
  }
  for (Node *p = v.p; p; p = p->proto.p)
    if (auto it = p->setters.find(k); it != p->setters.end()) {
      call(it->second, v, {x});
      return x;
    }
  if (!v.p->fields.contains(k))
    v.p->order.push_back(k);
  return v.p->fields[k] = x;
}
V eraseKey(V v, V key) {
  if (!v.p)
    return true;
  auto k = key.str();
  v.p->fields.erase(k);
  v.p->getters.erase(k);
  v.p->setters.erase(k);
  std::erase(v.p->order, k);
  return true;
}
V construct(V ctor, const Args &a) {
  V self = obj();
  self.p->proto = get(ctor, "prototype");
  V result = call(ctor, self, a);
  return result.p ? result : self;
}
V typeOf(V v) {
  return v.p && v.p->kind == "Symbol" ? "symbol"
         : v.isUndefined()            ? "undefined"
         : v.isFunction()             ? "function"
         : v.isString()               ? "string"
         : v.isNumber()               ? "number"
         : v.isBool()                 ? "boolean"
                                      : "object";
}
V addValues(V a, V b) {
  if (a.isString() || b.isString() || a.p || b.p)
    return a.str() + b.str();
  return a.num() + b.num();
}
int32_t bits(V v) {
  double n = v.num();
  return std::isfinite(n)
             ? int32_t(uint32_t(int64_t(std::fmod(n, 4294967296.))))
             : 0;
}
V instanceOf(V v, V cls) {
  auto proto = get(cls, "prototype");
  for (auto p = v.p; p; p = p->proto.p)
    if (proto.p && p->proto.p == proto.p)
      return true;
  return false;
}
V frame(V parent) {
  V e = obj();
  e.p->env = parent;
  return e;
}
V &slot(V e, const char *key) {
  for (auto p = e.p; p; p = p->env.p) {
    auto it = p->fields.find(key);
    if (it != p->fields.end())
      return it->second;
  }
  throw V(std::string("Unknown binding: ") + key);
}
V bindLocal(V e, const char *key, V x) { return e.p->fields[key] = x; }
void spread(Args &a, V v) {
  auto b = items(v);
  a.insert(a.end(), b.begin(), b.end());
}
V merge(V to, V from) {
  for (auto k : keys(from))
    set(to, k, get(from, k));
  return to;
}
#include "collections.hpp"
#include "objects.hpp"
#include "scalars.hpp"
void install(V g) {
  set(g, "globalThis", g);
  set(g, "undefined", V());
  set(g, "Infinity", INFINITY);
  set(g, "NaN", NAN);
  installScalars(g);
  installCollections(g);
  installObjects(g);
  if (!own(g, "Symbol"))
    set(g, "Symbol", fn([](V, V, const Args &) -> V {
          V value = obj();
          value.p->kind = "Symbol";
          return value;
        }));
  for (const char *name : {"Int32Array", "Float32Array"})
    set(g, name,
        fn(
            [](V kind, V self, const Args &args) -> V {
              V length = arg(args, 0);
              double n = length.num();
              if (!(n >= 0 && n <= UINT32_MAX))
                throw V("Invalid buffer size");
              self.p->kind = "Array";
              self.p->env = kind;
              self.p->elements.resize(size_t(n), V(0));
              return self;
            },
            V(name)));
}
V lookup(V e, const char *k) {
  for (auto p = e.p; p; p = p->env.p)
    if (p->fields.contains(k))
      return p->fields.at(k);
  return {};
}
V tailArgs(const Args &a, size_t i) {
  return arr(Args(a.begin() + std::min(a.size(), i), a.end()));
}
V emptyCtor(V, V, const Args &) { return {}; }
bool looseEq(V a, V b) {
  if (a.nil() || b.nil())
    return a.nil() && b.nil();
  if (a.tag == b.tag)
    return eq(a, b);
  return a.num() == b.num();
}
bool hasKey(V v, V key) {
  for (; v.p; v = v.p->proto)
    if (own(v, key))
      return true;
  return false;
}
template <class F> struct Finally {
  F run;
  ~Finally() noexcept(false) {
    if (!std::uncaught_exceptions())
      run();
    else
      try {
        run();
      } catch (...) {
      }
  }
};
