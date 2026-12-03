import { unavailable } from '../lib/http.ts';
import { handleStart } from '../lib/handlers.ts';
import { productionDeps } from '../lib/production.ts';

export const config = { runtime: 'nodejs' };

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleStart(request, await productionDeps());
    } catch {
      return unavailable();
    }
  },
};
