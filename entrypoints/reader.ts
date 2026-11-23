import { startReader } from '@/lib/reader';

// Script avulso (fora do manifest), injetado sob demanda pelo background com a permissão activeTab.
// Não usa defineContentScript: o wrapper dele devolve uma Promise ao executeScript, e o WebKit (Zigzag)
// não injeta o leitor nesse caso.
export default defineUnlistedScript(() => {
  startReader();
});
