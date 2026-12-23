//
//  ViewController.swift
//  FalaAi
//
//  Created by Luciano Nunes on 30/11/2026.
//

import Cocoa
import SafariServices
import WebKit

let extensionBundleIdentifier = "com.sciasxp.falaai.Extension"

class ViewController: NSViewController, WKNavigationDelegate, WKScriptMessageHandler {

    @IBOutlet var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()

        self.webView.navigationDelegate = self

        self.webView.configuration.userContentController.add(self, name: "controller")

        self.webView.loadFileURL(Bundle.main.url(forResource: "Main", withExtension: "html")!, allowingReadAccessTo: Bundle.main.resourceURL!)
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        view.window?.makeFirstResponder(webView) // para o Return chegar à tela
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        showState()
        // A pessoa pode ativar a extensão no Safari com o app aberto e voltar.
        NotificationCenter.default.addObserver(self, selector: #selector(showState), name: NSApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func showState() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { (state, error) in
            guard let state = state, error == nil else {
                // Sem resposta do Safari, a tela volta à instrução neutra.
                DispatchQueue.main.async { self.webView.evaluateJavaScript("show(null)") }
                return
            }

            DispatchQueue.main.async {
                if #available(macOS 13, *) {
                    self.webView.evaluateJavaScript("show(\(state.isEnabled), true)")
                } else {
                    self.webView.evaluateJavaScript("show(\(state.isEnabled), false)")
                }
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if (message.body as! String != "open-preferences") {
            return;
        }

        openSafariSettings(nil)
    }

    /// O botão da tela e o item de menu (⌘,).
    @IBAction func openSafariSettings(_ sender: Any?) {
        webView.evaluateJavaScript("clearAlert()")
        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier) { error in
            DispatchQueue.main.async {
                if let error {
                    let notFound = (error as NSError).code == SFErrorCode.noExtensionFound.rawValue
                    self.webView.evaluateJavaScript("showOpenFailed(\(notFound))")
                    return
                }
                NSApplication.shared.terminate(nil)
            }
        }
    }

}
