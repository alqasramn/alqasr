import express, { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { env } from './config/env.js';
import { query } from './db/pool.js';
import activityRoutes from './routes/activityRoutes.js';
import authRoutes from './routes/authRoutes.js';
import dailyCountRoutes from './routes/dailyCountRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import neededListRoutes from './routes/neededListRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import productRoutes from './routes/productRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import stockRoutes from './routes/stockRoutes.js';
import syncRoutes from './routes/syncRoutes.js';
import userRoutes from './routes/userRoutes.js';
import { AppError } from './utils/errors.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const configuredOrigins = env.corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (process.env.VERCEL_URL) configuredOrigins.push(`https://${process.env.VERCEL_URL}`);
  if (process.env.VERCEL_BRANCH_URL) configuredOrigins.push(`https://${process.env.VERCEL_BRANCH_URL}`);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    configuredOrigins.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (configuredOrigins.includes(origin)) return callback(null, true);
        if (process.env.VERCEL && origin.endsWith('.vercel.app')) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  if (!env.isTest) {
    app.use(
      '/api',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 1200,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.use('/uploads', express.static(env.uploadDir));

  app.get('/api/health', async (_req, res, next) => {
    try {
      await query('SELECT 1 AS ok');
      res.json({
        status: 'ok',
        service: 'AL QASR Stock Management API',
        database: 'TiDB',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/stock', stockRoutes);
  app.use('/api/daily-counts', dailyCountRoutes);
  app.use('/api/needed-list', neededListRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/activity', activityRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/sync', syncRoutes);

  app.use((_req, _res, next) => {
    next(new AppError(404, 'API endpoint not found', 'NOT_FOUND'));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        details: err.details,
      });
      return;
    }

    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `File upload error: ${err.message}` });
      return;
    }

    const dbErr = err as { code?: string; errno?: number; sqlMessage?: string; message?: string };
    if (dbErr?.code === 'ER_DUP_ENTRY' || dbErr?.errno === 1062) {
      res.status(409).json({
        error: 'Duplicate record violates a unique constraint',
        detail: dbErr.sqlMessage,
      });
      return;
    }
    if (
      dbErr?.code === 'ER_NO_REFERENCED_ROW_2' ||
      dbErr?.code === 'ER_ROW_IS_REFERENCED_2' ||
      dbErr?.errno === 1451 ||
      dbErr?.errno === 1452
    ) {
      res.status(400).json({ error: 'Referenced record does not exist or is in use' });
      return;
    }

    console.error('Unhandled server error:', err);
    res.status(500).json({
      error: env.isProd ? 'Internal server error' : dbErr?.message || 'Internal server error',
    });
  });

  return app;
}
