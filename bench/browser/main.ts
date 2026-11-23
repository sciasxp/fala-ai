// Página do teste de runtime: o mesmo run.ts do Node, com o ORT WASM num worker (proxy) e o espeak do produto.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url';
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import * as ort from 'onnxruntime-web';
import { kitten, kokoro, type Env, type Report, type Text } from './run';

declare const __ORT_DIST__: string;
const $ = (id: string) => document.getElementById(id)!;
const log = (l: string) => void ($('log').textContent += `${l}\n`);

function wav(audio: Float32Array, rate = 24000): Blob {
  const b = new DataView(new ArrayBuffer(44 + audio.length * 2));
  const s = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + audio.length * 2, true); s(8, 'WAVEfmt ');
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true);
  b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, audio.length * 2, true);
  audio.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Blob([b], { type: 'audio/wav' });
}

let reports: Report[] = [];
$('info').textContent = `núcleos: ${navigator.hardwareConcurrency}, isolada: ${self.crossOriginIsolated}`;
$('rodar').onclick = async () => {
  ($('rodar') as HTMLButtonElement).disabled = true;
  try {
    ort.env.wasm.wasmPaths = __ORT_DIST__;
    ort.env.wasm.proxy = true;
    await initialize({ wasm: espeakWasm, manifest: espeakManifest, data: espeakData });
    await setVoice('pt-br');
    const bytes = async (p: string) => {
      const r = await fetch(`/models/${p}`);
      if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    };
    const env: Env = { ort, load: bytes, phonemize: getPhonemes, now: () => performance.now(), log };
    const texts = ((await (await fetch('/texts.json')).json()) as Text[]).filter((t) => t.lang === 'pt-BR');
    const show = (r: Report) => {
      for (const x of r.rows) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${x.engine}</td><td>${x.voice}</td><td>${x.text}</td><td>${x.audioS} s</td><td>${(x.synthMs / 1000).toFixed(1)} s</td><td>${x.rtf.toFixed(2)}</td><td><audio controls preload="none" src="${URL.createObjectURL(wav(x.audio))}"></audio></td>`;
        $('linhas').append(tr);
      }
      const med = [...r.rows].map((x) => x.rtf).sort((a, b) => a - b)[Math.floor(r.rows.length / 2)]!;
      $('resumo').append(`${r.engine}: carga ${(r.loadMs / 1000).toFixed(1)} s, ${r.modelMb.toFixed(0)} MB, RTF mediano ${med!.toFixed(2)}. `);
    };
    log('Kokoro…');
    reports.push(await kokoro(env, texts, ['pf_dora', 'pm_alex']));
    show(reports[0]!);
    log('Kitten mini…');
    reports.push(await kitten(env, async () => null));
    show(reports[1]!);
    ($('copiar') as HTMLButtonElement).disabled = false;
    log('Pronto.');
  } catch (e) {
    log(`ERRO: ${(e as Error).stack ?? e}`);
  }
};
$('copiar').onclick = () => {
  const json = JSON.stringify({
    ua: navigator.userAgent, cores: navigator.hardwareConcurrency,
    reports: reports.map((r) => ({ ...r, rows: r.rows.map(({ audio: _a, parity: _p, ...x }) => x) })),
  });
  $('log').textContent = json;
  getSelection()?.selectAllChildren($('log'));
  void navigator.clipboard?.writeText(json).catch(() => {});
};
