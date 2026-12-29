import { createServer } from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';

async function main() {
  await migrate();
  // One HTTP server shared by Express and (next) Socket.io
  const server = createServer(createApp());
  server.listen(config.port, () => console.log(`[api] listening on :${config.port}`));
}

main().catch((err) => {
  console.error('[api] failed to start', err);
  process.exit(1);
});
