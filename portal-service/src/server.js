const { loadEnv } = require('../../shared/http');
loadEnv();
const { createApp } = require('./app');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORTAL_PORT || 3000);
const config = {
  academicUrl: (process.env.ACADEMIC_URL || 'http://localhost:3001').replace(/\/$/, ''),
  financeUrl: (process.env.FINANCE_URL || 'http://localhost:3002').replace(/\/$/, ''),
  timeoutMs: Number(process.env.UPSTREAM_TIMEOUT_MS || 3000),
  demoMode: String(process.env.DEMO_MODE ?? 'true').trim().toLowerCase() === 'true',
};

createApp(config).listen(PORT, HOST, () => {
  console.log(`[portal] Portal đang chạy tại http://localhost:${PORT}`);
  console.log(`[portal]   -> Academic API: ${config.academicUrl}`);
  console.log(`[portal]   -> Finance API : ${config.financeUrl}`);
  console.log(`[portal]   -> Timeout     : ${config.timeoutMs} ms`);
});
