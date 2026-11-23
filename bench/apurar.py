"""Banca de escuta (fase 1): apura as notas coladas da página e junta com a velocidade e o tamanho de cada motor.

Uso, dentro de bench/:  .venv/bin/python apurar.py out/notas.json   (rodada 2: out/r2/notas.json)
A chave e as métricas são lidas da pasta do arquivo de notas.
"""

import json
import statistics as st
import sys
from collections import defaultdict
from pathlib import Path



def main():
    notas = json.loads(Path(sys.argv[1]).read_text())
    key = json.loads((Path(sys.argv[1]).parent / 'key.json').read_text())
    metrics = json.loads((Path(sys.argv[1]).parent / 'metrics.json').read_text())
    rtf, size = defaultdict(list), {}
    for m in metrics:
        rtf[(m['engine'], m['voice'])].append(m['rtf'])
        size[(m['engine'], m['voice'])] = m['model_mb']

    rows = defaultdict(lambda: {'notas': [], 'erros': 0, 'obs': []})
    for cid, r in notas.items():
        k = key[cid]
        row = rows[(k['text'][:2], k['engine'], k['voice'])]
        if r.get('nota'):
            row['notas'].append(r['nota'])
        row['erros'] += bool(r.get('erro'))
        if r.get('obs'):
            row['obs'].append(f'{k["text"]}: {r["obs"]}')

    for lang in ('pt', 'es', 'en'):
        print(f'\n## {lang}\n')
        print('| Motor | Voz | Nota média | Notas | Erros de pronúncia | RTF (CPU) | Modelo (MB) |')
        print('|---|---|---|---|---|---|---|')
        ranked = sorted(((k, v) for k, v in rows.items() if k[0] == lang),
                        key=lambda kv: -st.mean(kv[1]['notas']) if kv[1]['notas'] else 0)
        for (_, engine, voice), r in ranked:
            mean = f'{st.mean(r["notas"]):.2f}' if r['notas'] else '–'
            speed = f'{st.median(rtf[(engine, voice)]):.3f}' if (engine, voice) in rtf else 'nativo'
            print(f'| {engine} | {voice} | {mean} | {len(r["notas"])} | {r["erros"]} | {speed} | {size.get((engine, voice), "–")} |')
        for (_, engine, voice), r in ranked:
            for o in r['obs']:
                print(f'- {engine}/{voice} — {o}')


if __name__ == '__main__':
    main()
