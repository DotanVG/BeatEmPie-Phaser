import { unavailable } from '../_lib/http.ts';
import { handleStart } from '../_lib/handlers.ts';
import { productionDeps } from '../_lib/production.ts';

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await handleStart(request, await productionDeps());
    } catch {
      return unavailable();
    }
  },
};
