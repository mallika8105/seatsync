import { createServer } from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';
import { startRealtime } from './realtime.js';

async function main() {
  await migrate();
  // One HTTP server shared by Express (REST) and Socket.io (live seat updates)
  const server = createServer(createApp());
  startRealtime(server);
  server.listen(config.port, () => console.log(`[api] listening on :${config.port}`));
}

main().catch((err) => {
  console.error('[api] failed to start', err);
  process.exit(1);
});
