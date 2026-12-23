//
//  AppDelegate.swift
//  FalaAi
//
//  Created by Luciano Nunes on 30/11/2026.
//

import Cocoa

@main
class AppDelegate: NSObject, NSApplicationDelegate {

    /// Menus no idioma do sistema, como a tela do app: o storyboard está em pt-BR; aqui saem es e en (padrão).
    private static let menuTitles: [String: [String: String]] = [
        "es": [
            "Sobre o Fala Aí": "Acerca de Fala Aí",
            "Encerrar e abrir os Ajustes do Safari…": "Salir y abrir los Ajustes de Safari…",
            "Ocultar Fala Aí": "Ocultar Fala Aí",
            "Ocultar Outros": "Ocultar otros",
            "Mostrar Tudo": "Mostrar todo",
            "Encerrar Fala Aí": "Salir de Fala Aí",
            "Arquivo": "Archivo",
            "Fechar Janela": "Cerrar ventana",
            "Ajuda": "Ayuda",
            "Ajuda do Fala Aí": "Ayuda de Fala Aí",
        ],
        "en": [
            "Sobre o Fala Aí": "About Fala Aí",
            "Encerrar e abrir os Ajustes do Safari…": "Quit and Open Safari Settings…",
            "Ocultar Fala Aí": "Hide Fala Aí",
            "Ocultar Outros": "Hide Others",
            "Mostrar Tudo": "Show All",
            "Encerrar Fala Aí": "Quit Fala Aí",
            "Arquivo": "File",
            "Fechar Janela": "Close Window",
            "Ajuda": "Help",
            "Ajuda do Fala Aí": "Fala Aí Help",
        ],
    ]

    func applicationDidFinishLaunching(_ notification: Notification) {
        let lang = String((Locale.preferredLanguages.first ?? "en").prefix(2))
        guard lang != "pt", let menu = NSApp.mainMenu else { return }
        translate(menu, with: Self.menuTitles[lang] ?? Self.menuTitles["en"]!)
    }

    private func translate(_ menu: NSMenu, with titles: [String: String]) {
        if let title = titles[menu.title] { menu.title = title }
        for item in menu.items {
            if let title = titles[item.title] { item.title = title }
            if let submenu = item.submenu { translate(submenu, with: titles) }
        }
    }

    @IBAction func openSupport(_ sender: Any?) {
        NSWorkspace.shared.open(URL(string: "https://sciasxp.github.io/fala-ai/suporte")!)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

}
