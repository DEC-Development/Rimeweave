#pragma once

#include <algorithm>
#include <bit>
#include <charconv>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cwctype>
#include <limits>
#include <numbers>
#include <random>
#include <regex>
#include <string>
#include <string_view>
#include <unordered_map>
#include <utility>
#include <vector>

namespace aot_scalars {
using std::size_t;
using std::string;
using std::string_view;
using std::wstring;
using std::wstring_view;
using std::uint32_t;
constexpr double inf = std::numeric_limits<double>::infinity();
constexpr double nanValue = std::numeric_limits<double>::quiet_NaN();
constexpr double safeInteger = 9007199254740991.0;

inline V error(V name, V message) {
    V e = obj();
    set(e, "name", name);
    set(e, "message", message.isUndefined() ? "" : message.str());
    set(e, "toString", fn([](V, V self, const Args&) -> V {
        V n = get(self, "name"), m = get(self, "message");
        string type = n.isUndefined() ? "Error" : n.str();
        string text = m.isUndefined() ? "" : m.str();
        return type.empty() ? text : text.empty() ? type : type + ": " + text;
    }));
    return e;
}

// Use UTF-16 code units even on hosts with 32-bit wchar_t. An isolated unit
// returned by indexing survives a round trip through V as WTF-8.
inline bool high(unsigned c) { return c >= 0xd800 && c <= 0xdbff; }
inline bool low(unsigned c) { return c >= 0xdc00 && c <= 0xdfff; }
inline unsigned combine(unsigned a, unsigned b) {
    return 0x10000 + ((a - 0xd800) << 10) + (b - 0xdc00);
}
inline void appendUnits(wstring& out, unsigned c) {
    if (c > 0xffff) {
        c -= 0x10000;
        out += wchar_t(0xd800 + (c >> 10));
        c = 0xdc00 + (c & 1023);
    }
    out += wchar_t(c);
}
inline wstring units(string_view s) {
    wstring out;
    out.reserve(s.size());
    for (size_t i = 0; i < s.size();) {
        unsigned c = static_cast<unsigned char>(s[i++]);
        if (c < 0x80) { out += wchar_t(c); continue; }
        if (c < 0xc2 || c > 0xf4) { out += wchar_t(0xfffd); continue; }
        unsigned n = c < 0xe0 ? 1 : c < 0xf0 ? 2 : 3;
        c &= 0x7f >> (n + 1);
        unsigned j = 0;
        for (; j < n && i < s.size() && (s[i] & 0xc0) == 0x80; ++j)
            c = (c << 6) | (s[i++] & 63);
        if (j != n || (n == 2 && c < 0x800) || (n == 3 && c < 0x10000) || c > 0x10ffff)
            c = 0xfffd;
        appendUnits(out, c);
    }
    return out;
}
inline void appendUtf8(string& out, unsigned c) {
    if (c < 0x80) { out += char(c); return; }
    if (c < 0x800) out += char(0xc0 | (c >> 6));
    else {
        if (c < 0x10000) out += char(0xe0 | (c >> 12));
        else {
            out += char(0xf0 | (c >> 18));
            out += char(0x80 | ((c >> 12) & 63));
        }
        out += char(0x80 | ((c >> 6) & 63));
    }
    out += char(0x80 | (c & 63));
}
inline string utf8(wstring_view s) {
    string out;
    out.reserve(s.size());
    for (size_t i = 0; i < s.size(); ++i) {
        unsigned c = s[i];
        if (high(c) && i + 1 < s.size() && low(s[i+1])) c = combine(c, s[++i]);
        appendUtf8(out, c);
    }
    return out;
}
inline bool space(unsigned c) {
    return (c >= 9 && c <= 13) || c == 32 || c == 0xa0 || c == 0x1680 ||
           (c >= 0x2000 && c <= 0x200a) || c == 0x2028 || c == 0x2029 ||
           c == 0x202f || c == 0x205f || c == 0x3000 || c == 0xfeff;
}
inline wstring_view trim(wstring_view s, bool left = true, bool right = true) {
    if (left) while (!s.empty() && space(s.front())) s.remove_prefix(1);
    if (right) while (!s.empty() && space(s.back())) s.remove_suffix(1);
    return s;
}

// ECMAScript uses shortest digits with fixed notation for [1e-6, 1e21).
inline string decimal(double x) {
    if (x == 0) return "0";
    if (std::isnan(x)) return "NaN";
    if (std::isinf(x)) return x < 0 ? "-Infinity" : "Infinity";
    char buf[64];
    if (std::abs(x) <= safeInteger && x == std::trunc(x))
        return string(buf, std::to_chars(buf, buf + sizeof buf, std::int64_t(x)).ptr);
    auto end = std::to_chars(buf, buf + sizeof buf, std::abs(x), std::chars_format::scientific).ptr;
    auto e = std::find(buf, end, 'e');
    int exponent = 0;
    std::from_chars(e + 2, end, exponent);
    if (e[1] == '-') exponent = -exponent;
    string result = x < 0 ? "-" : "";
    if (exponent < -6 || exponent >= 21) {
        result.append(buf, e);
        return result + (exponent < 0 ? "e" : "e+") + std::to_string(exponent);
    }
    string digits(1, buf[0]);
    if (e > buf + 1) digits.append(buf + 2, e);
    if (exponent < 0) return result + "0." + string(-1 - exponent, '0') + digits;
    size_t point = size_t(exponent + 1);
    if (point < digits.size()) digits.insert(point, 1, '.');
    else digits.append(point - digits.size(), '0');
    return result + digits;
}
inline string text(V v) {
    if (v.isNumber()) return decimal(v.num());
    if (!v.nil() && !v.isString() && !v.isBool() && !v.isArray() && !v.isFunction()) {
        V method = get(v, "toString");
        if (method.isFunction()) return call(method, v, {}).str();
    }
    return v.str();
}
inline int digit(unsigned c) {
    if (c >= '0' && c <= '9') return int(c - '0');
    if (c >= 'a' && c <= 'z') return int(c - 'a' + 10);
    if (c >= 'A' && c <= 'Z') return int(c - 'A' + 10);
    return 36;
}
inline double digitsValue(string_view s, int base, bool full) {
    double value = 0;
    size_t i = 0;
    for (; i < s.size(); ++i) {
        int d = digit(s[i]);
        if (d >= base) break;
        value = value * base + d;
    }
    return !i || (full && i != s.size()) ? nanValue : value;
}
inline double readDecimal(string_view s, bool full) {
    bool neg = s.starts_with('-');
    if (neg || s.starts_with('+')) s.remove_prefix(1);
    if (s.starts_with("Infinity") && (!full || s.size() == 8)) return neg ? -inf : inf;
    if (s.empty() || (digit(s.front()) >= 10 && s.front() != '.')) return nanValue;
    double x = 0;
    auto r = std::from_chars(s.data(), s.data() + s.size(), x, std::chars_format::general);
    if (r.ec == std::errc::invalid_argument || (full && r.ptr != s.data() + s.size())) return nanValue;
    if (r.ec == std::errc::result_out_of_range) x = std::strtod(string(s.data(), r.ptr).c_str(), nullptr);
    return neg ? -x : x;
}
inline double number(V v) {
    if (v.isUndefined()) return nanValue;
    if (v.nil()) return 0;
    if (v.isBool()) return v.truth() ? 1 : 0;
    if (!v.isString() && !v.isArray()) return v.num();
    string s = utf8(trim(units(v.str())));
    if (s.empty()) return 0;
    if (s.size() >= 2 && s[0] == '0') {
        char c = s[1] | 32;
        int base = c == 'x' ? 16 : c == 'b' ? 2 : c == 'o' ? 8 : 0;
        if (base) return digitsValue(string_view(s).substr(2), base, true);
    }
    return readDecimal(s, true);
}
inline double integer(V v) {
    double x = number(v);
    return std::isnan(x) ? 0 : std::trunc(x);
}
inline uint32_t uint32(V v) {
    double x = integer(v);
    if (!std::isfinite(x)) return 0;
    return uint32_t(std::int64_t(std::fmod(x, 4294967296.0)));
}
inline double parseInteger(const Args& a) {
    string input = utf8(trim(units(text(arg(a, 0)))));
    string_view s(input);
    bool neg = s.starts_with('-');
    if (neg || s.starts_with('+')) s.remove_prefix(1);
    uint32_t radix = uint32(arg(a, 1));
    if (radix && (radix < 2 || radix > 36)) return nanValue;
    if ((!radix || radix == 16) && (s.starts_with("0x") || s.starts_with("0X"))) {
        radix = 16;
        s.remove_prefix(2);
    }
    double x = digitsValue(s, radix ? int(radix) : 10, false);
    return neg ? -x : x;
}

inline V mathObject() {
    V math = obj();
    set(math, "E", std::numbers::e);
    set(math, "PI", std::numbers::pi);
    set(math, "LN2", std::numbers::ln2);
    set(math, "LN10", std::numbers::ln10);
    set(math, "LOG2E", std::numbers::log2e);
    set(math, "LOG10E", std::numbers::log10e);
    set(math, "SQRT2", std::numbers::sqrt2);
    set(math, "SQRT1_2", std::numbers::sqrt2 / 2);
    set(math, "abs", fn([](V, V, const Args& a) -> V { return std::abs(number(arg(a, 0))); }));
    set(math, "acos", fn([](V, V, const Args& a) -> V { return std::acos(number(arg(a, 0))); }));
    set(math, "acosh", fn([](V, V, const Args& a) -> V { return std::acosh(number(arg(a, 0))); }));
    set(math, "asin", fn([](V, V, const Args& a) -> V { return std::asin(number(arg(a, 0))); }));
    set(math, "asinh", fn([](V, V, const Args& a) -> V { return std::asinh(number(arg(a, 0))); }));
    set(math, "atan", fn([](V, V, const Args& a) -> V { return std::atan(number(arg(a, 0))); }));
    set(math, "atanh", fn([](V, V, const Args& a) -> V { return std::atanh(number(arg(a, 0))); }));
    set(math, "cbrt", fn([](V, V, const Args& a) -> V { return std::cbrt(number(arg(a, 0))); }));
    set(math, "ceil", fn([](V, V, const Args& a) -> V { return std::ceil(number(arg(a, 0))); }));
    set(math, "cos", fn([](V, V, const Args& a) -> V { return std::cos(number(arg(a, 0))); }));
    set(math, "cosh", fn([](V, V, const Args& a) -> V { return std::cosh(number(arg(a, 0))); }));
    set(math, "exp", fn([](V, V, const Args& a) -> V { return std::exp(number(arg(a, 0))); }));
    set(math, "expm1", fn([](V, V, const Args& a) -> V { return std::expm1(number(arg(a, 0))); }));
    set(math, "floor", fn([](V, V, const Args& a) -> V { return std::floor(number(arg(a, 0))); }));
    set(math, "log", fn([](V, V, const Args& a) -> V { return std::log(number(arg(a, 0))); }));
    set(math, "log10", fn([](V, V, const Args& a) -> V { return std::log10(number(arg(a, 0))); }));
    set(math, "log1p", fn([](V, V, const Args& a) -> V { return std::log1p(number(arg(a, 0))); }));
    set(math, "log2", fn([](V, V, const Args& a) -> V { return std::log2(number(arg(a, 0))); }));
    set(math, "sin", fn([](V, V, const Args& a) -> V { return std::sin(number(arg(a, 0))); }));
    set(math, "sinh", fn([](V, V, const Args& a) -> V { return std::sinh(number(arg(a, 0))); }));
    set(math, "sqrt", fn([](V, V, const Args& a) -> V { return std::sqrt(number(arg(a, 0))); }));
    set(math, "tan", fn([](V, V, const Args& a) -> V { return std::tan(number(arg(a, 0))); }));
    set(math, "tanh", fn([](V, V, const Args& a) -> V { return std::tanh(number(arg(a, 0))); }));
    set(math, "trunc", fn([](V, V, const Args& a) -> V { return std::trunc(number(arg(a, 0))); }));
    for (auto name : {"min", "max"}) {
        set(math, name, fn([](V env, V, const Args& a) -> V {
            bool minimum = env.truth();
            double best = minimum ? inf : -inf;
            for (V v : a) {
                double x = number(v);
                if (std::isnan(x)) return x;
                if ((minimum ? x < best : x > best) ||
                    (x == 0 && best == 0 && std::signbit(x) == minimum)) best = x;
            }
            return best;
        }, string_view(name) == "min"));
    }
    set(math, "round", fn([](V, V, const Args& a) -> V {
        double x = number(arg(a, 0));
        if (!std::isfinite(x) || x == 0) return x;
        double f = std::floor(x);
        return x - f < 0.5 ? f : std::copysign(std::abs(f + 1), x);
    }));
    set(math, "sign", fn([](V, V, const Args& a) -> V {
        double x = number(arg(a, 0));
        return x == 0 || std::isnan(x) ? x : std::copysign(1.0, x);
    }));
    set(math, "atan2", fn([](V, V, const Args& a) -> V {
        return std::atan2(number(arg(a, 0)), number(arg(a, 1)));
    }));
    set(math, "pow", fn([](V, V, const Args& a) -> V {
        double x = number(arg(a, 0)), y = number(arg(a, 1));
        return std::abs(x) == 1 && !std::isfinite(y) ? nanValue : std::pow(x, y);
    }));
    set(math, "hypot", fn([](V, V, const Args& a) -> V {
        double sum = 0;
        for (V v : a) sum = std::hypot(sum, number(v));
        return sum;
    }));
    set(math, "imul", fn([](V, V, const Args& a) -> V {
        return int(std::int32_t(uint32(arg(a, 0)) * uint32(arg(a, 1))));
    }));
    set(math, "clz32", fn([](V, V, const Args& a) -> V {
        return std::countl_zero(uint32(arg(a, 0)));
    }));
    set(math, "fround", fn([](V, V, const Args& a) -> V {
        return double(float(number(arg(a, 0))));
    }));
    set(math, "random", fn([](V, V, const Args&) -> V {
        static thread_local std::mt19937_64 rng(std::random_device{}());
        return double(rng() >> 11) * 0x1p-53;
    }));
    return math;
}

inline V numberConstructor(V global) {
    V ctor = fn([](V, V, const Args& a) -> V { return a.empty() ? 0 : number(a[0]); });
    set(ctor, "EPSILON", std::numeric_limits<double>::epsilon());
    set(ctor, "MAX_VALUE", (std::numeric_limits<double>::max)());
    set(ctor, "MIN_VALUE", std::numeric_limits<double>::denorm_min());
    set(ctor, "MAX_SAFE_INTEGER", safeInteger);
    set(ctor, "MIN_SAFE_INTEGER", -safeInteger);
    set(ctor, "POSITIVE_INFINITY", inf);
    set(ctor, "NEGATIVE_INFINITY", -inf);
    set(ctor, "NaN", nanValue);
    set(ctor, "isFinite", fn([](V, V, const Args& a) -> V {
        return !a.empty() && a[0].isNumber() && std::isfinite(a[0].num());
    }));
    set(ctor, "isNaN", fn([](V, V, const Args& a) -> V {
        return !a.empty() && a[0].isNumber() && std::isnan(a[0].num());
    }));
    for (auto name : {"isInteger", "isSafeInteger"}) {
        set(ctor, name, fn([](V safe, V, const Args& a) -> V {
            if (a.empty() || !a[0].isNumber()) return false;
            double x = a[0].num();
            return std::isfinite(x) && std::trunc(x) == x && (!safe.truth() || std::abs(x) <= safeInteger);
        }, string_view(name) == "isSafeInteger"));
    }
    set(global, "isFinite", fn([](V, V, const Args& a) -> V { return std::isfinite(number(arg(a, 0))); }));
    set(global, "isNaN", fn([](V, V, const Args& a) -> V { return std::isnan(number(arg(a, 0))); }));
    V parseIntFn = fn([](V, V, const Args& a) -> V { return parseInteger(a); });
    V parseFloatFn = fn([](V, V, const Args& a) -> V {
        return readDecimal(utf8(trim(units(text(arg(a, 0))))), false);
    });
    set(global, "parseInt", parseIntFn);
    set(global, "parseFloat", parseFloatFn);
    set(ctor, "parseInt", parseIntFn);
    set(ctor, "parseFloat", parseFloatFn);
    return ctor;
}

inline string numberString(double x, V radix) {
    double base = radix.isUndefined() ? 10 : integer(radix);
    if (base < 2 || base > 36) throw error("RangeError", "Invalid radix");
    if (base == 10 || x == 0 || !std::isfinite(x)) return decimal(x);
    constexpr char alphabet[] = "0123456789abcdefghijklmnopqrstuvwxyz";
    double whole = std::floor(std::abs(x)), fraction = std::abs(x) - whole;
    string out;
    do {
        out += alphabet[int(std::fmod(whole, base))];
        whole = std::floor(whole / base);
    } while (whole > 0);
    if (x < 0) out += '-';
    std::reverse(out.begin(), out.end());
    if (fraction > 0) {
        out += '.';
        double step = (std::nextafter(std::abs(x), inf) - std::abs(x)) / 2;
        do {
            fraction *= base;
            step *= base;
            out += alphabet[int(fraction)];
            fraction -= std::floor(fraction);
        } while (fraction > step && out.size() < 1100);
    }
    return out;
}
inline string fixed(double x, V precision) {
    double places = integer(precision);
    if (places < 0 || places > 100) throw error("RangeError", "Invalid fraction digits");
    if (!std::isfinite(x) || std::abs(x) >= 1e21) return decimal(x);
    char buf[128];
    auto end = std::to_chars(buf, buf + sizeof buf, x == 0 ? 0.0 : x,
                             std::chars_format::fixed, int(places)).ptr;
    // At an exact decimal tie to_chars rounds to even. JS chooses the larger magnitude.
    if (std::fmod(std::ldexp(std::abs(x), int(places) + 1), 4.0) == 1) ++end[-1];
    return string(buf, end);
}

inline V stringConstructor() {
    V ctor = fn([](V, V, const Args& a) -> V { return a.empty() ? "" : text(a[0]); });
    set(ctor, "fromCharCode", fn([](V, V, const Args& a) -> V {
        wstring s;
        for (V v : a) s += wchar_t(uint32(v) & 0xffff);
        return utf8(s);
    }));
    set(ctor, "fromCodePoint", fn([](V, V, const Args& a) -> V {
        wstring s;
        for (V v : a) {
            double x = number(v);
            if (!(x >= 0 && x <= 0x10ffff && x == std::trunc(x))) throw error("RangeError", "Invalid code point");
            appendUnits(s, unsigned(x));
        }
        return utf8(s);
    }));
    return ctor;
}
inline size_t bound(double pos, size_t length) {
    return pos <= 0 ? 0 : pos >= double(length) ? length : size_t(pos);
}
inline size_t relative(double pos, size_t length) {
    return bound(pos < 0 ? double(length) + pos : pos, length);
}
inline V split(wstring_view s, V separator, V limit) {
    size_t count = limit.isUndefined() ? UINT32_MAX : uint32(limit);
    Args parts;
    if (!count) return arr({});
    if (separator.isUndefined()) return arr({utf8(s)});
    auto sep = units(text(separator));
    if (sep.empty()) {
        for (size_t i = 0; i < s.size() && i < count; ++i) parts.emplace_back(utf8(s.substr(i, 1)));
    } else {
        size_t start = 0;
        while (parts.size() < count) {
            size_t end = s.find(sep, start);
            parts.emplace_back(utf8(s.substr(start, end - start)));
            if (end == wstring_view::npos) break;
            start = end + sep.size();
        }
    }
    return arr(std::move(parts));
}
inline wstring fillString(wstring_view pattern, double length) {
    if (length < 0 || length > 0x1fffffff) throw error("RangeError", "Invalid string length");
    wstring result;
    result.reserve(size_t(length));
    while (result.size() < size_t(length)) result.append(pattern.substr(0, size_t(length) - result.size()));
    return result;
}
// The data store alternates length and charCodeAt on the same payload. Allow
// up to 1 Mi UTF-16 units at three WTF-8 bytes per unit in the thread cache.
inline wstring_view indexedUnits(const V& value, wstring& scratch) {
    if (!value.isString()) return scratch = units(value.str());
    const string& s = value.text;
    if (s.size() > 3 * 1024 * 1024) return scratch = units(s);

    struct Cache { string source; wstring decoded; };
    static thread_local Cache cache;
    // Build both parts before replacing either, in case allocation fails.
    if (s != cache.source) cache = {s, units(s)};
    return cache.decoded;
}
inline V stringMethod(const V& self, const string& key) {
    if (key == "length") {
        wstring scratch;
        return double(indexedUnits(self, scratch).size());
    }
    if (!key.empty() && digit(key[0]) < 10) {
        if (key.size() > 1 && key[0] == '0') return V();
        size_t index = 0;
        auto r = std::from_chars(key.data(), key.data() + key.size(), index);
        if (r.ec != std::errc() || r.ptr != key.data() + key.size()) return V();
        wstring scratch;
        auto s = indexedUnits(self, scratch);
        if (index < s.size()) return utf8(s.substr(index, 1));
        return V();
    }
    if (key == "at" || key == "charAt" || key == "charCodeAt" || key == "codePointAt") {
        return fn([](V env, V self, const Args& a) -> V {
            string op = env.str();
            double pos = integer(arg(a, 0));
            wstring scratch;
            auto s = indexedUnits(self, scratch);
            if (op == "at" && pos < 0) pos += double(s.size());
            if (pos < 0 || pos >= double(s.size())) {
                if (op == "charCodeAt") return nanValue;
                if (op == "charAt") return "";
                return V();
            }
            size_t i = size_t(pos);
            if (op == "at" || op == "charAt") return utf8(s.substr(i, 1));
            if (op == "codePointAt" && high(s[i]) && i + 1 < s.size() && low(s[i+1]))
                return int(combine(s[i], s[i+1]));
            return int(s[i]);
        }, key);
    }
    if (key == "slice" || key == "substring" || key == "substr") {
        return fn([](V env, V self, const Args& a) -> V {
            auto s = units(self.str());
            string op = env.str();
            double first = integer(arg(a, 0));
            V last = arg(a, 1);
            size_t n = s.size(), start = relative(first, n), end = n;
            if (op == "substring") {
                start = bound(first, n);
                if (!last.isUndefined()) end = bound(integer(last), n);
                if (start > end) std::swap(start, end);
            } else if (!last.isUndefined()) {
                end = op == "substr" ? start + bound(integer(last), n - start) : relative(integer(last), n);
            }
            return utf8(wstring_view(s).substr(start, end > start ? end - start : 0));
        }, key);
    }
    if (key == "includes" || key == "startsWith" || key == "endsWith" || key == "indexOf" || key == "lastIndexOf") {
        return fn([](V env, V self, const Args& a) -> V {
            string op = env.str();
            auto s = units(self.str()), query = units(text(arg(a, 0)));
            V position = arg(a, 1);
            size_t pos = bound(integer(position), s.size());
            if (op == "startsWith") return wstring_view(s).substr(pos).starts_with(query);
            if (op == "endsWith") return wstring_view(s).substr(0, position.isUndefined() ? s.size() : pos).ends_with(query);
            if (op == "lastIndexOf" && std::isnan(number(position))) pos = s.size();
            size_t i = op == "lastIndexOf" ? s.rfind(query, pos) : s.find(query, pos);
            if (op == "includes") return i != wstring::npos;
            return i == wstring::npos ? -1.0 : double(i);
        }, key);
    }
    if (key == "split") return fn([](V, V self, const Args& a) -> V {
        return split(units(self.str()), arg(a, 0), arg(a, 1));
    });
    if (key == "concat") return fn([](V, V self, const Args& a) -> V {
        string s = self.str();
        for (V v : a) s += text(v);
        return utf8(units(s));
    });
    if (key == "repeat") return fn([](V, V self, const Args& a) -> V {
        double count = integer(arg(a, 0));
        if (count < 0 || !std::isfinite(count)) throw error("RangeError", "Invalid repeat count");
        auto s = units(self.str());
        return utf8(fillString(s, count * double(s.size())));
    });
    if (key == "padStart" || key == "padEnd") return fn([](V start, V self, const Args& a) -> V {
        auto s = units(self.str());
        double length = integer(arg(a, 0));
        if (length <= double(s.size())) return self;
        V pad = arg(a, 1);
        auto pattern = pad.isUndefined() ? L" " : units(text(pad));
        if (pattern.empty()) return self;
        auto fill = fillString(pattern, length - double(s.size()));
        return utf8(start.truth() ? fill + s : s + fill);
    }, key == "padStart");
    if (key == "trim" || key == "trimStart" || key == "trimEnd") return fn([](V env, V self, const Args&) -> V {
        return utf8(trim(units(self.str()), env.str() != "trimEnd", env.str() != "trimStart"));
    }, key);
    if (key == "toLowerCase" || key == "toUpperCase") return fn([](V upper, V self, const Args&) -> V {
        auto s = units(self.str());
        for (auto& c : s) c = wchar_t(upper.truth() ? std::towupper(c) : std::towlower(c));
        return utf8(s);
    }, key == "toUpperCase");
    return V();
}

struct JsonReader {
    wstring input;
    size_t pos = 0;

    [[noreturn]] void fail() const {
        throw error("SyntaxError", "Invalid JSON at position " + std::to_string(pos));
    }
    wchar_t peek() const { return pos < input.size() ? input[pos] : 0; }
    bool take(wchar_t c) {
        if (peek() != c) return false;
        ++pos;
        return true;
    }
    void whitespace() {
        while (peek() == ' ' || peek() == '\t' || peek() == '\r' || peek() == '\n') ++pos;
    }
    string quoted() {
        if (!take('"')) fail();
        wstring out;
        while (!take('"')) {
            if (peek() < 0x20) fail();
            wchar_t c = input[pos++];
            if (c == '\\') {
                if (pos == input.size()) fail();
                c = input[pos++];
                switch (c) {
                    case '"': case '/': case '\\': break;
                    case 'b': c = '\b'; break;
                    case 't': c = '\t'; break;
                    case 'n': c = '\n'; break;
                    case 'f': c = '\f'; break;
                    case 'r': c = '\r'; break;
                    case 'u': {
                        unsigned code = 0;
                        for (int i = 0; i < 4; ++i) {
                            int hex = digit(peek());
                            if (hex >= 16) fail();
                            code = code * 16 + hex;
                            ++pos;
                        }
                        c = wchar_t(code);
                        break;
                    }
                    default: fail();
                }
            }
            out += c;
        }
        return utf8(out);
    }
    void digits() {
        if (digit(peek()) >= 10) fail();
        while (digit(peek()) < 10) ++pos;
    }
    V value() {
        whitespace();
        if (peek() == '"') return quoted();
        if (take('{')) {
            V object = obj();
            whitespace();
            if (!take('}')) {
                do {
                    whitespace();
                    string name = quoted();
                    whitespace();
                    if (!take(':')) fail();
                    set(object, name, value());
                    whitespace();
                } while (take(','));
                if (!take('}')) fail();
            }
            return object;
        }
        if (take('[')) {
            Args values;
            whitespace();
            if (!take(']')) {
                do {
                    values.push_back(value());
                    whitespace();
                } while (take(','));
                if (!take(']')) fail();
            }
            return arr(std::move(values));
        }
        auto rest = wstring_view(input).substr(pos);
        if (rest.starts_with(L"true")) { pos += 4; return true; }
        if (rest.starts_with(L"false")) { pos += 5; return false; }
        if (rest.starts_with(L"null")) { pos += 4; return nullptr; }
        size_t start = pos;
        take('-');
        if (!take('0')) digits();
        if (take('.')) digits();
        if (take('e') || take('E')) {
            if (!take('+')) take('-');
            digits();
        }
        return readDecimal(utf8(wstring_view(input).substr(start, pos - start)), true);
    }
    V parse() {
        V result = value();
        whitespace();
        if (pos != input.size()) fail();
        return result;
    }
};

inline void quote(string& out, string_view text) {
    constexpr char hex[] = "0123456789abcdef";
    out += '"';
    auto s = units(text);
    for (size_t i = 0; i < s.size(); ++i) {
        unsigned c = s[i];
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\t': out += "\\t"; break;
            case '\n': out += "\\n"; break;
            case '\f': out += "\\f"; break;
            case '\r': out += "\\r"; break;
            default:
                if (high(c) && i + 1 < s.size() && low(s[i+1])) c = combine(c, s[++i]);
                if (c < 32 || high(c) || low(c)) {
                    out += "\\u";
                    for (int shift = 12; shift >= 0; shift -= 4) out += hex[(c >> shift) & 15];
                } else appendUtf8(out, c);
        }
    }
    out += '"';
}

struct JsonWriter {
    V replacer;
    Args names;
    string gap, out;
    std::vector<Node*> path;

    JsonWriter(V replace, V indent) : replacer(replace) {
        if (replace.isArray()) {
            for (V v : items(replace)) {
                if (!v.isString() && !v.isNumber()) continue;
                V name = text(v);
                bool seen = false;
                for (V key : names) if (eq(key, name)) { seen = true; break; }
                if (!seen) names.push_back(name);
            }
        }
        if (indent.isNumber()) gap.assign(bound(integer(indent), 10), ' ');
        if (indent.isString()) gap = utf8(units(indent.str()).substr(0, 10));
    }
    void newline() {
        if (gap.empty()) return;
        out += '\n';
        for (size_t i = 0; i < path.size(); ++i) out += gap;
    }
    V property(V holder, V key) {
        V v = get(holder, key);
        if (v.p) {
            V hook = get(v, "toJSON");
            if (hook.isFunction()) v = call(hook, v, {key});
        }
        if (replacer.isFunction()) v = call(replacer, holder, {key, v});
        return v;
    }
    void write(V v) {
        if (v.nil() || v.isFunction()) { out += "null"; return; }
        if (v.isString()) { quote(out, v.str()); return; }
        if (v.isBool()) { out += v.truth() ? "true" : "false"; return; }
        if (v.isNumber()) { out += std::isfinite(v.num()) ? decimal(v.num()) : "null"; return; }
        if (std::find(path.begin(), path.end(), v.p) != path.end())
            throw error("TypeError", "Converting circular structure to JSON");
        path.push_back(v.p);
        bool array = v.isArray(), first = true;
        out += array ? '[' : '{';
        if (array) {
            size_t length = size_t(get(v, "length").num());
            for (size_t i = 0; i < length; ++i) {
                if (!first) out += ',';
                first = false;
                newline();
                write(property(v, std::to_string(i)));
            }
        } else {
            for (V key : replacer.isArray() ? names : keys(v)) {
                V item = property(v, key);
                if (item.isUndefined() || item.isFunction()) continue;
                if (!first) out += ',';
                first = false;
                newline();
                quote(out, key.str());
                out += gap.empty() ? ":" : ": ";
                write(item);
            }
        }
        path.pop_back();
        if (!first) newline();
        out += array ? ']' : '}';
    }
    V stringify(V root) {
        V holder = obj();
        set(holder, "", root);
        V value = property(holder, "");
        if (value.isUndefined() || value.isFunction()) return V();
        write(value);
        return std::move(out);
    }
};

inline V revive(V holder, V key, V callback) {
    V value = get(holder, key);
    if (value.p) {
        for (V k : keys(value)) set(value, k, revive(value, k, callback));
    }
    return call(callback, holder, {key, value});
}
inline V jsonObject() {
    V json = obj();
    set(json, "parse", fn([](V, V, const Args& a) -> V {
        V value = JsonReader{units(text(arg(a, 0)))}.parse();
        V callback = arg(a, 1);
        if (!callback.isFunction()) return value;
        V root = obj();
        set(root, "", value);
        return revive(root, "", callback);
    }));
    set(json, "stringify", fn([](V, V, const Args& a) -> V {
        return JsonWriter(arg(a, 1), arg(a, 2)).stringify(arg(a, 0));
    }));
    return json;
}

// Regex literals can be evaluated on every tick. Cache compiled expressions,
// keeping mutable lastIndex on each JS object and no V handles in the cache.
inline const std::wregex& expression(const string& source, const string& flags) {
    static thread_local std::unordered_map<string, std::wregex> cache;
    string id = flags + ':' + source;
    if (auto it = cache.find(id); it != cache.end()) return it->second;
    auto options = std::regex_constants::ECMAScript;
    if (flags.find('i') != string::npos) options |= std::regex_constants::icase;
#if defined(_MSVC_STL_VERSION)
    if (flags.find('m') != string::npos) throw V("Multiline expressions unavailable on this standard library");
#else
    if (flags.find('m') != string::npos) options |= std::regex_constants::multiline;
#endif
    bool dotAll = flags.find('s') != string::npos, unicode = flags.find('u') != string::npos;
    wstring pattern;
    bool inClass = false, escaped = false;
    for (wchar_t c : units(source)) {
        if (escaped) { escaped = false; pattern += c; continue; }
        if (c == '\\') escaped = true;
        if (c == '[') inClass = true;
        if (c == ']') inClass = false;
        if (c != '.' || inClass) { pattern += c; continue; }
        if (unicode) pattern += LR"((?:[\uD800-\uDBFF][\uDC00-\uDFFF]|)";
        pattern += dotAll ? LR"([\s\S])" : LR"([^\r\n\u2028\u2029])";
        if (unicode) pattern += ')';
    }
    if (cache.size() >= 64) cache.clear();
    try {
        return cache.try_emplace(id, pattern, options).first->second;
    } catch (const std::regex_error& e) {
        throw error("SyntaxError", string("Invalid regular expression: ") + e.what());
    }
}
inline V regexTest(V self, const Args& a) {
    string pattern = get(self, "source").str(), flags = get(self, "flags").str();
    bool sticky = flags.find('y') != string::npos;
    bool indexed = sticky || flags.find('g') != string::npos;
    auto input = units(text(arg(a, 0)));
    double start = indexed ? integer(get(self, "lastIndex")) : 0;
    if (start < 0) start = 0;
    bool matched = false;
    std::wsmatch m;
    if (start <= double(input.size())) {
        auto mode = std::regex_constants::match_default;
        if (sticky) mode |= std::regex_constants::match_continuous;
        if (start > 0) mode |= std::regex_constants::match_prev_avail;
        try {
            matched = std::regex_search(input.cbegin() + size_t(start), input.cend(), m,
                                        expression(pattern, flags), mode);
        } catch (const std::regex_error& e) {
            throw error("RangeError", e.what());
        }
    }
    if (indexed) set(self, "lastIndex", matched ? start + m.position() + m.length() : 0);
    return matched;
}
} // namespace aot_scalars

inline V regexLiteral(std::string pattern, std::string flags) {
    using namespace aot_scalars;
    string ordered;
    for (char flag : string_view("dgimsuy")) if (flags.find(flag) != string::npos) ordered += flag;
    if (ordered.size() != flags.size()) throw error("SyntaxError", "Invalid regular expression flags");
    if (pattern.empty()) pattern = "(?:)";
    expression(pattern, ordered);
    V re = obj();
    set(re, "source", pattern);
    set(re, "flags", ordered);
    set(re, "global", ordered.find('g') != string::npos);
    set(re, "ignoreCase", ordered.find('i') != string::npos);
    set(re, "multiline", ordered.find('m') != string::npos);
    set(re, "dotAll", ordered.find('s') != string::npos);
    set(re, "unicode", ordered.find('u') != string::npos);
    set(re, "sticky", ordered.find('y') != string::npos);
    set(re, "lastIndex", 0);
    set(re, "test", fn([](V, V self, const Args& a) -> V { return regexTest(self, a); }));
    set(re, "toString", fn([](V, V self, const Args&) -> V {
        return "/" + get(self, "source").str() + "/" + get(self, "flags").str();
    }));
    return re;
}

inline V scalarMethod(V self, std::string key) {
    using namespace aot_scalars;
    if (!self.isString() && !self.isNumber() && !self.isBool()) return V();
    if (key == "valueOf") return fn([](V, V self, const Args&) -> V { return self; });
    if (key == "toString") return fn([](V, V self, const Args& a) -> V {
        return self.isNumber() ? numberString(self.num(), arg(a, 0)) : self.str();
    });
    if (self.isString()) return stringMethod(self, key);
    if (self.isNumber() && key == "toFixed") return fn([](V, V self, const Args& a) -> V {
        return aot_scalars::fixed(self.num(), arg(a, 0));
    });
    return V();
}

inline void installScalars(V global) {
    using namespace aot_scalars;
    set(global, "Infinity", inf);
    set(global, "NaN", nanValue);
    set(global, "Math", mathObject());
    set(global, "Number", numberConstructor(global));
    set(global, "String", stringConstructor());
    set(global, "Boolean", fn([](V, V, const Args& a) -> V { return arg(a, 0).truth(); }));
    set(global, "JSON", jsonObject());
    set(global, "RegExp", fn([](V, V, const Args& a) -> V {
        V source = arg(a, 0), flags = arg(a, 1);
        if (source.p && get(source, "test").isFunction() && get(source, "source").isString()) {
            if (flags.isUndefined()) flags = get(source, "flags");
            source = get(source, "source");
        }
        return regexLiteral(source.isUndefined() ? "" : text(source), flags.isUndefined() ? "" : text(flags));
    }));
    for (auto name : {"Error", "TypeError", "RangeError", "SyntaxError", "AggregateError"}) {
        set(global, name, fn([](V env, V, const Args& a) -> V {
            bool aggregate = env.str() == "AggregateError";
            V e = error(env, arg(a, aggregate ? 1 : 0));
            if (aggregate) set(e, "errors", arr(items(arg(a, 0))));
            return e;
        }, name));
    }
}
