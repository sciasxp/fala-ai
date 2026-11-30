// Textos da tela no idioma do sistema: pt-BR, es ou en (padrão), como a extensão.
const TEXTS = {
    pt: {
        unknown: "Ative o Fala Aí na seção Extensões dos Ajustes do Safari.",
        on: "O Fala Aí está ativado no Safari.",
        off: "O Fala Aí está desativado. Ative na seção Extensões dos Ajustes do Safari.",
        step1: "Em Ajustes do Safari › Extensões, marque o Fala Aí e permita o acesso aos sites.",
        step2: "Numa página, clique no ícone do Fala Aí na barra do Safari.",
        step3: "Na primeira vez, baixe uma voz natural nos Ajustes do player e toque no play.",
        button: "Fechar e abrir os Ajustes do Safari…",
    },
    es: {
        unknown: "Activa Fala Aí en la sección Extensiones de los Ajustes de Safari.",
        on: "Fala Aí está activado en Safari.",
        off: "Fala Aí está desactivado. Actívalo en la sección Extensiones de los Ajustes de Safari.",
        step1: "En Ajustes de Safari › Extensiones, marca Fala Aí y permite el acceso a los sitios.",
        step2: "En una página, haz clic en el icono de Fala Aí en la barra de Safari.",
        step3: "La primera vez, descarga una voz natural en los Ajustes del reproductor y pulsa reproducir.",
        button: "Cerrar y abrir los Ajustes de Safari…",
    },
    en: {
        unknown: "Turn on Fala Aí in the Extensions section of Safari Settings.",
        on: "Fala Aí is on in Safari.",
        off: "Fala Aí is off. Turn it on in the Extensions section of Safari Settings.",
        step1: "In Safari Settings › Extensions, check Fala Aí and allow it on websites.",
        step2: "On a page, click the Fala Aí icon in the Safari toolbar.",
        step3: "The first time, download a natural voice in the player's Settings and press play.",
        button: "Quit and Open Safari Settings…",
    },
};

const lang = navigator.language.slice(0, 2);
const texts = TEXTS[lang] ?? TEXTS.en;
document.documentElement.lang = lang in TEXTS ? lang : "en";
for (const el of document.querySelectorAll("[data-t]")) el.textContent = texts[el.dataset.t];

// O ViewController ainda passa o segundo argumento (Ajustes × Preferências); com o macOS 14 no mínimo, são sempre Ajustes.
function show(enabled) {
    if (typeof enabled === "boolean") {
        document.body.classList.toggle(`state-on`, enabled);
        document.body.classList.toggle(`state-off`, !enabled);
    } else {
        document.body.classList.remove(`state-on`);
        document.body.classList.remove(`state-off`);
    }
}

function openPreferences() {
    webkit.messageHandlers.controller.postMessage("open-preferences");
}

document.querySelector("button.open-preferences").addEventListener("click", openPreferences);
