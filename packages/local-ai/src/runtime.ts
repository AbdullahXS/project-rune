/**
 * Runs one model at a time, on the graphics chip where that works, otherwise on the processor.
 * Lives in a worker. The runtime itself is loaded with the first model.
 */
import type * as Ort from "onnxruntime-web";
import { LocalAiError, reasonOf } from "./errors.ts";

export type Device = "gpu" | "cpu";
export interface Tensor {
  type: "float32" | "int64" | "bool";
  data: Float32Array | BigInt64Array | Uint8Array;
  dims: readonly number[];
}
/** What the tools need of a model; tests put a function in its place. */
export interface Net {
  readonly inputs: readonly string[];
  /** The outputs asked for, or all of them. */
  run(feeds: Record<string, Tensor>, outputs?: readonly string[]): Promise<Record<string, Tensor>>;
}
export interface LoadedNet extends Net {
  readonly device: Device;
  release(): Promise<void>;
}

export const floats = (data: Float32Array, dims: readonly number[]): Tensor => ({
  type: "float32",
  data,
  dims,
});
export const longs = (values: readonly number[], dims: readonly number[]): Tensor => ({
  type: "int64",
  data: BigInt64Array.from(values, BigInt),
  dims,
});

export interface RuntimeOptions {
  /** Loads the runtime; injected, so that this file costs nothing and runs in tests. */
  ort(): Promise<typeof Ort>;
  /** Threads the processor may use; more than one needs an isolated page. */
  threads?: number;
}

/** A real graphics chip; a software one is slower than the processor path. */
export async function hasGpu(): Promise<boolean> {
  try {
    const { gpu } = navigator as unknown as {
      gpu?: {
        requestAdapter(o: object): Promise<{
          isFallbackAdapter?: boolean;
          info?: { isFallbackAdapter?: boolean };
        } | null>;
      };
    };
    const adapter = await gpu?.requestAdapter({ powerPreference: "high-performance" });
    return Boolean(adapter && !adapter.isFallbackAdapter && !adapter.info?.isFallbackAdapter);
  } catch {
    return false;
  }
}

export async function openNet(
  options: RuntimeOptions,
  bytes: Uint8Array,
  device: Device,
): Promise<LoadedNet> {
  const ort = await options.ort();
  ort.env.logLevel = "error";
  ort.env.wasm.numThreads = Math.max(1, options.threads ?? 1);
  let session: Ort.InferenceSession;
  try {
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: [device === "gpu" ? "webgpu" : "wasm"],
      graphOptimizationLevel: "all",
      // The arena keeps what it once took; a tool runs once, and memory is what is short.
      enableCpuMemArena: false,
      enableMemPattern: false,
    });
  } catch (error) {
    throw new LocalAiError(reasonOf(error), error instanceof Error ? error.message : String(error));
  }
  return {
    device,
    inputs: session.inputNames,
    async run(feeds, outputs) {
      const given: Record<string, Ort.Tensor> = {};
      for (const [name, t] of Object.entries(feeds)) {
        given[name] = new ort.Tensor(t.type, t.data as never, t.dims);
      }
      const results = await session.run(given, outputs ?? session.outputNames);
      const back: Record<string, Tensor> = {};
      for (const [name, t] of Object.entries(results)) {
        back[name] = {
          type: t.type as Tensor["type"],
          data: (await t.getData(true)) as Tensor["data"],
          dims: t.dims,
        };
        t.dispose();
      }
      return back;
    },
    release: () => session.release(),
  };
}

/** Graphics drivers can answer with nonsense instead of an error. */
export function sane(data: ArrayLike<number>): boolean {
  const step = Math.max(1, Math.floor(data.length / 4096));
  for (let i = 0; i < data.length; i += step) if (!Number.isFinite(data[i])) return false;
  return data.length > 0;
}
