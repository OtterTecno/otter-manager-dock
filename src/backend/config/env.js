// ESM
import crypto from 'node:crypto';

const isProd = process.env.NODE_ENV === 'production';

function resolveSecret(envKey) {
  const value = process.env[envKey];
  if (value && value.length >= 16) {
    return value;
  }
  if (isProd) {
    throw new Error(`Missing required production environment variable: ${envKey}`);
  }
  console.warn(`[security] ${envKey} not set. Generating ephemeral secret (instance-isolated).`);
  return crypto.randomBytes(32).toString('hex');
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd,
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT || 4001),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:4001,http://127.0.0.1:4001')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  sessionSecret: resolveSecret('SESSION_SECRET'),
  sessionTtlMs: Number(process.env.SESSION_TTL_MS || 1000 * 60 * 60 * 2), // 2 hours
  dbPath: process.env.DB_PATH || './config/db/otter-dock.sqlite',
  logDir: process.env.LOG_DIR || './config/log',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@otterdock.local',
  adminPassword: process.env.ADMIN_PASSWORD || ''
};
