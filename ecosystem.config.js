module.exports = {
  apps: [
    {
      name: 'vibe-backend',
      cwd: '/root/vibecode/vibe-hosting/backend',
      script: 'dist/index.js',
      max_memory_restart: '512M',
      exp_backoff_restart_delay: 100,
      wait_ready: false,
      env: {
        NODE_ENV: 'production',
        PORT: 7001,
        HOST: '127.0.0.1',
        YOOKASSA_VAT_CODE: '1',
        YOOKASSA_TAX_SYSTEM_CODE: '2',
        YOOKASSA_ALLOW_TEST: '0',
        YOOKASSA_RECURRING: '0',
        // Other secrets load from backend/.env via dotenv
        UPLOAD_DIR: '/var/www/vibe-hosting/uploads',
        SITES_DIR: '/var/www/vibe-hosting/sites',
        BACKUPS_DIR: '/var/www/vibe-hosting/backups',
        CORS_ORIGINS: '["https://hostingvibe.ru","http://localhost:7002","http://localhost:3000"]',
      },
    },
    {
      name: 'vibe-frontend',
      cwd: '/root/vibecode/vibe-hosting/frontend',
      script: 'node_modules/.bin/next',
      args: 'start -p 7002 -H 127.0.0.1',
      max_memory_restart: '512M',
      exp_backoff_restart_delay: 100,
      env: {
        NODE_ENV: 'production',
        PORT: 7002,
        NEXT_PUBLIC_API_URL: 'https://hostingvibe.ru/api',
        NEXT_PUBLIC_SITE_URL: 'https://hostingvibe.ru',
      },
    },
    {
      name: 'vibe-support-bot',
      cwd: '/root/vibecode/vibe-hosting/support-bot',
      script: 'index.js',
      max_memory_restart: '128M',
      exp_backoff_restart_delay: 100,
      env: {
        NODE_ENV: 'production',
        SUPPORT_BOT_TOKEN: process.env.SUPPORT_BOT_TOKEN || '',
        ADMIN_SECRET: process.env.ADMIN_SECRET || '',
      },
    },
    {
      // BullMQ worker — обрабатывает деплоях из очереди 'vibe-deploys'.
      // Раньше processDeploy() вызывался fire-and-forget прямо из HTTP-handler'а
      // и блокировал event loop на execSync('npm ci'). Теперь worker — отдельный
      // процесс, restart его НЕ убивает HTTP-API, и stalled jobs восстанавливаются.
      name: 'vibe-deploy-worker',
      cwd: '/root/vibecode/vibe-hosting/backend',
      script: 'dist/workers/deploy-worker.js',
      max_memory_restart: '1536M',  // build шаг (npm ci) может потреблять много памяти
      exp_backoff_restart_delay: 200,
      kill_timeout: 60_000,  // дать активному деплою закончить при SIGTERM (до 60с)
      env: {
        NODE_ENV: 'production',
        // Те же env-vars что и у backend — worker зовёт processDeploy(), которая
        // использует UPLOAD_DIR/SITES_DIR/BACKUPS_DIR + DATABASE_URL/REDIS_URL из .env
        UPLOAD_DIR: '/var/www/vibe-hosting/uploads',
        SITES_DIR: '/var/www/vibe-hosting/sites',
        BACKUPS_DIR: '/var/www/vibe-hosting/backups',
      },
    },
  ],
};
