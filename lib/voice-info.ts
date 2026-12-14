// Uma voz, do sistema ou natural. Fica num arquivo só dela para que o catálogo dos modelos e o protocolo de mensagens
// (messages.ts, que a reexporta) a usem sem um importar o outro.

export interface VoiceInfo {
  voiceName: string;
  lang: string;
  remote: boolean;
  eventTypes: string[];
}
