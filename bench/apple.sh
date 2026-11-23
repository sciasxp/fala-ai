#!/bin/zsh
# Banca de escuta (fase 1): gera as amostras das melhores vozes do macOS e monta a página de escuta.
# Rode num Terminal fora do Claude Code (lá dentro o `say` não enxerga as vozes Premium/Aprimoradas):
#   cd bench && ./apple.sh
set -euo pipefail
cd "${0:A:h}"
mkdir -p out/raw

# Melhor voz instalada para o idioma: Premium, depois Enhanced/Aprimorada/Mejorada.
best_voice() {
  local list=$(say -v '?' | awk -F'  +' -v re="$1" '$2 ~ re { print $1 }')
  print -r -- "$list" | grep -iE 'premium' | head -1 ||
    print -r -- "$list" | grep -iE 'enhanced|aprimorad|mejorad' | head -1 || true
}

for lang in pt es en; do
  case $lang in pt) re='^pt_BR' ;; es) re='^es_(ES|MX|US|419)' ;; en) re='^en_US' ;; esac
  voice=$(best_voice "$re" | head -1)
  if [[ -z $voice ]]; then
    echo "⚠️  Nenhuma voz Premium/Aprimorada para $lang. Baixe uma em Ajustes do Sistema › Acessibilidade › Conteúdo Falado."
    continue
  fi
  slug=${${voice// /_}//[()]/}
  echo "$lang: $voice"
  .venv/bin/python -c 'import json,sys; [print(t["id"], t["text"]) for t in json.load(open("texts.json")) if t["lang"][:2]==sys.argv[1]]' $lang |
    while read -r id text; do
      say -v "$voice" -o "out/raw/apple__${slug}__${id}.wav" --file-format=WAVE --data-format=LEI16@24000 "$text"
    done
done

.venv/bin/python build_page.py
