// Speech to text on the device itself (OpenAI Whisper, run with transformers.js). The sound never leaves the phone:
// only the model is fetched, once, and then kept for offline use.
import { env, pipeline } from '../vendor/stt/transformers.js';
const at = f => new URL('../vendor/stt/' + f, import.meta.url).href;
env.allowLocalModels = false; env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = { mjs: at('ort-wasm-simd-threaded.mjs'), wasm: at('ort-wasm-simd-threaded.wasm') };
env.backends.onnx.wasm.numThreads = 1; env.backends.onnx.wasm.proxy = false;
let ready;
const load = () => ready ??= pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
  device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
  progress_callback: p => p.status === 'progress_total' && postMessage({ progress: p.progress }),
}).catch(e => { ready = null; throw e; });
onmessage = async ({ data }) => {
  try {
    const asr = await load(); if (!data.audio) return postMessage({ done: true });
    const r = await asr(data.audio, { language: data.lang || undefined, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
    postMessage({ done: true, text: (Array.isArray(r) ? r.map(x => x.text).join(' ') : r.text).trim() });
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};
