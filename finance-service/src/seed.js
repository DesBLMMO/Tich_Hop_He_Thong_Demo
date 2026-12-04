const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { seed, DB_PATH } = require('./db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
const count = seed(db);
db.close();
console.log(`[finance] Đã tạo ${count} khoản học phí mẫu -> ${DB_PATH}`);
