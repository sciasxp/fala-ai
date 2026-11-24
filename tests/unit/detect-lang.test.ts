import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectLang } from '../../lib/detect-lang';
import { textLang } from '../../lib/voices';

const top = (text: string) => {
  const d = detectLang(text);
  return d.isReliable ? d.languages[0] : undefined;
};
// Texto visível das páginas do e2e, sem as tags.
const page = (file: string) =>
  readFileSync(`tests/e2e/pages/${file}`, 'utf8').replace(/<(script|style)[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]+>/g, ' ');

describe('detectLang', () => {
  it('português', () => {
    expect(top('O governo anunciou nesta terça-feira um pacote de medidas para conter a alta dos preços. '
      + 'Segundo o ministro, as ações não devem afetar o orçamento do próximo ano e serão discutidas com o Congresso.'))
      .toMatchObject({ language: 'pt' });
  });
  it('espanhol', () => {
    expect(top('El gobierno anunció este martes un paquete de medidas para contener la subida de los precios. '
      + 'Según el ministro, las acciones no afectarán el presupuesto del próximo año y serán discutidas en el Congreso.'))
      .toMatchObject({ language: 'es' });
  });
  it('inglês', () => {
    expect(top('The government announced on Tuesday a package of measures to curb rising prices. '
      + 'According to the minister, the actions will not affect the budget for next year and will be discussed with Congress.'))
      .toMatchObject({ language: 'en' });
  });
  it('texto curto demais: sem confiança', () => {
    expect(detectLang('Olá, mundo').isReliable).toBe(false);
    expect(detectLang('').languages).toEqual([]);
  });
  // As páginas marcadas certo não trocam de idioma (a wiki, com pouca prosa, pode nem ter confiança); a marcada
  // `en` com texto em português vira pt-BR.
  it('páginas do e2e: o idioma da leitura', () => {
    for (const [file, declared, want] of [
      ['artigo.html', 'pt-BR', 'pt-BR'], ['wiki.html', 'pt-BR', 'pt-BR'], ['demo.html', 'pt-BR', 'pt-BR'],
      ['es.html', 'es', 'es'], ['lang-errado.html', 'en', 'pt-BR'],
    ]) {
      expect(textLang(declared!, 'pt-BR', detectLang(page(file!))), file).toBe(want);
    }
  });
});
