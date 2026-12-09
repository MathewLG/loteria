// Worker de entrada. Los archivos de public/ los sirve Cloudflare antes de llegar aquí;
// este código recibe /ws (lo pasa a la sala) y /api/rondas (registros de rondas pasadas).
// En el plan gratuito hay una sola sala; con más salas, aquí se elegiría una por el token.

import { Sala, type Env } from './sala.ts';
import { leerDeR2, pedidoDe, respuestaJson } from './rondas.ts';

export { Sala };

const sala = (env: Env) => env.SALA.get(env.SALA.idFromName('principal'));

export default {
  async fetch(peticion: Request, env: Env): Promise<Response> {
    const url = new URL(peticion.url);
    if (url.pathname === '/ws') return sala(env).fetch(peticion);
    if (url.pathname.startsWith('/api/rondas/') && peticion.method === 'GET') {
      const pedido = pedidoDe(url);
      if (!pedido) return respuestaJson(null, 404);
      // Con R2 se lee de ahí sin despertar a la sala; sin R2, las guarda la sala (src/rondas.ts).
      return env.RONDAS ? leerDeR2(env.RONDAS, pedido) : sala(env).fetch(peticion);
    }
    return new Response('No encontrado', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
