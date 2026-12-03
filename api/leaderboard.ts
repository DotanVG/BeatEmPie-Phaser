import { handleBoard } from './_lib/handlers.ts';
import { unavailable } from './_lib/http.ts';
import { productionDeps } from './_lib/production.ts';

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleBoard(request, await productionDeps());
    } catch {
      return unavailable();
    }
  },
};
