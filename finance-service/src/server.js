const { loadEnv } = require('../../shared/http');
loadEnv();
const { createApp } = require('./app');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.FINANCE_PORT || 3002);

createApp().listen(PORT, HOST, () => {
  console.log(`[finance] Finance API đang chạy tại http://${HOST}:${PORT}  (Swagger: /docs)`);
});
