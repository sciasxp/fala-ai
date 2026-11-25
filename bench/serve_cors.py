# Servidor local da voz de desenvolvimento do gepard (voices/gp_dev.bin, CC-BY-NC: fora do Hugging Face e da loja),
# com CORS e CORP para a página do motor da extensão (COEP require-corp) poder baixar. Só nos builds de
# desenvolvimento (`npm run dev` ou `wxt build --mode gepard`); ver GEPARD_DEV em lib/neural/catalog.ts.
#   python3 bench/serve_cors.py
import functools, http.server, pathlib

ROOT = pathlib.Path(__file__).parent / "models" / "gepard-hf"


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
        super().end_headers()


http.server.ThreadingHTTPServer(("127.0.0.1", 8766), functools.partial(Handler, directory=str(ROOT))).serve_forever()
