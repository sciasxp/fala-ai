// Textos da tela no idioma do sistema: pt-BR, es ou en (padrão), como a extensão.
const TEXTS = {
    pt: {
        unknown: "Ative o Fala Aí nos Ajustes do Safari.",
        on: "O Fala Aí está ativado no Safari.",
        off: "O Fala Aí está desativado no Safari.",
        step1: "Em Ajustes do Safari › Extensões, marque o Fala Aí e permita o acesso aos sites.",
        step2: "Numa página, clique no ícone do Fala Aí na barra do Safari.",
        step3: "Se a voz não começar sozinha, clique no play. Nos Ajustes do player dá para trocar de voz.",
        button: "Encerrar e abrir os Ajustes do Safari…",
        openFailed: "Os Ajustes do Safari não abriram. Abra o Safari e escolha\nSafari › Ajustes › Extensões.",
        notFound: "O Safari ainda não encontrou a extensão. Mova o app para a pasta Aplicativos, abra-o de novo e tente outra vez.",
    },
    es: {
        unknown: "Activa Fala Aí en los Ajustes de Safari.",
        on: "Fala Aí está activado en Safari.",
        off: "Fala Aí está desactivado en Safari.",
        step1: "En Ajustes de Safari › Extensiones, marca Fala Aí y permite el acceso a los sitios.",
        step2: "En una página, haz clic en el icono de Fala Aí en la barra de Safari.",
        step3: "Si la voz no empieza sola, pulsa reproducir. En los Ajustes del reproductor puedes cambiar de voz.",
        button: "Salir y abrir los Ajustes de Safari…",
        openFailed: "Los Ajustes de Safari no se abrieron. Abre Safari y elige\nSafari › Ajustes › Extensiones.",
        notFound: "Safari aún no encuentra la extensión. Mueve la app a la carpeta Aplicaciones, ábrela de nuevo e inténtalo otra vez.",
    },
    en: {
        unknown: "Turn on Fala Aí in Safari Settings.",
        on: "Fala Aí is on in Safari.",
        off: "Fala Aí is off in Safari.",
        step1: "In Safari Settings › Extensions, check Fala Aí and allow it on websites.",
        step2: "On a page, click the Fala Aí icon in the Safari toolbar.",
        step3: "If the voice doesn't start by itself, press play. You can change voices in the player's Settings.",
        button: "Quit and Open Safari Settings…",
        openFailed: "Safari Settings didn't open. Open Safari and choose\nSafari › Settings › Extensions.",
        notFound: "Safari hasn't found the extension yet. Move the app to the Applications folder, open it again and retry.",
    },
};

const lang = navigator.language.slice(0, 2);
const texts = TEXTS[lang] ?? TEXTS.en;
document.documentElement.lang = lang in TEXTS ? lang : "en";
for (const el of document.querySelectorAll("[data-t]")) el.textContent = texts[el.dataset.t];

const alertLine = document.querySelector("[role=alert]");

// O ViewController ainda passa o segundo argumento (Ajustes × Preferências); com o macOS 14 no mínimo, são sempre Ajustes.
function show(enabled) {
    document.body.classList.add("ready");
    if (enabled) alertLine.textContent = "";
    if (typeof enabled === "boolean") {
        document.body.classList.toggle(`state-on`, enabled);
        document.body.classList.toggle(`state-off`, !enabled);
    } else {
        document.body.classList.remove(`state-on`);
        document.body.classList.remove(`state-off`);
    }
}

// O ViewController chama quando o Safari não abre os Ajustes; o app fica aberto com o caminho à mão.
function showOpenFailed(notFound) {
    alertLine.textContent = notFound ? texts.notFound : texts.openFailed;
}

function clearAlert() {
    alertLine.textContent = "";
}

function openPreferences() {
    webkit.messageHandlers.controller.postMessage("open-preferences");
}

const button = document.querySelector("button.open-preferences");
button.addEventListener("click", openPreferences);
// Return aciona o único botão da janela; com o foco nele, o próprio botão já responde.
document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.repeat && document.activeElement !== button) openPreferences();
});

// Se o Safari demorar a dizer o estado, a tela aparece com a instrução neutra.
setTimeout(() => document.body.classList.add("ready"), 1000);
