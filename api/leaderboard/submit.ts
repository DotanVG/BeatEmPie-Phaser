import { handleSubmit } from '../lib/handlers.ts';
import { unavailable } from '../lib/http.ts';
import { productionDeps } from '../lib/production.ts';

export const config = { runtime: 'nodejs' };

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleSubmit(request, await productionDeps());
    } catch {
      return unavailable();
    }
  },
};
