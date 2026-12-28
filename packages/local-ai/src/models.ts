/**
 * The models Rune can use. None comes with Rune: a person chooses to have one, and can remove it.
 * Only models whose authors allow commercial use and passing on of the weights are listed. The hash
 * decides whether a file is used at all, wherever it came from.
 */
export type Task = "background" | "people" | "pick" | "enlarge" | "speech";

export interface ModelFile {
  /** Name in the release and on the person's disk. */
  name: string;
  bytes: number;
  sha256: string;
  /** Where the file itself was taken from; `scripts/models/fetch.mjs` reads it. */
  origin: string;
}

export interface Model {
  id: string;
  name: string;
  /** One short line for the list. */
  about: string;
  tasks: readonly Task[];
  files: readonly ModelFile[];
  licence: "MIT" | "Apache-2.0" | "BSD-3-Clause";
  /** Who made it, as the licences ask to be said. */
  credit: string;
  /** Page on which the licence of the weights can be checked. */
  source: string;
  /** Where it runs best. A `gpu` model still runs on the processor, slowly. */
  best: "gpu" | "cpu";
}

const HF = "https://huggingface.co/";

export const MODELS = [
  {
    id: "people",
    name: "People",
    about: "Portraits, with hair",
    tasks: ["people"],
    files: [
      {
        name: "modnet.onnx",
        bytes: 25888640,
        sha256: "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9",
        origin: `${HF}Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx`,
      },
    ],
    licence: "Apache-2.0",
    credit: "MODNet by Zhanghan Ke and others",
    source: "https://github.com/ZHKKKe/MODNet#license",
    best: "gpu",
  },
  {
    id: "anything",
    name: "Anything",
    about: "Things, animals and people. For computers with a graphics chip",
    tasks: ["background"],
    files: [
      {
        name: "birefnet-lite-fp16.onnx",
        bytes: 114538221,
        sha256: "d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402",
        origin: `${HF}onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model_fp16.onnx`,
      },
    ],
    licence: "MIT",
    credit: "BiRefNet by Peng Zheng and others",
    source: "https://github.com/ZhengPeng7/BiRefNet#commercial-use-of-the-released-weights",
    best: "gpu",
  },
  {
    id: "click",
    name: "Select by clicking",
    about: "The thing under the pointer",
    tasks: ["pick"],
    files: [
      {
        name: "slimsam-encoder-q8.onnx",
        bytes: 8882165,
        sha256: "cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971",
        origin: `${HF}Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx/vision_encoder_quantized.onnx`,
      },
      {
        name: "slimsam-decoder-q8.onnx",
        bytes: 4903810,
        sha256: "cb90b279f549d2cab7fd6e20c38522438c65d84bdcca3d2a764cff7d857fdce2",
        origin: `${HF}Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx/prompt_encoder_mask_decoder_quantized.onnx`,
      },
    ],
    licence: "Apache-2.0",
    credit: "SlimSAM by Zigeng Chen and others, after Segment Anything by Meta",
    source: "https://github.com/czg1225/SlimSAM/blob/master/LICENSE",
    best: "cpu",
  },
  {
    id: "enlarge",
    name: "Enlarge",
    about: "Photos and drawings, 2× and 4×",
    tasks: ["enlarge"],
    files: [
      {
        name: "realesr-general-x4v3.onnx",
        bytes: 4858960,
        sha256: "2bb69099514381c8888568948a2437eead3f2c53da9d577a0777507c478b2b99",
        // Made from this file by scripts/models/realesr-to-onnx.py.
        origin:
          "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth",
      },
    ],
    licence: "BSD-3-Clause",
    credit: "Real-ESRGAN by Xintao Wang and others",
    source: "https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE",
    best: "gpu",
  },
  {
    id: "speech",
    name: "Speech",
    about: "Subtitles in 18 languages",
    tasks: ["speech"],
    files: [
      {
        name: "whisper-base-encoder-q8.onnx",
        bytes: 23159167,
        sha256: "2714484ebe1bae7c1646e8eadb768bb9d415cf11763466d21f23039a29c62e6f",
        origin: `${HF}onnx-community/whisper-base_timestamped/resolve/608c49e61301901684bc36cac8f74b95ff6b5a8e/onnx/encoder_model_quantized.onnx`,
      },
      {
        name: "whisper-base-decoder-q8.onnx",
        bytes: 53712708,
        sha256: "cf9a8d5bcddc0917a0078135b484cedcaf44f28909cd91910abd29dced9171db",
        origin: `${HF}onnx-community/whisper-base_timestamped/resolve/608c49e61301901684bc36cac8f74b95ff6b5a8e/onnx/decoder_model_merged_quantized.onnx`,
      },
      {
        name: "whisper-vocabulary.json",
        bytes: 1036584,
        sha256: "50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a",
        origin: `${HF}onnx-community/whisper-base/resolve/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c/vocab.json`,
      },
      {
        name: "silero-vad.onnx",
        bytes: 2243022,
        sha256: "a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808",
        origin: `${HF}onnx-community/silero-vad/resolve/e71cae966052b992a7eca6b17738916ce0eca4ec/onnx/model.onnx`,
      },
    ],
    licence: "MIT",
    credit: "Whisper by OpenAI, Silero VAD by Silero Team",
    source: "https://github.com/openai/whisper#license",
    best: "cpu",
  },
] as const satisfies readonly Model[];

export type ModelId = (typeof MODELS)[number]["id"];
export const modelById = (id: ModelId): Model => MODELS.find((m) => m.id === id) as Model;
export const sizeOf = (model: Model): number => model.files.reduce((n, f) => n + f.bytes, 0);
export const modelFile = (sha256: string): ModelFile | undefined =>
  (MODELS as readonly Model[]).flatMap((m) => m.files).find((f) => f.sha256 === sha256);
