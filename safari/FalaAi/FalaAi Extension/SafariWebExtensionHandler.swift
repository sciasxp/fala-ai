//
//  SafariWebExtensionHandler.swift
//  FalaAi Extension
//
//  Created by Luciano Nunes on 30/11/2026.
//

import SafariServices

/// Recebe o `runtime.sendNativeMessage` do background e responde com as vozes do Mac (SystemSpeech.swift).
class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {

    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem
        let message = request?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
        SystemSpeech.handle(message) { answer in
            let response = NSExtensionItem()
            response.userInfo = [SFExtensionMessageKey: answer]
            context.completeRequest(returningItems: [response], completionHandler: nil)
        }
    }

}
