// As vozes do Mac para a extensão do Safari, que não tem chrome.tts: lista as instaladas (com as Premium e Aprimoradas) e
// sintetiza uma frase, devolvendo o áudio e o instante de cada palavra. Quem toca é a página (lib/page-playback.ts).

import AVFoundation

/// Vive só na main thread, onde o `AVSpeechSynthesizer` entrega o áudio: por isso `@unchecked Sendable`.
final class SystemSpeech: NSObject, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    typealias Reply = ([String: Any]) -> Void

    /// Idiomas do produto (PRODUCT_LANGS em lib/voices.ts).
    private static let languages: Set<String> = ["pt", "es", "en"]
    /// Velocidade de leitura → `rate`, medida na Luciana e na Ava: a escala da Apple não é linear.
    private static let rates: [(speed: Double, rate: Double)] = [
        (0.60, 0.05), (0.65, 0.10), (0.73, 0.20), (0.82, 0.30), (0.92, 0.40), (1.00, 0.50), (1.30, 0.55), (1.58, 0.60), (1.85, 0.65), (2.18, 0.70),
    ]
    private static let timeout: TimeInterval = 20
    /// Sínteses em andamento: o sintetizador não retém o delegate. Só na main thread.
    private static var running: Set<SystemSpeech> = []

    private let synthesizer = AVSpeechSynthesizer()
    private let reply: Reply
    private var pcm = Data()
    private var sampleRate = 0.0
    private var words: [[String: Any]] = []

    /// Atende uma mensagem da extensão: `voices` ou `synth`. A resposta pode vir depois.
    static func handle(_ message: [String: Any], reply: @escaping Reply) {
        DispatchQueue.main.async {
            switch message["type"] as? String {
            case "voices": reply(["voices": voices().map { ["voiceName": name(of: $0), "lang": $0.language] }])
            case "synth": synthesize(message, reply: reply)
            default: reply(["error": "mensagem desconhecida"])
            }
        }
    }

    private static func voices() -> [AVSpeechSynthesisVoice] {
        AVSpeechSynthesisVoice.speechVoices().filter { languages.contains(String($0.language.prefix(2))) }
    }

    /// Com o idioma: "Eddy" existe em vários. A extensão tira o sufixo ao mostrar.
    private static func name(of voice: AVSpeechSynthesisVoice) -> String { "\(voice.name) (\(voice.language))" }

    private static func rate(for speed: Double) -> Float {
        guard let above = rates.firstIndex(where: { $0.speed >= speed }) else { return Float(rates.last!.rate) }
        guard above > 0 else { return Float(rates[0].rate) }
        let (a, b) = (rates[above - 1], rates[above])
        return Float(a.rate + (b.rate - a.rate) * (speed - a.speed) / (b.speed - a.speed))
    }

    private static func synthesize(_ message: [String: Any], reply: @escaping Reply) {
        guard let text = message["text"] as? String else { return reply(["error": "frase sem texto"]) }
        let wanted = message["voice"] as? String ?? ""
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voices().first { name(of: $0) == wanted } ?? AVSpeechSynthesisVoice(language: message["lang"] as? String)
        utterance.rate = rate(for: message["speed"] as? Double ?? 1)
        let job = SystemSpeech(reply: reply)
        running.insert(job)
        job.start(utterance)
    }

    private init(reply: @escaping Reply) {
        self.reply = reply
        super.init()
        synthesizer.delegate = self
    }

    private func start(_ utterance: AVSpeechUtterance) {
        synthesizer.write(utterance, toBufferCallback: { [weak self] in self?.append($0) }, toMarkerCallback: { [weak self] markers in
            for m in markers where m.mark == .word {
                // O marcador vem em bytes de amostras Float32 mono.
                self?.words.append(["sample": Int(m.byteSampleOffset) / 4, "charIndex": m.textRange.location, "length": m.textRange.length])
            }
        })
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.timeout) { [weak self] in self?.finish(["error": "a voz do Mac não respondeu"]) }
    }

    /// Junta o áudio em Int16: metade do tamanho na mensagem, sem perda audível.
    private func append(_ buffer: AVAudioBuffer) {
        guard let buffer = buffer as? AVAudioPCMBuffer, let samples = buffer.floatChannelData?[0] else { return }
        sampleRate = buffer.format.sampleRate
        for i in 0..<Int(buffer.frameLength) {
            withUnsafeBytes(of: Int16(max(-1, min(1, samples[i])) * 32767).littleEndian) { pcm.append(contentsOf: $0) }
        }
    }

    private func finish(_ message: [String: Any]) {
        guard Self.running.remove(self) != nil else { return }
        reply(message)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        finish(["audio": pcm.base64EncodedString(), "sampleRate": sampleRate, "words": words])
    }
}
