import type { ParticlesProps } from "@rune/document";
import {
  type EmitterPoints,
  numberAt,
  PARTICLE_STRIDE,
  type ParticleField,
  particlesAt,
} from "@rune/motion";

/** Seconds of movement short enough to stand for the speed of every particle. */
const INSTANT = 1 / 1000;
const probes = new WeakMap<ParticlesProps, ParticlesProps>();

/**
 * Layer pixels per second of the fastest particle alive at the field's time, so motion blur can
 * take as many moments as it needs. A particle's streak is its speed times a length of time.
 */
export function topSpeed(field: ParticleField, points?: EmitterPoints): number {
  let props = probes.get(field.props);
  if (!props) {
    props = { ...field.props, look: { kind: "streak", length: INSTANT } };
    probes.set(field.props, props);
  }
  const { count, data } = particlesAt({ ...field, props }, points);
  if (count === 0) return 0;
  let fastest = 0;
  let largest = 0;
  for (let i = 0; i < count * PARTICLE_STRIDE; i += PARTICLE_STRIDE) {
    largest = Math.max(largest, data[i + 2] as number);
    fastest = Math.max(fastest, Math.hypot(data[i + 8] as number, data[i + 9] as number));
  }
  let speed = fastest / INSTANT;
  const { turbulence, spin, look } = field.props;
  if (turbulence) {
    const flow = turbulence.speed + speed / turbulence.scale;
    speed += numberAt(turbulence.amount, field.time) * flow * 1.5;
  }
  // The corners of a turning shape move too.
  if (spin && look.kind !== "circle" && look.kind !== "liquid" && look.kind !== "streak") {
    const fastestTurn = Math.max(Math.abs(spin[0]), Math.abs(spin[1]));
    speed += ((fastestTurn * Math.PI) / 180) * largest * 0.7;
  }
  return speed;
}
