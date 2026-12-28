import express from 'express';
import cors from 'cors';
import compression from 'compression';
import healthRoutes from './modules/health/health.routes.js';
import scannerRoutes from './modules/scanner/scanner.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import s2pingRoutes from './modules/s2ping/s2ping.routes.js';
import { env } from './config/env.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }

        if (env.frontendOrigins.includes(origin)) {
          callback(null, true);
          return;
        }

        callback(new Error(`Origen no permitido por CORS: ${origin}`));
      }
    })
  );

  // Comprime las respuestas normales (el dashboard de Panel de Control pesa
  // ~44kb y JSON comprime muy bien) pero nunca el stream SSE del dashboard
  // en vivo: si se bufferea para comprimir deja de llegar evento a evento.
  app.use(
    compression({
      filter: (req, res) => {
        if (req.path === '/api/scanner/dashboard/stream') {
          return false;
        }
        return compression.filter(req, res);
      }
    })
  );

  // Los items de Caja 2 pueden llevar la miniatura del producto en base64:
  // el limite por defecto de express (100kb) rechazaba esos carritos antes
  // de que lleguen a la ruta, sin dejar rastro en los logs.
  app.use(express.json({ limit: '15mb' }));

  app.get('/api', (_req, res) => {
    res.json({
      name: 'LaClaudia API',
      status: 'running',
      architecture: 'mvc-modular'
    });
  });

  app.use('/api', healthRoutes);
  app.use('/api', authRoutes);
  app.use('/api/scanner', scannerRoutes);
  app.use('/api/s2ping', s2pingRoutes);

  app.use((error, _req, res, _next) => {
    const explicitStatus = Number(error?.statusCode || error?.status || 0);
    const status = explicitStatus > 0 ? explicitStatus : error?.message?.includes('CORS') ? 403 : 500;

    res.status(status).json({
      ok: false,
      message: error?.message || 'Unexpected server error'
    });
  });

  app.use((_req, res) => {
    res.status(404).json({
      ok: false,
      message: 'Route not found'
    });
  });

  return app;
}

