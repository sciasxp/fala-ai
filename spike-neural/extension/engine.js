// Spike neural, motor: roda numa página da extensão (iframe dentro da página lida). Mede WebGPU/WASM, baixa o
// Kokoro do Hugging Face para o Cache Storage da extensão, fonemiza com espeak-ng (WASM), sintetiza frase a frase
// e toca no próprio iframe ou, se o áudio estiver bloqueado aqui, manda o PCM para tocar na página.
import * as ort from './vendor/ort/ort.webgpu.bundle.min.mjs';
import { initialize, setVoice, getPhonemes } from './vendor/espeak/dist/espeak.mjs';

const HF = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29/';
const SR = 24000;
const MAX_AUDIO_S = 240; // critério do spike: 4 min de leitura
const AHEAD_S = 15; // quanto o motor pode sintetizar à frente da reprodução
const VOICES = { pt: ['pt-br', 'pf_dora'], es: ['es', 'ef_dora'], en: ['en-us', 'af_heart'] };

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { download: {}, cached: {}, errors: [], steps: [] };
const step = (name) => { report.steps.push(`${name} @${Math.round(performance.now())}ms`); status(name); post(); };
const post = () => parent.postMessage({ type: 'report', data: report }, '*');
function status(text, detail) {
  $('status').textContent = text;
  if (detail !== undefined) $('detalhe').textContent = detail;
}

// O JSON aparece sempre no painel (selecionado, para ⌘C); a área de transferência é só um extra, porque no
// Zigzag a promessa do clipboard pode nunca terminar.
$('copiar').onclick = () => {
  const json = JSON.stringify(report);
  const box = $('detalhe');
  box.textContent = json;
  getSelection().selectAllChildren(box);
  Promise.race([navigator.clipboard.writeText(json), sleep(1500).then(() => { throw new Error('tempo'); })])
    .then(() => { $('copiar').textContent = 'Copiado'; })
    .catch(() => { $('copiar').textContent = 'Use ⌘C'; });
};

let stopped = false;
let ctx = null;
$('parar').onclick = () => {
  stopped = true;
  void ctx?.close();
  status('Parado.');
  parent.postMessage({ type: 'stop' }, '*');
};

async function getAsset(path, label) {
  const url = HF + path;
  let cache = null;
  try {
    cache = await caches.open('kokoro-spike-v1');
  } catch (e) {
    report.cacheError = String(e);
  }
  const hit = cache && (await cache.match(url));
  if (hit) {
    report.cached[path] = true;
    step(`lendo ${label} do cache`);
    return new Uint8Array(await hit.arrayBuffer());
  }
  const t0 = performance.now();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0;
  const counted = res.body.pipeThrough(new TransformStream({
    transform(chunk, ctl) {
      got += chunk.length;
      if (total) status(`Baixando ${label}: ${Math.round((got / total) * 100)}%`);
      ctl.enqueue(chunk);
    },
  }));
  // O download vai direto para o cache e só depois é lido uma vez: o modelo fp32 tem 310 MB e não pode existir
  // duas vezes na memória.
  let bytes;
  try {
    if (!cache) throw new Error('sem Cache Storage');
    await cache.put(url, new Response(counted));
    bytes = new Uint8Array(await (await cache.match(url)).arrayBuffer());
  } catch (e) {
    if (cache) report.cacheError = String(e);
    bytes = new Uint8Array(await new Response(counted).arrayBuffer());
  }
  report.download[path] = { mb: +(bytes.length / 2 ** 20).toFixed(1), ms: Math.round(performance.now() - t0) };
  return bytes;
}

async function probe() {
  report.crossOriginIsolated = self.crossOriginIsolated;
  report.sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  report.cores = navigator.hardwareConcurrency;
  report.gpu = typeof navigator.gpu !== 'undefined';
  try {
    const a = report.gpu ? await navigator.gpu.requestAdapter() : null;
    report.adapter = a ? (a.info?.vendor || a.info?.architecture || 'sim') : null;
    report.shaderF16 = a ? a.features.has('shader-f16') : null;
  } catch (e) {
    report.adapter = `erro: ${e}`;
  }
  ctx = new AudioContext();
  await Promise.race([ctx.resume(), sleep(500)]);
  await sleep(200);
  report.iframeAudioState = ctx.state;
}

const WASM_PATHS = new URL('./vendor/ort/', import.meta.url).href;

/** WebGPU: uma sessão no próprio iframe; as frases vão uma por vez. */
async function webgpuRunner() {
  const bytes = await getAsset('onnx/model.onnx', 'modelo (webgpu)');
  ort.env.wasm.wasmPaths = WASM_PATHS;
  // No Zigzag a criação da sessão WebGPU ficou parada: mostra o tempo e desiste em 90 s, caindo no pool WASM.
  const t0 = performance.now();
  const tick = setInterval(() => status(`Carregando o modelo (webgpu)… ${Math.round((performance.now() - t0) / 1000)} s`), 1000);
  let session;
  try {
    session = await Promise.race([
      ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] }),
      sleep(90_000).then(() => { throw new Error('sessão WebGPU não ficou pronta em 90 s'); }),
    ]);
  } finally {
    clearInterval(tick);
    report.webgpuSessionMs = Math.round(performance.now() - t0);
  }
  const idsName = session.inputNames.find((n) => /input_ids|tokens/.test(n));
  report.inputs = session.inputNames;
  report.outputs = session.outputNames;
  return {
    kind: 'webgpu',
    size: 1,
    async run(ids, style) {
      const out = await session.run({
        [idsName]: new ort.Tensor('int64', ids, [1, ids.length]),
        style: new ort.Tensor('float32', style, [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
      });
      const durOut = session.outputNames[1] ? out[session.outputNames[1]].data : null;
      return { audio: out[session.outputNames[0]].data, dur: durOut ? Float64Array.from(durOut, Number) : null };
    },
  };
}

/** WASM sem threads: um pool de workers, cada um com a sua sessão, sintetizando frases diferentes em paralelo. */
async function wasmPoolRunner() {
  const bytes = await getAsset('onnx/model_quantized.onnx', 'modelo (wasm)');
  const size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
  status(`Carregando o modelo em ${size} workers (wasm)…`);
  const workers = await Promise.all(Array.from({ length: size }, () => new Promise((res, rej) => {
    const w = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        report.inputs = data.inputs;
        report.outputs = data.outputs;
        res(w);
      } else rej(new Error(data.error));
    };
    w.onerror = (e) => rej(new Error(`worker: ${e.message}`));
    w.postMessage({ type: 'init', wasmPaths: WASM_PATHS, model: bytes.slice() });
  })));
  const idle = [...workers];
  const waiting = [];
  const pending = new Map();
  let nextId = 0;
  for (const w of workers) {
    w.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      pending.delete(data.id);
      if (data.type === 'done') p.resolve({ audio: data.audio, dur: data.dur });
      else p.reject(new Error(data.error));
      const job = waiting.shift();
      if (job) job(w);
      else idle.push(w);
    };
  }
  return {
    kind: `wasm × ${size} workers`,
    size,
    run(ids, style) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        const send = (w) => {
          pending.set(id, { resolve, reject });
          w.postMessage({ type: 'run', id, ids, style }, [ids.buffer]);
        };
        const w = idle.shift();
        if (w) send(w);
        else waiting.push(send);
      });
    },
  };
}

async function createRunner() {
  const t0 = performance.now();
  // A sessão WebGPU travou por mais de 5 min no Zigzag (0.0.1); o spike segue só com o pool WASM.
  const tries = [wasmPoolRunner];
  for (const make of tries) {
    try {
      const runner = await make();
      report.sessionMs = Math.round(performance.now() - t0);
      report.ep = runner.kind;
      return runner;
    } catch (e) {
      report.errors.push(`${make.name}: ${e?.message ?? e}`);
      post();
    }
  }
  throw new Error('nenhum backend do ONNX funcionou');
}

async function run({ lang, sentences, pageAudioRunning }) {
  const tRead = performance.now();
  report.lang = lang;
  report.pageAudioRunning = pageAudioRunning;
  const [espeakLang, voiceName] = VOICES[lang] ?? VOICES.pt;
  report.voice = voiceName;

  // Onde tocar: no iframe se o áudio já roda aqui; senão na página; senão espera um toque no iframe.
  let target = ctx.state === 'running' ? 'iframe' : pageAudioRunning ? 'page' : null;
  let clicked = Promise.resolve();
  if (!target) {
    $('tocar').hidden = false;
    clicked = new Promise((res) => {
      $('tocar').onclick = async () => {
        await ctx.resume();
        $('tocar').hidden = true;
        report.neededClick = true;
        report.iframeAudioStateAfterClick = ctx.state;
        res();
      };
    });
    target = 'iframe';
  }
  report.playTarget = target;
  post();

  step('1/4 vocabulário');
  const vocab = await (await fetch('vocab.json')).json();
  let t0 = performance.now();
  const E = new URL('./vendor/espeak/dist/', import.meta.url);
  step('2/4 fonemizador (espeak)');
  await initialize({ wasm: new URL('wasm/espeak-ng.wasm', E).href, manifest: new URL('data/manifest.json', E).href,
    data: new URL('data/data.data', E).href });
  await setVoice(espeakLang);
  report.espeakMs = Math.round(performance.now() - t0);

  step('3/4 voz');
  const voice = new Float32Array((await getAsset(`voices/${voiceName}.bin`, 'voz')).buffer);
  step('4/4 modelo');
  const runner = await createRunner();
  post();

  const tokensOf = (ph) => [...ph.normalize('NFD')].map((ch) => vocab[ch]).filter((i) => i !== undefined);
  function chunksOf(text) {
    const clauses = getPhonemes(text).map((c) => c.phonemes + c.terminator).filter((c) => c.trim());
    const out = [];
    let cur = '';
    for (const c of clauses) {
      const next = cur ? `${cur} ${c}` : c;
      if (cur && tokensOf(next).length > 400) {
        out.push(cur);
        cur = c;
      } else cur = next;
    }
    if (cur) out.push(cur);
    if (!report.samplePhonemes) report.samplePhonemes = out[0];
    return out.map(tokensOf).filter((t) => t.length);
  }

  async function synth(tokens) {
    const n = Math.min(tokens.length, 510);
    const ids = new BigInt64Array(n + 2);
    for (let i = 0; i < n; i++) ids[i + 1] = BigInt(tokens[i]);
    const row = Math.min(n, voice.length / 256) - 1; // mesma linha de estilo do kokoro-onnx (avaliado na banca)
    const t = performance.now();
    const r = await runner.run(ids, voice.slice(row * 256, row * 256 + 256));
    return { ...r, took: (performance.now() - t) / 1000 };
  }
  function* allChunks() {
    for (const s of sentences) yield* chunksOf(s);
  }

  await clicked;
  let nextStart = 0;
  let pageClock0 = 0; // tocando na página: o relógio dela é estimado pelo tempo de parede
  const ahead = (audioS) => (target === 'iframe' ? nextStart - ctx.currentTime : audioS - (performance.now() - pageClock0) / 1000);
  function play(audio) {
    if (target === 'page') {
      if (!pageClock0) pageClock0 = performance.now();
      const copy = new Float32Array(audio);
      parent.postMessage({ type: 'pcm', samples: copy, sampleRate: SR }, '*', [copy.buffer]);
      return;
    }
    const buf = ctx.createBuffer(1, audio.length, SR);
    buf.copyToChannel(audio, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    if (nextStart && now > nextStart) {
      report.gaps = (report.gaps ?? 0) + 1;
      report.gapS = +((report.gapS ?? 0) + now - nextStart).toFixed(2);
    }
    const start = Math.max(now + 0.05, nextStart);
    src.start(start);
    nextStart = start + buf.duration;
  }

  let audioS = 0;
  let synthS = 0;
  const spd = [];
  t0 = performance.now();
  // Fila em ordem: até size+1 trechos sintetizando (em paralelo no pool), tocados na ordem do texto.
  const chunks = allChunks();
  const queue = [];
  let exhausted = false;
  const fill = () => {
    while (!exhausted && queue.length < runner.size + 1) {
      const next = chunks.next();
      if (next.done) exhausted = true;
      else queue.push(synth(next.value));
    }
  };
  fill();
  while (queue.length && !stopped && audioS < MAX_AUDIO_S) {
    while (!stopped && ahead(audioS) > AHEAD_S) await sleep(200);
    const { audio, dur, took } = await queue.shift();
    fill();
    synthS += took;
    if (stopped) break;
    play(audio);
    audioS += audio.length / SR;
    if (dur) spd.push(audio.length / dur.reduce((a, b) => a + b, 0));
    report.firstAudioMs ??= Math.round(performance.now() - tRead);
    report.chunks = (report.chunks ?? 0) + 1;
    report.audioS = +audioS.toFixed(1);
    report.synthS = +synthS.toFixed(1);
    report.rtf = +(synthS / audioS).toFixed(3); // por trecho; com o pool, a vazão é size vezes maior
    report.maxChunkRtf = Math.max(report.maxChunkRtf ?? 0, +(took / (audio.length / SR)).toFixed(3));
    report.samplesPerDuration = spd.length ? +(spd.reduce((a, b) => a + b, 0) / spd.length).toFixed(1) : null;
    status(`Lendo com ${report.ep} · ${Math.round(audioS)} s de áudio · RTF ${report.rtf}`,
      `toca em: ${target}${report.neededClick ? ' (após toque)' : ''} · falhas no áudio: ${report.gaps ?? 0}`);
    post();
  }
  while (!stopped && ahead(audioS) > 0) await sleep(250);
  report.elapsedS = +((performance.now() - t0) / 1000).toFixed(1);
  report.finished = !stopped;
  status(stopped ? 'Parado.' : `Fim: ${report.audioS} s de áudio, RTF ${report.rtf}`);
  post();
}

let started = false;
window.addEventListener('message', (e) => {
  if (started || e.data?.type !== 'read') return; // spike: sem checar e.source, que pode diferir no WebKit
  started = true;
  report.readSourceIsParent = e.source === parent;
  step('texto recebido');
  run(e.data).catch((err) => {
    report.errors.push(String(err?.stack ?? err).split('\n').slice(0, 3).join(' | '));
    status('Erro', report.errors.at(-1));
    post();
  });
});

probe()
  .then(() => {
    status('Aguardando o texto da página…', `WebGPU: ${report.adapter ?? 'não'} · áudio aqui: ${report.iframeAudioState}`);
    parent.postMessage({ type: 'hello' }, '*');
    post();
    setTimeout(() => {
      if (!started) status('A página não mandou o texto', 'O content script não recebeu o "hello" do iframe ou não respondeu.');
    }, 8000);
  })
  .catch((err) => {
    report.errors.push(`probe: ${err}`);
    parent.postMessage({ type: 'hello' }, '*');
    post();
  });
