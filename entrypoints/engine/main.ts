// Motor neural num iframe fora da vista, dentro da página lida, onde não há offscreen document (hasOffscreen em
// background/index.ts). O leitor conversa com ele por postMessage; o motor em si fica em core.ts.
import type { EngineMessage, EngineRequest } from '@/lib/messages';
import { createEngineHost, step, synth, trace } from './motor';

// O leitor é a página que embute este iframe. A resposta vai para ela sem restrição de origem (a origem da página
// não é conhecida aqui): só leva o id da frase e o instante das palavras do texto que ela mesma mandou falar.
const toReader = (msg: EngineMessage) => parent.postMessage(msg, '*');
const handle = createEngineHost(toReader);
addEventListener('message', (e: MessageEvent<EngineRequest | undefined>) => {
  const m = e.data;
  if (e.source !== parent) step?.(`mensagem ${m?.type} de outra janela`);
  if (e.source !== parent || m?.to !== 'fala-engine') return;
  handle(m);
});
toReader({ from: 'fala-engine', type: 'ready' });

if (import.meta.env.MODE === 'e2e') {
  (globalThis as unknown as { falaEngine: unknown }).falaEngine = { synth, trace };
}
