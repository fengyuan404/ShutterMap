import { Hono } from 'hono';
import type { AppDeps } from '../mappers';

export function healthRoutes(deps: AppDeps) {
  const app = new Hono();

  app.get('/health', (c) => {
    const spotCount = (
      deps.db.prepare('SELECT COUNT(*) AS n FROM spots WHERE deleted_at IS NULL').get() as {
        n: number;
      }
    ).n;
    return c.json({ ok: true, version: deps.version, spotCount });
  });

  return app;
}
