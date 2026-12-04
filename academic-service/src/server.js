const { loadEnv } = require('../../shared/http');
loadEnv();
const { createApp } = require('./app');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.ACADEMIC_PORT || 3001);

createApp().listen(PORT, HOST, () => {
  console.log(`[academic] Academic API đang chạy tại http://${HOST}:${PORT}  (Swagger: /docs)`);
});
