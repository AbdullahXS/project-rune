/**
 * The lighting added to three's physical material. Every light is data in one texture and every
 * shadow map a tile of one depth atlas, so neither their number nor texture units ever changes a
 * program. Shading is worked out from the whole source (exact areas for panels), only visibility
 * from this render's point of it: highlights are surfaces at any sample count.
 */

/** Shadow lookups, shared by materials and the floor. */
export const SHADOWS = `
uniform highp sampler2D uSceneData;
uniform highp sampler2D uShadowAtlas;
uniform int uLightCount;
uniform int uTileRow;
uniform float uTurn;
/* Half the angle one of the frame's renders stands for. */
uniform float uSpread;

vec4 sceneData(int x, int y) { return texelFetch(uSceneData, ivec2(x, y), 0); }

vec2 vogel(int i, int n, float turn) {
  float r = sqrt((float(i) + 0.5) / float(n));
  float a = float(i) * 2.399963 + turn;
  return r * vec2(cos(a), sin(a));
}

/* Where P falls in a tile: across, down, and how far from the light. */
vec3 inTile(mat4 M, vec3 P, bool persp, float near, float far) {
  vec4 c = M * vec4(P, 1.0);
  vec3 q = c.xyz / c.w * 0.5 + 0.5;
  return vec3(q.xy, persp ? c.w : mix(near, far, q.z));
}

/*
 * How much of a source reaches P: 0 to 1. A map reaches as far as the things that cast into it, the
 * ground they stand on lies behind that: it is shaded too, and an empty place in the map (depth 1)
 * hides nothing from it. size is the part of the source this render stands for
 * (a radius, or the tangent of an angle).
 */
float shadowTile(int tile, vec3 P, vec3 N, float size) {
  int row = uTileRow + tile;
  mat4 M = mat4(sceneData(0, row), sceneData(1, row), sceneData(2, row), sceneData(3, row));
  vec4 rect = sceneData(4, row);
  vec4 range = sceneData(5, row);
  float near = range.x, far = range.y, span = range.z, res = range.w;
  bool persp = rect.w > 0.5;
  vec4 c = M * vec4(P, 1.0);
  if (persp && c.w <= 0.0) return 1.0;
  float texel = span * (persp ? c.w : 1.0) / res;
  vec3 lifted = P + N * texel * 1.5;
  vec3 q = inTile(M, lifted, persp, near, far);
  if (any(lessThan(q.xy, vec2(0.0))) || any(greaterThan(q.xy, vec2(1.0)))) return 1.0;
  float d = q.z;
  float world = span * (persp ? d : 1.0);
  // How the surface's own distance changes across the map, so wide filters do not shade itself.
  vec3 T = normalize(cross(N, abs(N.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 one = inTile(M, lifted + T * texel * 4.0, persp, near, far) - q;
  vec3 two = inTile(M, lifted + cross(N, T) * texel * 4.0, persp, near, far) - q;
  float det = one.x * two.y - one.y * two.x;
  vec2 lean = abs(det) > 1e-12
    ? vec2(one.z * two.y - two.z * one.y, two.z * one.x - one.z * two.x) / det
    : vec2(0.0);
  lean = clamp(lean, -4.0 * world, 4.0 * world);
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn)
    * 6.2831853;
  float bias = texel * 1.5;
  float low = 1.5 / res;
  float search = clamp(size * (persp ? (d - near) / d : (d - near)) / world, low, 0.1);
  float blockers = 0.0, found = 0.0;
  for (int i = 0; i < 8; i++) {
    vec2 at = clamp(q.xy + vogel(i, 8, turn) * search, 0.5 / res, 1.0 - 0.5 / res);
    float z = textureLod(uShadowAtlas, rect.xy + at * rect.z, 0.0).r;
    float b = persp ? near * far / (far - z * (far - near)) : mix(near, far, z);
    if (z < 1.0 && b < d + dot(at - q.xy, lean) - bias) { blockers += b; found += 1.0; }
  }
  if (found == 0.0) return 1.0;
  float blocker = blockers / found;
  float penumbra = persp ? size * (d - blocker) / max(blocker, 1e-3) : size * (d - blocker);
  float radius = clamp(penumbra / world, 0.8 / res, 0.1);
  float lit = 0.0;
  for (int i = 0; i < 16; i++) {
    vec2 at = clamp(q.xy + vogel(i, 16, turn + 1.0) * radius, 0.5 / res, 1.0 - 0.5 / res);
    float z = textureLod(uShadowAtlas, rect.xy + at * rect.z, 0.0).r;
    float b = persp ? near * far / (far - z * (far - near)) : mix(near, far, z);
    lit += z < 1.0 ? step(d + dot(at - q.xy, lean) - bias, b) : 1.0;
  }
  return lit / 16.0;
}

int cubeFace(vec3 v) {
  vec3 a = abs(v);
  if (a.x >= a.y && a.x >= a.z) return v.x > 0.0 ? 0 : 1;
  if (a.y >= a.z) return v.y > 0.0 ? 2 : 3;
  return v.z > 0.0 ? 4 : 5;
}

/* The shadow of light i at P. */
float lightShadow(int i, vec3 P, vec3 N) {
  vec4 a = sceneData(0, i), b = sceneData(1, i), c = sceneData(2, i);
  int count = int(c.w);
  if (count == 0) return 1.0;
  int kind = int(a.w);
  vec3 source = sceneData(6, i).xyz;
  float size = sceneData(5, i).x * uSpread;
  int tile = int(b.w);
  if (count == 6) tile += cubeFace(P - source);
  return shadowTile(tile, P, N, size);
}

float pointFalloff(int kind, vec3 toLight, vec3 axis, float cosOuter, float cosInner) {
  float d = max(length(toLight), 10.0);
  float k = 1000.0 / d;
  k *= k;
  if (kind == 2) k *= smoothstep(cosOuter, cosInner, dot(-toLight / max(length(toLight), 1e-4), axis));
  return k;
}
`;

const PARS = `
uniform sampler2D uLtc1;
uniform sampler2D uLtc2;
uniform mat4 uCameraWorld;
/* Contact shading: a direction of the dome, and its tile (-1: off). */
uniform vec4 uDome;
/* Height of the floor, and how far above it things still feel it (0: no floor). */
uniform vec2 uFloor;
${SHADOWS}

mat3 ltcMatrix(vec4 t) { return mat3(vec3(t.x, 0.0, t.y), vec3(0.0, 1.0, 0.0), vec3(t.z, 0.0, t.w)); }

void panelLight(vec3 corners[4], vec3 color, vec3 P, vec3 N, vec3 V, vec3 Ncc,
                const in PhysicalMaterial material, inout ReflectedLight reflected) {
  vec2 uv = LTC_Uv(N, V, material.roughness);
  vec4 t2 = textureLod(uLtc2, uv, 0.0);
  vec3 fresnel = material.specularColorBlended * t2.x
    + (material.specularF90 - material.specularColorBlended) * t2.y;
  reflected.directSpecular += color * fresnel
    * LTC_Evaluate(N, V, P, ltcMatrix(textureLod(uLtc1, uv, 0.0)), corners);
  reflected.directDiffuse += color * material.diffuseContribution
    * LTC_Evaluate(N, V, P, mat3(1.0), corners);
  #ifdef USE_CLEARCOAT
    vec2 cc = LTC_Uv(Ncc, V, material.clearcoatRoughness);
    vec4 k2 = textureLod(uLtc2, cc, 0.0);
    clearcoatSpecularDirect += color
      * (material.clearcoatF0 * k2.x + (material.clearcoatF90 - material.clearcoatF0) * k2.y)
      * LTC_Evaluate(Ncc, V, P, ltcMatrix(textureLod(uLtc1, cc, 0.0)), corners);
  #endif
}
`;

const LIGHTING = `
{
  vec3 P = (uCameraWorld * vec4(geometryPosition, 1.0)).xyz;
  vec3 Nw = normalize(mat3(uCameraWorld) * geometryNormal);
  if (uDome.w >= 0.0) {
    // One direction of the dome per render: exact where nothing is in the way, whatever the count.
    float facing = max(dot(Nw, uDome.xyz), 0.0);
    if (facing > 0.0) {
      // The direction stands for its share of the whole dome: a cone this wide.
      float open = receiveShadow ? shadowTile(int(uDome.w), P, Nw, min(2.0 * uSpread, 0.5)) : 1.0;
      // A floor darkens only what is close to it: further up it bounces back as much as it hides.
      if (uFloor.y > 0.0 && uDome.y < 0.0 && P.y > uFloor.x + 0.5)
        open *= smoothstep(0.0, uFloor.y, (P.y - uFloor.x) / -uDome.y);
      float occlusion = 1.0 - 4.0 * facing * (1.0 - open);
      irradiance *= occlusion;
      radiance *= mix(1.0, occlusion, material.roughness);
    }
  }
  float energy = material.dfg.x + material.dfg.y;
  material.multiScatteringCompensation =
    1.0 + material.specularColorBlended * (1.0 / energy - 1.0);
  for (int i = 0; i < uLightCount; i++) {
    vec4 a = sceneData(0, i), b = sceneData(1, i), c = sceneData(2, i);
    int kind = int(a.w);
    float visible = receiveShadow ? lightShadow(i, P, Nw) : 1.0;
    if (visible <= 0.0) continue;
    vec3 color = c.rgb * visible;
    vec3 position = (viewMatrix * vec4(a.xyz, 1.0)).xyz;
    if (kind == 3) {
      vec3 hw = mat3(viewMatrix) * sceneData(3, i).xyz;
      vec3 hh = mat3(viewMatrix) * sceneData(4, i).xyz;
      vec3 corners[4];
      corners[0] = position + hw - hh;
      corners[1] = position - hw - hh;
      corners[2] = position - hw + hh;
      corners[3] = position + hw + hh;
      panelLight(corners, color, geometryPosition, geometryNormal, geometryViewDir,
        geometryClearcoatNormal, material, reflectedLight);
      continue;
    }
    vec3 axis = mat3(viewMatrix) * b.xyz;
    float size = sceneData(5, i).x;
    IncidentLight incident;
    float wide;
    if (kind == 0) {
      incident.direction = -axis;
      incident.color = color;
      wide = size * 0.5;
    } else {
      vec3 to = position - geometryPosition;
      incident.direction = normalize(to);
      incident.color =
        color * pointFalloff(kind, to, axis, sceneData(3, i).w, sceneData(4, i).w);
      wide = size / (2.0 * max(length(to), 1.0));
    }
    // A source with a size is never reflected as a point.
    PhysicalMaterial seen = material;
    seen.roughness = sqrt(min(material.roughness * material.roughness + wide, 1.0));
    #ifdef USE_CLEARCOAT
      seen.clearcoatRoughness =
        sqrt(min(material.clearcoatRoughness * material.clearcoatRoughness + wide, 1.0));
    #endif
    RE_Direct(incident, geometryPosition, geometryNormal, geometryViewDir,
      geometryClearcoatNormal, seen, reflectedLight);
  }
}
`;

/** A picture or composition on a surface shows the material's own colour where it is see-through. */
const MAP = `
#ifdef USE_MAP
  vec4 label = texture2D(map, vMapUv);
  diffuseColor.rgb *= label.rgb + (1.0 - label.a);
#endif
`;

const GLASS_PARS = `
uniform sampler2D uBehind;
/* 1 / distance of what uBehind shows. */
uniform sampler2D uNearness;
uniform mat4 uProjection;
uniform float uTransmission;
uniform float uIor;
uniform float uThickness;
uniform float uCoverage;
/* This render's point of the cone a rough surface scatters into. */
uniform vec2 uScatter;
/* How much of that cone one render has to blur over by itself. */
uniform float uBlur;
bool inFront(vec2 uv, vec2 size) {
  // Of the four points that are mixed there, none may be.
  ivec2 p = ivec2(floor(clamp(uv, 0.0, 1.0) * size - 0.5)), last = ivec2(size) - 1;
  float near = 0.0;
  for (int i = 0; i < 4; i++) {
    near = max(near, texelFetch(uNearness, clamp(p + ivec2(i & 1, i >> 1), ivec2(0), last), 0).r);
  }
  return near * vViewPosition.z > 1.002;
}
`;

const GLASS = `
{
  vec3 ray = refract(-geometryViewDir, geometryNormal, 1.0 / uIor) * uThickness;
  vec4 exit = uProjection * vec4(geometryPosition + ray, 1.0);
  vec2 size = vec2(textureSize(uBehind, 0));
  float spread = material.roughness * material.roughness * clamp(uIor * 2.0 - 2.0, 0.0, 1.0);
  if (material.roughness < 0.05) spread = 0.0;
  vec2 uv = exit.xy / exit.w * 0.5 + 0.5 + uScatter * spread * 0.16 * vec2(size.y / size.x, 1.0);
  // What stands in front of the glass is in that picture too, but cannot be seen through it:
  // the closest point beside it takes its place.
  if (inFront(uv, size)) {
    vec2 beside = gl_FragCoord.xy / size;
    for (int i = 0; i < 48; i++) {
      float a = float(i) * 2.399963;
      vec2 q = uv + vec2(cos(a) * size.y / size.x, sin(a)) * 0.0018 * float(i + 1);
      if (!inFront(q, size)) { beside = q; break; }
    }
    uv = beside;
  }
  float lod = log2(max(spread * size.y * 0.32 * uBlur, 1.0));
  vec4 through = textureLod(uBehind, uv, lod);
  through.rgb = max(through.rgb, 0.0);
  vec3 F = EnvironmentBRDF(geometryNormal, geometryViewDir, material.specularColor,
    material.specularF90, material.roughness);
  vec3 tint = (1.0 - F) * diffuseColor.rgb;
  float t = uTransmission * (1.0 - metalnessFactor);
  vec3 rgb = outgoingLight - totalDiffuse * t + through.rgb * tint * t;
  float alpha = 1.0 - t * (1.0 - through.a) * clamp(dot(tint, vec3(1.0 / 3.0)), 0.0, 1.0);
  // Light added over see-through pixels needs cover, or the composite would cut it off.
  alpha = max(alpha, clamp(max(rgb.r, max(rgb.g, rgb.b)), 0.0, 1.0));
  vec4 here = texelFetch(uBehind, ivec2(gl_FragCoord.xy), 0);
  gl_FragColor = mix(here, vec4(rgb, alpha), uCoverage);
}
`;

function replace(source: string, chunk: string, by: string): string {
  if (!source.includes(chunk)) throw new Error(`three's shader has no ${chunk}`);
  return source.replace(chunk, by);
}

export function patchFragment(fragment: string, options: { glass: boolean; label: boolean }) {
  let out = replace(
    fragment,
    "#include <lights_physical_pars_fragment>",
    `#include <lights_physical_pars_fragment>\n${PARS}${options.glass ? GLASS_PARS : ""}`,
  );
  out = replace(
    out,
    "#include <lights_fragment_end>",
    `${LIGHTING}\n#include <lights_fragment_end>`,
  );
  if (options.label) out = replace(out, "#include <map_fragment>", MAP);
  if (options.glass) out = replace(out, "#include <opaque_fragment>", GLASS);
  return out;
}
