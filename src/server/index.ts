import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import type { HttpBindings } from '@hono/node-server';
import { RESPONSE_ALREADY_SENT } from '@hono/node-server/utils/response';
import express from 'express';
import { createTelemetryRouter } from '@devvit/analytics/server/reddit';
import { createServer, getServerPort } from '@devvit/web/server';
import { api } from './routes/api';
import { menu } from './routes/menu';
import { scheduler } from './routes/scheduler';
import { triggers } from './routes/triggers';

const app = new Hono<{ Bindings: HttpBindings }>();
const internal = new Hono();

internal.route('/menu', menu);
internal.route('/scheduler', scheduler);
internal.route('/triggers', triggers);

// Devvit Journeys: Reddit's own telemetry router (Express) handles /api/telemetry/*, untouched,
// so the client in @devvit/analytics gets exactly the responses it expects (incl. the
// "update the player's progress in the Games tab" signal). Hono hands it the raw request.
const telemetryApp = express();
telemetryApp.use(createTelemetryRouter());
app.all('/api/telemetry/*', (c) => {
  const { incoming, outgoing } = c.env;
  return new Promise<Response>((resolve) => {
    outgoing.once('close', () => resolve(RESPONSE_ALREADY_SENT));
    // an Express app is a plain Node (req, res) handler; it upgrades the objects itself
    telemetryApp(incoming as unknown as express.Request, outgoing as unknown as express.Response, () => resolve(c.json({ error: 'not found' }, 404)));
  });
});
app.route('/api', api);
app.route('/internal', internal);

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
