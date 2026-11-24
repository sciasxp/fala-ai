// Motor neural no offscreen document (só no Chrome): toca sem gesto na página, o que o iframe não faz no Chrome, e
// um só motor serve todas as abas. Cada aba tem a sua reprodução; o background leva os pedidos e devolve os eventos.
import { browserBus } from '@/lib/browser-bus';
import { serveInOffscreen } from '@/lib/offscreen-relay';
import { createEngineHost, trace } from '../engine/core';

serveInOffscreen(browserBus, createEngineHost, import.meta.env.MODE === 'e2e' ? trace : undefined);
