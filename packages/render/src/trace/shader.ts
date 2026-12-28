/**
 * One step of a path traced picture: one light path per pixel.
 *
 * Direct light is aimed at lamps and at the surroundings and weighed against what paths find by
 * themselves (Veach 1997). Shine is a GGX surface sampled by what is seen of it (Heitz 2018), with
 * the light that bounces within its roughness given back (Turquin 2019). The points come from a
 * scrambled Sobol sequence (Burley 2020), so the same picture comes out every time.
 */
import { FLAGS, MATERIAL_TEXELS } from "./geometry.ts";

export const TRACE = (stack: number) => `
layout(location = 0) out vec4 oLight;
layout(location = 1) out vec4 oAlbedo;
layout(location = 2) out vec4 oPlace;
precision highp int;
precision highp sampler2DArray;

uniform sampler2D uPlaces, uShade, uNodes, uSurfaces, uSky, uSkyRow, uSkyRows, uLights, uBackdrop;
uniform sampler2DArray uMaps;
uniform int uNodeCount, uLightCount, uSample, uBounces;
uniform vec2 uSize, uTan;
uniform mat4 uCamera;
/* Radius of the lens, distance in focus. */
uniform vec2 uLens;
uniform vec3 uSkyTurn;
uniform bool uHasSky;
uniform float uClamp, uScale;
/* Height, shadow, reflection, softness. */
uniform vec4 uFloor;
uniform bool uHasFloor;
uniform float uFloorSky;
uniform vec4 uBack;
uniform bool uHasBackdrop;

const float PI = 3.14159265;
const float FAR = 1e30;
const float DELTA = -1.0;

/* ---- fixed points ---- */
uint gSeed, gDim;
uint flip(uint v) {
  v = ((v >> 1) & 0x55555555u) | ((v & 0x55555555u) << 1);
  v = ((v >> 2) & 0x33333333u) | ((v & 0x33333333u) << 2);
  v = ((v >> 4) & 0x0f0f0f0fu) | ((v & 0x0f0f0f0fu) << 4);
  v = ((v >> 8) & 0x00ff00ffu) | ((v & 0x00ff00ffu) << 8);
  return (v >> 16) | (v << 16);
}
uint scramble(uint x, uint seed) {
  uint v = flip(x) + seed;
  v ^= v * 0x6c50b47cu;
  v ^= v * 0xb82f1e52u;
  v ^= v * 0xc7afe638u;
  v ^= v * 0x8d22f6e6u;
  return flip(v);
}
uint mixed(uint a, uint b) {
  uint h = ((a ^ 0x9e3779b9u) * 0x85ebca6bu) ^ b;
  h = (h ^ (h >> 13)) * 0xc2b2ae35u;
  return h ^ (h >> 16);
}
/* The second coordinate of Sobol's points without its loop. */
uint second(uint v) {
  v ^= v << 16;
  v ^= (v & 0x00ff00ffu) << 8;
  v ^= (v & 0x0f0f0f0fu) << 4;
  v ^= (v & 0x33333333u) << 2;
  v ^= (v & 0x55555555u) << 1;
  return flip(v);
}
vec2 next2() {
  uint own = mixed(gSeed, gDim++);
  uint index = scramble(uint(uSample), own);
  uvec2 p = uvec2(scramble(flip(index), mixed(own, 1u)), scramble(second(index), mixed(own, 2u)));
  return min(vec2(p) * 2.3283064e-10, 0.99999994);
}

/* ---- tables ---- */
vec4 row(sampler2D t, int i) {
  int w = textureSize(t, 0).x;
  return texelFetch(t, ivec2(i % w, i / w), 0);
}
vec4 surface(int id, int k) { return row(uSurfaces, id * ${MATERIAL_TEXELS} + k); }
bool mapped(int id, int which, vec2 uv, out vec4 color) {
  vec4 a = surface(id, 5 + which * 2);
  if (a.x < 0.0) return false;
  vec4 b = surface(id, 6 + which * 2);
  vec2 at = vec2(dot(a.yz, uv) + a.w, dot(b.xy, uv) + b.z);
  color = textureLod(uMaps, vec3(at, a.x), 0.0);
  return true;
}
vec3 octahedron(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  float t = max(-n.z, 0.0);
  n.x += n.x >= 0.0 ? -t : t;
  n.y += n.y >= 0.0 ? -t : t;
  return normalize(n);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

/* ---- rays ---- */
struct Hit { float t; int triangle; vec2 at; };

float box(vec3 lo, vec3 hi, vec3 o, vec3 inv, float most) {
  vec3 a = (lo - o) * inv, b = (hi - o) * inv;
  vec3 n = min(a, b), f = max(a, b);
  float from = max(max(n.x, n.y), max(n.z, 0.0));
  float to = min(min(f.x, f.y), min(f.z, most));
  /* A little wider, so that no ray slips between two boxes. */
  return from <= to * 1.0000004 ? from : FAR;
}
bool cross3(int i, vec3 o, vec3 d, float most, out float t, out vec2 at) {
  vec3 a = row(uPlaces, i * 3).xyz;
  vec3 e1 = row(uPlaces, i * 3 + 1).xyz - a, e2 = row(uPlaces, i * 3 + 2).xyz - a;
  vec3 p = cross(d, e2);
  float det = dot(e1, p);
  if (det == 0.0) return false;
  float inv = 1.0 / det;
  vec3 s = o - a;
  at.x = dot(s, p) * inv;
  vec3 q = cross(s, e1);
  at.y = dot(d, q) * inv;
  t = dot(e2, q) * inv;
  return at.x >= 0.0 && at.y >= 0.0 && at.x + at.y <= 1.0 && t > 0.0 && t < most;
}
vec3 inverse3(vec3 d) {
  vec3 s = vec3(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0);
  return s / max(abs(d), 1e-20);
}
Hit nearest(vec3 o, vec3 d) {
  Hit hit = Hit(FAR, -1, vec2(0.0));
  if (uNodeCount == 0) return hit;
  vec3 inv = inverse3(d);
  int stack[${stack}];
  int top = 0, node = 0;
  float t;
  vec2 at;
  for (int guard = 0; guard < 100000; guard++) {
    vec4 a = row(uNodes, node * 2), b = row(uNodes, node * 2 + 1);
    int count = int(b.w);
    bool down = false;
    if (count > 0) {
      for (int i = int(a.w); i < int(a.w) + count; i++) {
        if (cross3(i, o, d, hit.t, t, at)) hit = Hit(t, i, at);
      }
    } else {
      int left = node + 1, right = int(a.w);
      float tl = box(row(uNodes, left * 2).xyz, row(uNodes, left * 2 + 1).xyz, o, inv, hit.t);
      float tr = box(row(uNodes, right * 2).xyz, row(uNodes, right * 2 + 1).xyz, o, inv, hit.t);
      if (tl < FAR || tr < FAR) {
        down = true;
        if (tl < FAR && tr < FAR) {
          node = tl <= tr ? left : right;
          stack[top++] = tl <= tr ? right : left;
        } else node = tl < FAR ? left : right;
      }
    }
    if (!down) {
      if (top == 0) break;
      node = stack[--top];
    }
  }
  return hit;
}
float opacityOf(int id, vec2 uv) {
  float a = surface(id, 0).w;
  vec4 c;
  if (mapped(id, 5, uv, c)) a *= c.g;
  float test = surface(id, 2).z;
  if (surface(id, 4).z > 0.0 && surface(id, 3).w == 0.0 && mapped(id, 0, uv, c)) a *= c.a;
  return test > 0.0 ? step(test, a) : a;
}
vec2 placeOn(int i, vec2 at) {
  return row(uShade, i * 3).zw * (1.0 - at.x - at.y) + row(uShade, i * 3 + 1).zw * at.x
    + row(uShade, i * 3 + 2).zw * at.y;
}
/* What gets through between two places. Light goes straight through glass, as in the quick picture. */
vec3 passes(vec3 o, vec3 d, float most) {
  vec3 through = vec3(1.0);
  if (uNodeCount == 0) return through;
  vec3 inv = inverse3(d);
  int stack[${stack}];
  int top = 0, node = 0;
  float t;
  vec2 at;
  for (int guard = 0; guard < 100000; guard++) {
    vec4 a = row(uNodes, node * 2), b = row(uNodes, node * 2 + 1);
    int count = int(b.w);
    bool down = false;
    if (count > 0) {
      for (int i = int(a.w); i < int(a.w) + count; i++) {
        if (!cross3(i, o, d, most, t, at)) continue;
        int flags = int(row(uPlaces, i * 3 + 1).w);
        if ((flags & ${FLAGS.casts}) == 0) continue;
        int id = int(row(uPlaces, i * 3).w);
        float cover = opacityOf(id, placeOn(i, at));
        vec4 s = surface(id, 1), u = surface(id, 2);
        float clear = u.x * (1.0 - s.x);
        vec3 tint = clear > 0.0 ? sqrt(surface(id, 0).rgb) * clear * 0.95 : vec3(0.0);
        through *= mix(vec3(1.0), tint, cover);
        if (max(through.r, max(through.g, through.b)) < 0.002) return vec3(0.0);
      }
    } else {
      int left = node + 1, right = int(a.w);
      float tl = box(row(uNodes, left * 2).xyz, row(uNodes, left * 2 + 1).xyz, o, inv, most);
      float tr = box(row(uNodes, right * 2).xyz, row(uNodes, right * 2 + 1).xyz, o, inv, most);
      if (tl < FAR || tr < FAR) {
        down = true;
        if (tl < FAR && tr < FAR) {
          node = left;
          stack[top++] = right;
        } else node = tl < FAR ? left : right;
      }
    }
    if (!down) {
      if (top == 0) break;
      node = stack[--top];
    }
  }
  return through;
}

/* ---- surroundings ---- */
vec3 turned(vec3 d, float s) {
  return vec3(uSkyTurn.x * d.x - s * uSkyTurn.y * d.z, d.y, s * uSkyTurn.y * d.x + uSkyTurn.x * d.z);
}
/* Colour, and how likely a ray is aimed this way. */
vec4 skyTo(vec3 d) {
  if (!uHasSky) return vec4(0.0);
  d = turned(d, 1.0);
  vec2 uv = vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, acos(clamp(d.y, -1.0, 1.0)) / PI);
  ivec2 size = textureSize(uSky, 0);
  vec4 c = texelFetch(uSky, min(ivec2(uv * vec2(size)), size - 1), 0);
  return vec4(c.rgb * uSkyTurn.z, c.a);
}
vec3 aimSky(vec2 r) {
  ivec2 size = textureSize(uSky, 0);
  int lo = 0, hi = size.y - 1;
  while (lo < hi) {
    int m = (lo + hi) / 2;
    if (texelFetch(uSkyRows, ivec2(0, m), 0).r <= r.y) lo = m + 1; else hi = m;
  }
  int y = lo;
  float from = y > 0 ? texelFetch(uSkyRows, ivec2(0, y - 1), 0).r : 0.0;
  float share = texelFetch(uSkyRows, ivec2(0, y), 0).r - from;
  float v = (float(y) + (share > 0.0 ? (r.y - from) / share : 0.5)) / float(size.y);
  lo = 0;
  hi = size.x - 1;
  while (lo < hi) {
    int m = (lo + hi) / 2;
    if (texelFetch(uSkyRow, ivec2(m, y), 0).r <= r.x) lo = m + 1; else hi = m;
  }
  from = lo > 0 ? texelFetch(uSkyRow, ivec2(lo - 1, y), 0).r : 0.0;
  share = texelFetch(uSkyRow, ivec2(lo, y), 0).r - from;
  float u = (float(lo) + (share > 0.0 ? (r.x - from) / share : 0.5)) / float(size.x);
  float phi = (u - 0.5) * 2.0 * PI, theta = v * PI;
  return turned(vec3(cos(phi) * sin(theta), cos(theta), sin(phi) * sin(theta)), -1.0);
}

/* ---- surfaces ---- */
struct Skin {
  vec3 diffuse, shine, glow;
  float alpha, coat, coatAlpha, clear, ior, rough;
};
mat3 basis(vec3 n) {
  float s = n.z >= 0.0 ? 1.0 : -1.0;
  float a = -1.0 / (s + n.z), b = n.x * n.y * a;
  return mat3(vec3(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3(b, s + n.y * n.y * a, -n.y), n);
}
vec2 disk(vec2 r) {
  float a = 2.0 * PI * r.y;
  return sqrt(r.x) * vec2(cos(a), sin(a));
}
float ggxD(float nh, float a) {
  float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}
float smithV(float nv, float nl, float a) {
  float a2 = a * a;
  return 0.5 / max(nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2), 1e-7);
}
float smithG1(float nv, float a) {
  float a2 = a * a;
  return 2.0 * nv / max(nv + sqrt(nv * nv * (1.0 - a2) + a2), 1e-7);
}
vec3 seenHalf(vec3 v, float a, vec2 r) {
  vec3 h = normalize(vec3(a * v.xy, v.z));
  float phi = 2.0 * PI * r.x, z = (1.0 - r.y) * (1.0 + h.z) - h.z;
  float s = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
  vec3 m = vec3(s * cos(phi), s * sin(phi), z) + h;
  return normalize(vec3(a * m.xy, max(m.z, 1e-6)));
}
vec3 schlick(vec3 f0, float vh) {
  float k = pow(1.0 - clamp(vh, 0.0, 1.0), 5.0);
  return f0 + (vec3(1.0) - f0) * k;
}
/* Scale and offset of the shine for even light (Karis 2014). */
vec2 evenly(float nv, float rough) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a + r.zw;
}
struct Lobes { float coat, shine, diffuse; vec3 share, gain; float under; };
Lobes lobesOf(Skin s, float nv) {
  Lobes l;
  vec2 e = evenly(nv, s.rough);
  vec3 even = s.shine * e.x + e.y;
  l.gain = vec3(1.0) + s.shine * (1.0 / max(e.x + e.y, 0.05) - 1.0);
  l.share = vec3(1.0) - min(even * l.gain, vec3(1.0));
  vec2 c = evenly(nv, sqrt(s.coatAlpha));
  float coat = s.coat * (0.04 * c.x + c.y);
  l.under = 1.0 - coat;
  l.coat = coat;
  l.shine = l.under * max(luma(even * l.gain), 0.02);
  l.diffuse = l.under * luma(s.diffuse * l.share);
  float sum = l.coat + l.shine + l.diffuse;
  l.coat /= sum;
  l.shine /= sum;
  l.diffuse /= sum;
  return l;
}
/* Light towards v from l, times the cosine; and how likely l is sampled. */
vec3 weigh(Skin s, Lobes b, vec3 v, vec3 l, out float pdf) {
  pdf = 0.0;
  if (l.z <= 0.0 || v.z <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l);
  float vh = max(dot(v, h), 0.0);
  float d = ggxD(h.z, s.alpha);
  vec3 f = schlick(s.shine, vh) * (d * smithV(v.z, l.z, s.alpha)) * b.gain;
  f += s.diffuse * b.share / PI;
  f *= b.under;
  pdf = b.shine * d * smithG1(v.z, s.alpha) / (4.0 * v.z) + b.diffuse * l.z / PI;
  if (s.coat > 0.0) {
    float c = ggxD(h.z, s.coatAlpha);
    f += s.coat * schlick(vec3(0.04), vh) * (c * smithV(v.z, l.z, s.coatAlpha));
    pdf += b.coat * c * smithG1(v.z, s.coatAlpha) / (4.0 * v.z);
  }
  return f * l.z;
}
/* A lamp with a size is never reflected as a point. */
Skin widened(Skin s, float wide) {
  s.rough = sqrt(min(s.rough * s.rough + wide, 1.0));
  s.alpha = s.rough * s.rough;
  s.coatAlpha = min(s.coatAlpha + wide, 1.0);
  return s;
}
float dielectric(float c, float eta, out float ct) {
  float k = 1.0 - eta * eta * (1.0 - c * c);
  ct = 0.0;
  if (k <= 0.0) return 1.0;
  ct = sqrt(k);
  float a = (eta * c - ct) / (eta * c + ct), b = (c - eta * ct) / (c + eta * ct);
  return 0.5 * (a * a + b * b);
}

/* ---- lamps: the quick picture's own table ---- */
vec4 lamp(int i, int k) { return texelFetch(uLights, ivec2(k, i), 0); }
float falloff(int kind, vec3 to, vec3 axis, float outer, float inner) {
  float d = max(length(to), 10.0), k = 1000.0 / d;
  k *= k;
  if (kind == 2) k *= smoothstep(outer, inner, dot(-to / max(length(to), 1e-4), axis));
  return k;
}
/* A point or direction of lamp i. */
void aimLamp(int i, vec2 r, vec3 p, out vec3 l, out float far, out vec3 color, out float pdf, out float wide) {
  vec4 a = lamp(i, 0), b = lamp(i, 1), c = lamp(i, 2), w = lamp(i, 3), h = lamp(i, 4);
  int kind = int(a.w);
  float size = lamp(i, 5).x;
  pdf = 0.0;
  wide = 0.0;
  if (kind == 3) {
    vec3 at = a.xyz + w.xyz * (r.x * 2.0 - 1.0) + h.xyz * (r.y * 2.0 - 1.0);
    vec3 to = at - p;
    far = length(to);
    l = to / max(far, 1e-6);
    float facing = -dot(l, b.xyz), area = 4.0 * length(cross(w.xyz, h.xyz));
    color = facing > 0.0 ? c.rgb : vec3(0.0);
    pdf = facing > 0.0 && area > 0.0 ? far * far / (area * facing) : 1.0;
    return;
  }
  mat3 m = basis(b.xyz);
  vec2 q = disk(r) * size;
  vec3 offset = m[0] * q.x + m[1] * q.y;
  if (kind == 0) {
    l = normalize(-b.xyz + offset);
    far = FAR;
    color = c.rgb;
    wide = size * 0.5;
    return;
  }
  vec3 to = a.xyz - p;
  color = c.rgb * falloff(kind, to, b.xyz, w.w, h.w);
  wide = size / (2.0 * max(length(to), 1.0));
  vec3 seen = a.xyz + offset - p;
  far = length(seen);
  l = seen / max(far, 1e-6);
}
/* The nearest panel lamp a path runs into. */
bool panel(vec3 o, vec3 d, float most, out vec3 color, out float pdf) {
  bool any = false;
  for (int i = 0; i < uLightCount; i++) {
    vec4 a = lamp(i, 0);
    if (int(a.w) != 3) continue;
    vec3 n = lamp(i, 1).xyz, w = lamp(i, 3).xyz, h = lamp(i, 4).xyz;
    float facing = -dot(d, n);
    if (facing <= 1e-6) continue;
    float t = dot(o - a.xyz, n) / facing;
    if (t <= 0.0 || t >= most) continue;
    vec3 q = o + d * t - a.xyz;
    if (abs(dot(q, w)) > dot(w, w) || abs(dot(q, h)) > dot(h, h)) continue;
    most = t;
    any = true;
    color = lamp(i, 2).rgb;
    pdf = t * t / (4.0 * length(cross(w, h)) * facing) / float(uLightCount);
  }
  return any;
}
float balance(float a, float b) { return a * a / max(a * a + b * b, 1e-20); }

vec3 leave(vec3 p, vec3 n, vec3 d) {
  float far = max(max(abs(p.x), abs(p.y)), max(abs(p.z), uScale * 0.01));
  return p + n * (dot(n, d) >= 0.0 ? 1.0 : -1.0) * far * 4e-6;
}

/* ---- the floor: shows only shadow and reflection ---- */
float floorShadow(vec3 p) {
  float total = 0.0, arrives = 0.0;
  for (int i = 0; i < uLightCount; i++) {
    vec4 a = lamp(i, 0), b = lamp(i, 1), c = lamp(i, 2);
    int kind = int(a.w);
    float w;
    vec3 to = a.xyz - p;
    if (kind == 0) w = max(-b.y, 0.0) / PI;
    else if (kind == 3) {
      vec3 L = normalize(to);
      float area = 4.0 * length(cross(lamp(i, 3).xyz, lamp(i, 4).xyz));
      w = area * max(L.y, 0.0) * max(dot(-L, b.xyz), 0.0) / (PI * dot(to, to) + area);
    } else w = falloff(kind, to, b.xyz, lamp(i, 3).w, lamp(i, 4).w) * max(normalize(to).y, 0.0) / PI;
    w *= luma(c.rgb);
    vec2 r = next2();
    if (w <= 0.0) continue;
    total += w;
    if (lamp(i, 5).y == 0.0) { arrives += w; continue; }
    vec3 l, color;
    float far, pdf, wide;
    aimLamp(i, r, p, l, far, color, pdf, wide);
    arrives += w * (l.y > 0.0 ? luma(passes(p + vec3(0.0, uScale * 1e-5, 0.0), l, far * 0.9999)) : 0.0);
  }
  vec2 r = next2();
  if (uFloorSky > 0.0) {
    float half_ = (12.0 + 68.0 * uFloor.w) * PI / 180.0;
    float up = 1.0 - r.x * (1.0 - cos(half_)), side = sqrt(1.0 - up * up), a = r.y * 2.0 * PI;
    total += uFloorSky;
    arrives += uFloorSky * luma(passes(p + vec3(0.0, uScale * 1e-5, 0.0), vec3(side * cos(a), up, side * sin(a)), FAR));
  }
  return total > 0.0 ? uFloor.y * clamp(1.0 - arrives / total, 0.0, 1.0) : 0.0;
}

/* What lies behind the scene, where a ray through glass leaves it. */
vec4 behind(vec3 o, vec3 d) {
  vec4 c = vec4(0.0);
  if (uHasBackdrop) {
    vec3 p = transpose(mat3(uCamera)) * (o + d * uScale - uCamera[3].xyz);
    vec2 q = p.z < 0.0 ? p.xy / -p.z / uTan * 0.5 + 0.5 : vec2(-1.0);
    if (all(greaterThanEqual(q, vec2(0.0))) && all(lessThanEqual(q, vec2(1.0)))) c = textureLod(uBackdrop, q, 0.0);
    else c = textureLod(uBackdrop, clamp(q, 0.0, 1.0), 0.0);
  }
  return c + uBack * (1.0 - c.a);
}
vec3 bounded(vec3 c) {
  float most = max(c.r, max(c.g, c.b));
  return most > uClamp ? c * (uClamp / most) : c;
}

/* One path: premultiplied light and cover. */
vec4 path(vec3 o, vec3 d, bool first, out vec4 albedo, out vec4 place) {
  vec3 light = vec3(0.0), carried = vec3(1.0);
  float pdf = DELTA, gone = 0.0;
  /* Still what the camera sees, straight or through glass; has been through glass. */
  bool direct = true, entered = false;
  int skipped = 0;
  albedo = vec4(1.0);
  place = vec4(0.0, 0.0, 0.0, 0.0);
  for (int bounce = 0; bounce < uBounces;) {
    Hit hit = nearest(o, d);
    if (!direct) {
      vec3 c;
      float likely;
      if (panel(o, d, hit.t, c, likely)) {
        vec3 add = carried * c * (pdf < 0.0 ? 1.0 : balance(pdf, likely));
        return vec4(light + bounded(add), 1.0);
      }
    }
    if (hit.triangle < 0) {
      if (direct) {
        if (!entered) return vec4(light, 0.0);
        vec4 c = behind(o, d);
        float clear = max(carried.r, max(carried.g, carried.b));
        return vec4(light + carried * c.rgb, max(c.a, 1.0 - clear));
      }
      vec4 s = skyTo(d);
      vec3 add = carried * s.rgb * (pdf < 0.0 ? 1.0 : balance(pdf, s.a));
      light += bounce > 1 ? bounded(add) : min(add, vec3(uClamp * 64.0));
      return vec4(light, 1.0);
    }
    int i = hit.triangle;
    vec4 a = row(uPlaces, i * 3), b = row(uPlaces, i * 3 + 1), c = row(uPlaces, i * 3 + 2);
    int id = int(a.w), flags = int(b.w);
    vec3 e1 = b.xyz - a.xyz, e2 = c.xyz - a.xyz;
    vec3 ng = normalize(cross(e1, e2));
    /* From the triangle, not along the ray: far away that would be less exact. */
    vec3 p = a.xyz + e1 * hit.at.x + e2 * hit.at.y;
    vec4 sa = row(uShade, i * 3), sb = row(uShade, i * 3 + 1), sc = row(uShade, i * 3 + 2);
    float w = 1.0 - hit.at.x - hit.at.y;
    vec2 uv = sa.zw * w + sb.zw * hit.at.x + sc.zw * hit.at.y;
    float cover = opacityOf(id, uv);
    if (cover < 1.0 && next2().x >= cover) {
      o = leave(p, ng, d);
      if (++skipped > 64) return vec4(light, direct && !entered ? 0.0 : 1.0);
      continue;
    }
    vec3 n = octahedron(sa.xy) * w + octahedron(sb.xy) * hit.at.x + octahedron(sc.xy) * hit.at.y;
    n = dot(n, n) > 1e-8 ? normalize(n) : ng;
    bool outside = dot(ng, d) < 0.0;

    vec4 m0 = surface(id, 0), m1 = surface(id, 1), m2 = surface(id, 2), m3 = surface(id, 3), m4 = surface(id, 4);
    vec4 t;
    vec3 color = m0.rgb;
    if (mapped(id, 0, uv, t)) color *= m3.w > 0.0 ? t.rgb + (1.0 - t.a) : t.rgb;
    float metal = m1.x, rough = m1.y;
    if (mapped(id, 2, uv, t)) rough *= t.g;
    if (mapped(id, 3, uv, t)) metal *= t.b;
    vec3 glow = m3.rgb;
    if (mapped(id, 4, uv, t)) glow *= t.rgb;
    if (mapped(id, 1, uv, t)) {
      vec2 d1 = sb.zw - sa.zw, d2 = sc.zw - sa.zw;
      float det = d1.x * d2.y - d1.y * d2.x;
      if (abs(det) > 1e-12) {
        vec3 tu = (e1 * d2.y - e2 * d1.y) / det, tv = (e2 * d1.x - e1 * d2.x) / det;
        tu -= n * dot(n, tu);
        tv -= n * dot(n, tv);
        vec3 k = t.xyz * 2.0 - 1.0;
        k.xy *= vec2(m2.w, m4.x);
        n = normalize(normalize(tu) * k.x + normalize(tv) * k.y + n * k.z);
      }
    }
    if (outside || (flags & ${FLAGS.thin}) != 0)
      light += bounce > 0 ? bounded(carried * glow) : carried * glow;
    if (first && gone == 0.0) {
      gone = 1.0;
      vec3 f0 = mix(vec3(0.04), color, metal);
      albedo = vec4(m2.x * (1.0 - metal) > 0.5 ? vec3(1.0) : max(mix(color, f0, metal) + glow, 0.02), 1.0);
      place = vec4(outside ? n : -n, 1.0 / (1.0 + distance(p, uCamera[3].xyz) / uScale));
    }
    if (m4.y > 0.0) return vec4(light, 1.0);

    float clear = m2.x * (1.0 - metal);
    vec3 side = outside ? ng : -ng;
    vec2 r = next2();
    if (clear > 0.0 && r.x < clear) {
      /* Glass. Lamps shine on it, everything else is found by the path itself. */
      vec3 nn = dot(n, ng) * (outside ? 1.0 : -1.0) < 0.0 ? -n : n;
      if (dot(nn, d) >= -1e-3) nn = side;
      mat3 m = basis(nn);
      vec3 v = -d * m;
      float al = max(rough * rough, 0.0);
      vec3 h = al < 1e-3 ? vec3(0.0, 0.0, 1.0) : seenHalf(v, al, next2());
      bool sheet = (flags & ${FLAGS.thin}) != 0;
      float eta = outside || sheet ? 1.0 / m2.y : m2.y;
      float ct, f = dielectric(max(dot(v, h), 0.0), eta, ct);
      if (sheet) f = 2.0 * f / (1.0 + f);
      if (outside) {
        for (int k = 0; k < uLightCount; k++) {
          if (int(lamp(k, 0).w) == 3) continue;
          vec3 l, lit;
          float far, likely, wide;
          aimLamp(k, next2(), p, l, far, lit, likely, wide);
          vec3 q = l * m;
          if (q.z <= 0.0) continue;
          float wa = min(max(al, 0.002) + wide, 1.0);
          vec3 hh = normalize(v + q);
          float shine = ggxD(hh.z, wa) * smithV(v.z, q.z, wa) * schlick(vec3(0.04), dot(v, hh)).x * q.z;
          if (shine * luma(lit) < 1e-5) continue;
          light += bounded(carried * lit * shine * passes(leave(p, ng, l), l, far * 0.9999));
        }
      }
      vec3 way;
      if (r.y < f) {
        way = reflect(-v, h);
        if (way.z <= 0.0) return vec4(light, 1.0);
        /* A reflection on glass is no longer what lies behind it. */
        direct = false;
        pdf = DELTA;
      } else {
        carried *= sqrt(max(color, 0.0));
        if (sheet) carried *= sqrt(max(color, 0.0));
        way = sheet ? -v : normalize((eta * dot(v, h) - ct) * h - eta * v);
        if (sheet && al >= 1e-3) way = normalize(way + vec3(h.xy, 0.0));
        entered = true;
      }
      d = m * way;
      o = leave(p, ng, d);
      bounce++;
      continue;
    }

    if (!outside) n = -n;
    if (dot(n, d) > -1e-3) n = normalize(n - d * (dot(n, d) + 1e-3) / max(dot(d, d), 1e-6));
    Skin s;
    s.rough = clamp(rough, 0.03, 1.0);
    s.alpha = s.rough * s.rough;
    s.shine = mix(vec3(pow((m2.y - 1.0) / (m2.y + 1.0), 2.0)), color, metal);
    s.diffuse = color * (1.0 - metal);
    s.coat = m1.z;
    s.coatAlpha = max(m1.w * m1.w, 0.001);
    mat3 m = basis(n);
    vec3 v = -d * m;
    v.z = max(v.z, 1e-4);
    Lobes lobes = lobesOf(s, v.z);
    bool shaded = (flags & ${FLAGS.receives}) != 0;

    if (uLightCount > 0) {
      vec2 pick = next2();
      int k = min(int(pick.x * float(uLightCount)), uLightCount - 1);
      vec3 l, lit;
      float far, likely, wide, own;
      aimLamp(k, next2(), p, l, far, lit, likely, wide);
      vec3 q = l * m;
      if (q.z > 0.0 && dot(side, l) > 0.0 && luma(lit) > 0.0) {
        vec3 f;
        if (likely > 0.0) {
          f = weigh(s, lobes, v, q, own);
          f *= balance(likely / float(uLightCount), own) / likely;
        } else {
          Skin soft = widened(s, wide);
          f = weigh(soft, lobesOf(soft, v.z), v, q, own);
        }
        f *= carried * lit * float(uLightCount);
        if (max(f.r, max(f.g, f.b)) > 1e-5) {
          bool casts = shaded && lamp(k, 5).y > 0.0;
          vec3 arrives = casts ? passes(leave(p, ng, l), l, far * 0.9999) : vec3(1.0);
          light += bounce > 0 ? bounded(f * arrives) : f * arrives;
        }
      }
    }
    if (uHasSky) {
      vec3 l = aimSky(next2()), q = l * m;
      if (q.z > 0.0 && dot(side, l) > 0.0) {
        vec4 sky = skyTo(l);
        float own;
        vec3 f = weigh(s, lobes, v, q, own);
        if (sky.a > 0.0) {
          f *= carried * sky.rgb * balance(sky.a, own) / sky.a;
          if (max(f.r, max(f.g, f.b)) > 1e-5) {
            vec3 arrives = passes(leave(p, ng, l), l, FAR);
            light += bounce > 0 ? bounded(f * arrives) : f * arrives;
          }
        }
      }
    }

    vec2 r2 = next2();
    vec3 l;
    if (r.y < lobes.diffuse) {
      vec2 q = disk(r2);
      l = vec3(q, sqrt(max(1.0 - dot(q, q), 0.0)));
    } else {
      vec3 h = seenHalf(v, r.y < lobes.diffuse + lobes.shine ? s.alpha : s.coatAlpha, r2);
      l = reflect(-v, h);
    }
    vec3 f = weigh(s, lobes, v, l, pdf);
    if (pdf <= 0.0) return vec4(light, 1.0);
    carried *= f / pdf;
    d = m * l;
    if (dot(side, d) <= 0.0) return vec4(light, 1.0);
    o = leave(p, ng, d);
    direct = false;
    entered = false;
    bounce++;
    if (bounce > 3) {
      float keep = min(max(carried.r, max(carried.g, carried.b)), 0.95);
      if (next2().x >= keep) break;
      carried /= keep;
    }
  }
  return vec4(light, 1.0);
}

void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  gSeed = mixed(uint(pixel.x), uint(pixel.y));
  gDim = 0u;
  vec2 shift = next2(), l = next2();
  vec2 at = (vec2(pixel) + shift) / uSize * 2.0 - 1.0;
  vec3 to = vec3(at * uTan, -1.0) * uLens.y;
  vec2 q = disk(l) * uLens.x;
  vec3 o = (uCamera * vec4(q, 0.0, 1.0)).xyz;
  vec3 d = normalize(mat3(uCamera) * (to - vec3(q, 0.0)));

  vec4 floor_ = vec4(0.0);
  float below = FAR;
  vec4 albedo, place;
  if (uHasFloor && d.y < 0.0 && o.y > uFloor.x) {
    float t = (uFloor.x - o.y) / d.y;
    vec3 p = o + d * t;
    if (nearest(o, d).t > t) {
      float shadow = uFloor.y > 0.0 ? floorShadow(p) : 0.0;
      vec4 image = vec4(0.0);
      if (uFloor.z > 0.0) {
        vec3 r = vec3(d.x, -d.y, d.z);
        vec2 s = disk(next2()) * uFloor.w * 0.12;
        mat3 m = basis(r);
        r = normalize(r + m[0] * s.x + m[1] * s.y);
        r.y = max(r.y, 1e-4);
        vec4 x, y;
        image = path(p + vec3(0.0, uScale * 1e-5, 0.0), r, false, x, y);
        float k = uFloor.z * mix(0.55, 1.0, pow(1.0 - clamp(-d.y, 0.0, 1.0), 3.0));
        image *= k;
      }
      floor_ = vec4(image.rgb, image.a + shadow * (1.0 - image.a));
      below = t;
    }
  }
  vec4 c = path(o, d, true, albedo, place);
  if (below < FAR) {
    c = floor_ + c * (1.0 - floor_.a);
    albedo = vec4(1.0);
    place = vec4(0.0, 1.0, 0.0, 1.0 / (1.0 + below / uScale));
  }
  if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0);
  float seen = luma(c.rgb) + c.a;
  oLight = c;
  oAlbedo = vec4(albedo.rgb, min(seen * seen, 1e6));
  oPlace = place;
}`;
