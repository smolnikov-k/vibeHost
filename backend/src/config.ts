import os from 'os';
import path from 'path';

const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
const testStorageRoot = path.join(os.tmpdir(), `vibe-vitest-${process.pid}`);

function safeStorageDir(envValue: string | undefined, prodDefault: string, testSubdir: string): string {
  const resolved = path.resolve(envValue || (isTestEnv ? path.join(testStorageRoot, testSubdir) : prodDefault));
  if (isTestEnv && resolved.startsWith('/var/www/vibe-hosting')) {
    return path.join(testStorageRoot, testSubdir);
  }
  return resolved;
}

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] || fallback;
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  port: parseInt(process.env.PORT || '7001', 10),
  host: process.env.HOST || '127.0.0.1',
  jwtSecret: requireEnv('JWT_SECRET'),
  jwtExpiresIn: '7d',

  // Database
  databaseUrl: requireEnv('DATABASE_URL'),

  // Redis
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379/4',

  // File storage
  uploadDir: safeStorageDir(process.env.UPLOAD_DIR, '/var/www/vibe-hosting/uploads', 'uploads'),
  sitesDir: safeStorageDir(process.env.SITES_DIR, '/var/www/vibe-hosting/sites', 'sites'),
  backupsDir: safeStorageDir(process.env.BACKUPS_DIR, '/var/www/vibe-hosting/backups', 'backups'),

  // CORS — explicit origin list (no wildcards); override via CORS_ORIGINS env var (JSON array)
  corsOrigins: (() => {
    const fallback = ['https://hostingvibe.ru', 'https://www.hostingvibe.ru'];
    try { return JSON.parse(process.env.CORS_ORIGINS || JSON.stringify(fallback)); }
    catch { return fallback; }
  })(),

  // Limits
  free: {
    maxProjects: 1,
    maxSiteSize: 100 * 1024 * 1024,     // 100 MB
    maxTotalStorage: 100 * 1024 * 1024,  // 100 MB
    maxVersions: 3,
    maxQrCodes: 1,
  },
  pro: {
    maxProjects: 3,
    maxSiteSize: 500 * 1024 * 1024,     // 500 MB
    maxTotalStorage: 500 * 1024 * 1024,  // 500 MB
    maxVersions: 15,
    maxQrCodes: 30,
  },

  // ZIP safety limits
  maxFileCount: 5000,
  maxCompressionRatio: 100,
  // Extensions that block the entire deploy (dangerous server-side code)
  forbiddenExtensions: [
    '.php', '.exe', '.sh', '.py', '.cgi', '.htaccess', '.bat', '.cmd',
    '.pl', '.jsp', '.asp', '.aspx', '.rb',
  ] as string[],

  // Files/patterns silently skipped during extraction (harmless but unnecessary)
  ignoredFiles: [
    '.env', '.env.example', '.env.local', '.env.production', '.git', '.gitignore', '.npmrc', '.dockerignore',
    '.DS_Store', 'Thumbs.db', '.gitkeep', '.gitattributes',
  ] as string[],

  // Reserved slugs
  reservedSlugs: [
    'www', 'api', 'admin', 'app', 'mail', 'ftp', 'static', 'cdn',
    'billing', 'support', 'help', 'blog', 'docs', 'status', 'gallery',
    'dashboard', 'login', 'register', 'settings', 'account',
  ] as string[],

  // ЮKassa
  yookassa: {
    shopId: process.env.YOOKASSA_SHOP_ID || '',
    secretKey: process.env.YOOKASSA_SECRET_KEY || '',
    apiUrl: (process.env.YOOKASSA_API_URL || 'https://api.yookassa.ru/v3').replace(/\/$/, ''),
    vatCode: parseInt(process.env.YOOKASSA_VAT_CODE || '1', 10),
    taxSystemCode: parseInt(process.env.YOOKASSA_TAX_SYSTEM_CODE || '2', 10),
    allowTest: process.env.YOOKASSA_ALLOW_TEST === '1',
    recurringEnabled: process.env.YOOKASSA_RECURRING === '1',
  },

  // SMTP
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.yandex.ru',
    port: parseInt(process.env.SMTP_PORT || '465', 10),
    secure: (process.env.SMTP_SECURE || 'true') === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'VibeHosting <noreply@hostingvibe.ru>',
    // Local Postfix on loopback offers STARTTLS with a self-signed cert; Node rejects it and
    // every message fails ("self-signed certificate"). On loopback TLS adds nothing, so skip it
    // unless SMTP_IGNORE_TLS says otherwise.
    ignoreTls: (process.env.SMTP_IGNORE_TLS
      ?? (['127.0.0.1', 'localhost', '::1'].includes(process.env.SMTP_HOST || '') ? 'true' : 'false')) === 'true',
  },

  // Telegram bot
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    botUsername: process.env.TELEGRAM_BOT_USERNAME || 'VibeHostingBot',
  },

  // Web support chat: relays to the support bot's admin chat (send-only; polling lives in support-bot/)
  support: {
    botToken: process.env.SUPPORT_BOT_TOKEN || '',
    adminChatId: process.env.SUPPORT_ADMIN_CHAT_ID || '',
    internalSecret: process.env.SUPPORT_INTERNAL_SECRET || '',
  },

  // Server IP (for DNS A-record instructions)
  serverIp: process.env.SERVER_IP || '203.0.113.10',

  // Optional FREE-tier badge on user sites (opt-in via VIBE_FREE_BADGE=1)
  freeBadgeEnabled: process.env.VIBE_FREE_BADGE === '1',

  // Frontend URL
  frontendUrl: process.env.FRONTEND_URL || 'https://hostingvibe.ru',

  // Backend API URL (used for webhook notification URLs sent to payment providers)
  backendUrl: process.env.BACKEND_URL || 'https://api.hostingvibe.ru',


  // Centrifugo v6 (realtime for Ameli Studio)
  centrifugo: {
    apiUrl: process.env.CENTRIFUGO_API_URL || "http://127.0.0.1:8005/api",
    apiKey: process.env.CENTRIFUGO_API_KEY || "",
    tokenSecret: process.env.CENTRIFUGO_TOKEN_HMAC_SECRET || "",
    wsUrl: process.env.CENTRIFUGO_WS_URL || "wss://hostingvibe.ru/connection/websocket",
  },

  // Ameli Studio (Capy AI + sandboxed draft workspace)
  ameli: {
    baseUrl: (process.env.AMELI_AI_BASE_URL || process.env.CAPY_AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
    apiKey: process.env.AMELI_AI_API_KEY || process.env.CAPY_AI_API_KEY || "",
    flashModel: process.env.AMELI_AI_FLASH_MODEL || process.env.CAPY_AI_FLASH_MODEL || "gpt-4o-mini",
    proModel: process.env.AMELI_AI_PRO_MODEL || process.env.CAPY_AI_PRO_MODEL || "gpt-4o",
    flashCreditCost: 1,
    proCreditCost: 3,
    proMonthlyCredits: 30,
    draftsDir: safeStorageDir(process.env.DRAFTS_DIR, "/var/www/vibe-hosting/drafts", "drafts"),
    failedUploadsDir: safeStorageDir(process.env.FAILED_UPLOADS_DIR, "/var/www/vibe-hosting/failed-uploads", "failed-uploads"),
  },

  // Yandex ID OAuth
  yandexOAuth: {
    clientId: process.env.YANDEX_OAUTH_CLIENT_ID || "",
    clientSecret: process.env.YANDEX_OAUTH_CLIENT_SECRET || "",
    redirectUri: process.env.YANDEX_OAUTH_REDIRECT_URI || "https://hostingvibe.ru/api/auth/yandex/callback",
    scopes: process.env.YANDEX_OAUTH_SCOPES || "login:email login:info login:avatar",
  },

  // Nginx
  nginxSitesAvailable: '/etc/nginx/sites-available',
  nginxSitesEnabled: '/etc/nginx/sites-enabled',
  certbotWebroot: '/root/vibecode/certbot_webroot',
  adminEmail: 'admin@hostingvibe.ru',
} as const;

if (isTestEnv && (config.sitesDir.startsWith('/var/www/vibe-hosting') || config.backupsDir.startsWith('/var/www/vibe-hosting'))) {
  throw new Error(`Refusing to run tests against production storage: sitesDir=${config.sitesDir}`);
}
