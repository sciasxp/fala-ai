// Quem recebe a chave do OpenRouter. O Motor roda no offscreen document ou num iframe engine.html dentro da página lida;
// esse iframe é recurso acessível a qualquer site, que pode embuti-lo e mandar frases a ele. A origem da extensão não
// basta, então: o iframe só recebe a chave com um token que o background deu ao Leitor e que o Leitor passou só ao
// iframe dele. Uma página não fala com o background, então não consegue um token. O token é assinado (HMAC) com um
// segredo do background e não fica guardado: vale depois que o service worker dorme e acorda.

export interface KeySender {
  /** A URL de quem mandou a mensagem (`sender.url`). */
  url?: string;
  /** A mensagem veio de uma aba (`sender.tab`): um content script, ou um iframe da extensão dentro da página. */
  tab: boolean;
}

export interface KeyGatePorts {
  /** A origem desta extensão (`chrome-extension://…`). */
  extensionOrigin: string;
  /** O caminho do offscreen document (`/offscreen.html`). */
  offscreenPath: string;
  /** Um valor aleatório novo, sem `.`. */
  nonce(): string;
  /** A assinatura de `text` com o segredo do background. */
  sign(text: string): Promise<string>;
}

export function createKeyGate(ports: KeyGatePorts) {
  /**
   * O caminho de uma página desta extensão (`/engine.html`), sem a busca; `undefined` para outra origem. Compara o
   * começo da URL: `new URL(…).origin` dá "null" para esquemas que o motor não conhece (`chrome-extension:` no Node).
   */
  const extensionPath = (url: string | undefined) =>
    url?.startsWith(`${ports.extensionOrigin}/`) ? url.slice(ports.extensionOrigin.length).split(/[?#]/)[0] : undefined;

  return {
    /**
     * Um token para o Motor do Leitor que pede. Só um content script recebe: uma página da extensão, o Motor
     * inclusive, recebe vazio, senão o iframe que um site embutiu pediria o próprio token.
     */
    async token(sender: KeySender): Promise<string> {
      if (!sender.tab || !sender.url || extensionPath(sender.url) !== undefined) return '';
      const nonce = ports.nonce();
      return `${nonce}.${await ports.sign(nonce)}`;
    },

    /** O offscreen document pode ler a chave; outra página da extensão, só com um token válido. */
    async mayReadKey(sender: KeySender, token: unknown): Promise<boolean> {
      const path = extensionPath(sender.url);
      if (path === undefined) return false;
      if (path === ports.offscreenPath && !sender.tab) return true;
      if (typeof token !== 'string') return false;
      const [nonce, mac, ...rest] = token.split('.');
      return !!nonce && !!mac && rest.length === 0 && mac === (await ports.sign(nonce));
    },
  };
}
