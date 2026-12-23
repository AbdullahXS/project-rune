/** The footage and sounds of the stage 2 film, computed: no recording, no licence. */
import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  Mp4OutputFormat,
  Output,
  VideoSample,
  VideoSampleSource,
  WavOutputFormat,
} from "mediabunny";

const COMMON = `#version 300 es
precision highp float;
uniform float time; uniform vec2 size; out vec4 color;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
`;

/** Open water under a low sun: a height field walked along each ray. */
const SEA = `${COMMON}
float waves(vec2 p, int octaves){
  float h=0., a=.62, f=.17, w=0.; vec2 q=p;
  for(int i=0;i<octaves;i++){
    float angle=.35+sin(float(i)*2.4)*.95; vec2 d=vec2(sin(angle),cos(angle));
    float x=dot(q,d)*f+time*sqrt(9.8*f)*.75+noise(q*f*.35+float(i)*7.)*2.2;
    float crest=exp(sin(x)-1.); h+=a*crest; w+=a;
    q-=d*a*crest*cos(x)*.35; a*=.72; f*=1.42;
  }
  return h/w*1.75-.95;
}
vec3 sky(vec3 d, vec3 sun){
  float y=max(d.y,0.); float s=max(dot(d,sun),0.);
  vec3 c=mix(vec3(.98,.50,.26),vec3(.30,.29,.42),smoothstep(0.,.2,y)); c=mix(c,vec3(.05,.09,.19),smoothstep(.1,.6,y));
  float cloud=fbm(vec2(d.x*2.2/(y+.18),4./(y+.18))+time*.03);
  c=mix(c,vec3(.36,.18,.22)+vec3(.9,.35,.12)*pow(s,6.),smoothstep(.5,.78,cloud)*smoothstep(.015,.12,y)*.75);
  return c+vec3(1.,.55,.25)*pow(s,40.)*.55+vec3(1.,.86,.62)*smoothstep(.9994,.9998,s)*5.;
}
void main(){
  vec3 total=vec3(0.);
  for(int s=0;s<2;s++){
    vec2 jitter=s==0?vec2(.25,.25):vec2(-.25,-.25);
    vec2 uv=(gl_FragCoord.xy+jitter-.5*size)/size.y;
    float roll=.012*sin(time*.8); uv=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*uv;
    vec3 eye=vec3(0.,1.75+.13*sin(time*1.1),-time*.7);
    vec3 d=normalize(vec3(uv.x,uv.y-.03+.012*sin(time*.9),1.35)); vec3 sun=normalize(vec3(-.12,.075,1.));
    vec3 c=sky(d,sun);
    if(d.y<.05){
      float t=.6, last=0., hit=-1.;
      for(int i=0;i<150;i++){
        vec3 q=eye+d*t; float gap=q.y-waves(q.xz,7);
        if(gap<.002*t){ hit=mix(last,t,.5); break; }
        last=t; t+=max(gap*.42,.012*t); if(t>260.) break;
      }
      if(hit<0.&&d.y<0.) hit=min(260.,-eye.y/d.y);
      if(hit>0.){
        vec3 q=eye+d*hit; float e=max(.006,.0016*hit); float h=waves(q.xz,15);
        vec3 n=normalize(vec3(h-waves(q.xz+vec2(e,0),15),e,h-waves(q.xz+vec2(0,e),15)));
        n=normalize(mix(n,vec3(0,1,0),smoothstep(20.,240.,hit)*.82));
        float f=.02+.98*pow(1.-max(dot(n,-d),0.),5.); vec3 r=reflect(d,n); r.y=abs(r.y);
        vec3 deep=vec3(.008,.036,.052)+vec3(.02,.13,.14)*smoothstep(-.4,.9,h)*(.35+.65*max(dot(d,sun),0.));
        vec3 water=mix(deep,sky(r,sun),clamp(f,0.,1.));
        water+=vec3(1.,.62,.34)*pow(max(dot(r,sun),0.),320.)*4.;
        c=mix(water,c,smoothstep(60.,260.,hit)*.75);
      }
    }
    total+=c;
  }
  vec3 c=total*.5; c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
  color=vec4(pow(c,vec3(1./2.2))+(hash(gl_FragCoord.xy+time)-.5)/255.,1.);
}`;

/** Ink folding into water, close up. */
const INK = `${COMMON}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*size)/size.y*1.7; float t=time*.16+4.;
  vec2 q=vec2(fbm(p+vec2(0.,t)),fbm(p+vec2(5.2,1.3-t*.7)));
  vec2 r=vec2(fbm(p+3.4*q+vec2(1.7-t*.5,9.2)),fbm(p+3.4*q+vec2(8.3,2.8+t*.6)));
  float d=fbm(p+3.8*r); vec2 e=vec2(.004,0.);
  float gx=fbm(p+e.xy+3.8*r)-d, gy=fbm(p+e.yx+3.8*r)-d;
  float light=clamp(.5+(gx*.8+gy)*42.,0.,1.4);
  float v=smoothstep(.22,.82,d)*(.45+.75*light); v+=pow(clamp(length(q)*.75,0.,1.),6.)*.5;
  color=vec4(vec3(clamp(v,0.,1.))+(hash(gl_FragCoord.xy+time)-.5)/255.,1.);
}`;

async function footage(shader: string, seconds: number, fps: number): Promise<Blob> {
  const [width, height] = [1920, 1080];
  const canvas = new OffscreenCanvas(width, height);
  const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true }) as WebGL2RenderingContext;
  const program = gl.createProgram() as WebGLProgram;
  for (const [type, source] of [
    [
      gl.VERTEX_SHADER,
      "#version 300 es\nvoid main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); gl_Position=vec4(p,0.,1.); }",
    ],
    [gl.FRAGMENT_SHADER, shader],
  ] as const) {
    const s = gl.createShader(type) as WebGLShader;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(String(gl.getShaderInfoLog(s)));
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.uniform2f(gl.getUniformLocation(program, "size"), width, height);
  const time = gl.getUniformLocation(program, "time");
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const source = new VideoSampleSource({ codec: "avc", bitrate: 40_000_000 });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  for (let n = 0; n < seconds * fps; n++) {
    gl.uniform1f(time, n / fps);
    // In tiles, so that a slow chip never blocks the screen for a whole frame.
    gl.enable(gl.SCISSOR_TEST);
    for (let y = 0; y < height; y += 180) {
      gl.scissor(0, y, width, 180);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.flush();
    }
    const sample = new VideoSample(canvas, { timestamp: n / fps, duration: 1 / fps });
    await source.add(sample);
    sample.close();
  }
  await output.finalize();
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return new Blob([target.buffer as ArrayBuffer], { type: "video/mp4" });
}

const RATE = 48000;
const TAU = Math.PI * 2;
type Voice = (t: number, i: number) => [number, number];

/** The same "random" numbers every time. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 2 ** 31 - 1;
  };
}
/** Noise through a low-pass whose corner may move. */
function hiss(seed: number) {
  const next = random(seed);
  let a = 0;
  let b = 0;
  return (corner: number) => {
    const k = 1 - Math.exp((-TAU * corner) / RATE);
    a += k * (next() - a);
    b += k * (a - b);
    return b;
  };
}
const fall = (t: number, length: number) => Math.exp(-t / length);

const VOICES: Record<"bed" | "kick" | "hit" | "rise" | "tick", () => Voice> = {
  // D minor, held low: four slow voices an octave apart in pairs, water moving over them.
  bed() {
    const [l, r] = [hiss(3), hiss(8)];
    const notes = [36.71, 73.42, 110, 146.83, 174.61];
    return (t) => {
      let [a, b] = [0, 0];
      for (const [i, f] of notes.entries()) {
        const swell = 0.6 + 0.4 * Math.sin(TAU * (0.07 + i * 0.023) * t + i * 1.7);
        const level = (0.3 / (1 + i * 0.55)) * swell;
        a += level * Math.sin(TAU * f * 0.9985 * t + i);
        b += level * Math.sin(TAU * f * 1.0015 * t + i * 1.3);
      }
      const wash = 260 + 520 * (0.5 + 0.5 * Math.sin(TAU * 0.23 * t - 1.2)) ** 2;
      return [Math.tanh(a + l(wash) * 1.5) * 0.6, Math.tanh(b + r(wash * 1.1) * 1.5) * 0.6];
    };
  },
  kick() {
    const click = hiss(5);
    let phase = 0;
    return (t) => {
      phase += (43 + 150 * fall(t, 0.028)) / RATE;
      const v = Math.sin(TAU * phase) * fall(t, 0.2) + click(5000) * fall(t, 0.004) * 1.4;
      const out = Math.tanh(v * 1.7) * 0.72 * Math.min(1, (1 - t) * 20);
      return [out, out];
    };
  },
  hit() {
    const [l, r] = [hiss(21), hiss(22)];
    let phase = 0;
    return (t) => {
      phase += (31 + 95 * fall(t, 0.07)) / RATE;
      const low = Math.sin(TAU * phase) * fall(t, 0.85);
      const corner = 180 + 6500 * fall(t, 0.16);
      const air = fall(t, 0.55) * 2.3;
      const end = Math.min(1, (3 - t) * 2);
      return [
        Math.tanh(low * 1.5 + l(corner) * air) * 0.8 * end,
        Math.tanh(low * 1.5 + r(corner) * air) * 0.8 * end,
      ];
    };
  },
  rise() {
    const [l, r] = [hiss(31), hiss(32)];
    let phase = 0;
    return (t) => {
      const u = t / 2;
      phase += (73.42 * 2 ** (u * 2)) / RATE;
      const level = u ** 2.6 * Math.min(1, (2 - t) * 120);
      const corner = 200 * 2 ** (u * 5.2);
      const tone = Math.sin(TAU * phase) * 0.18 + Math.sin(TAU * phase * 1.501) * 0.1;
      const beat = 0.8 + 0.2 * Math.sin(TAU * (4 + 12 * u) * t);
      return [(l(corner) * 1.1 + tone) * level * beat, (r(corner) * 1.1 + tone) * level * beat];
    };
  },
  tick() {
    const next = random(40);
    let [p1, p2] = [0, 0];
    return (t) => {
      const n = next();
      // Differences leave only the bright part.
      const v = (n - 2 * p1 + p2) * 0.2 * fall(t, 0.022);
      p2 = p1;
      p1 = n;
      return [v * 0.8, v];
    };
  },
};

async function wav(name: keyof typeof VOICES, seconds: number): Promise<Blob> {
  const voice = VOICES[name]();
  const frames = Math.round(seconds * RATE);
  const data = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    const [l, r] = voice(i / RATE, i);
    data[i] = l;
    data[frames + i] = r;
  }
  const target = new BufferTarget();
  const output = new Output({ format: new WavOutputFormat(), target });
  const source = new AudioSampleSource({ codec: "pcm-s16" });
  output.addAudioTrack(source);
  await output.start();
  const sample = new AudioSample({
    data,
    format: "f32-planar",
    numberOfChannels: 2,
    sampleRate: RATE,
    timestamp: 0,
  });
  await source.add(sample);
  sample.close();
  await output.finalize();
  return new Blob([target.buffer as ArrayBuffer], { type: "audio/wav" });
}

export const makeSea = (seconds: number, fps: number) => footage(SEA, seconds, fps);
export const makeInk = (seconds: number, fps: number) => footage(INK, seconds, fps);
export const makeSound = wav;
