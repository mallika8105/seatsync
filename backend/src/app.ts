import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { errorHandler } from './lib/http.js';
import { authRouter } from './routes/auth.js';
import { eventsRouter } from './routes/events.js';
import { seatsRouter } from './routes/seats.js';
import { bookingsRouter } from './routes/bookings.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: config.corsOrigin, exposedHeaders: ['Idempotent-Replayed'] }));
  app.use(express.json({ limit: '100kb' }));
  app.get('/health', (_req, res) => void res.json({ ok: true }));
  app.use('/api/auth', authRouter);
  app.use('/api/events/:id/seats', seatsRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use((_req, res) => void res.status(404).json({ error: 'NOT_FOUND' }));
  app.use(errorHandler);
  return app;
}
