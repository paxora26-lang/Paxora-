import express from 'express';
import authRoutes from './routes/auth.ts';
import adminRoutes from './routes/admin.ts';
import aiAgentRoutes from './routes/aiAgent.ts';
import integrationRoutes from './routes/integrations.ts';
import { isServiceRoleConfigured } from './supabase.ts';

export interface ApiAppOptions {
  runtimeLabel?: string;
}

/**
 * Creates the shared Express API application used by both the standalone
 * Node.js server (`server.ts`) and the Netlify serverless adapter
 * (`netlify/functions/api.ts`).
 */
export function createApiApp(options: ApiAppOptions = {}) {
  const runtimeLabel = options.runtimeLabel || 'node-express';
  const app = express();
  app.set('trust proxy', 1);

  // Normalize Netlify function invocation paths (`/.netlify/functions/api/...` -> `/api/...`)
  app.use((req, _res, next) => {
    if (req.url.startsWith('/.netlify/functions/api')) {
      req.url = req.url.replace(/^\/\.netlify\/functions\/api(?=\/|$|\?)/, '/api') || '/api';
    }
    next();
  });

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      runtime: runtimeLabel,
      integrations: {
        supabaseServiceRole: isServiceRoleConfigured(),
        gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
        email: Boolean(
          process.env.RESEND_API_KEY?.trim() ||
            (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim())
        ),
        googleMeet: Boolean(process.env.GOOGLE_CALENDAR_ACCESS_TOKEN?.trim()),
      },
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/ai', aiAgentRoutes);
  app.use('/api', integrationRoutes);

  // Return JSON 404 for unknown API paths instead of falling through to SPA HTML
  app.all('/api/{*splat}', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}
