const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.resolve(__dirname, '..', 'data', 'finance.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tuition_fees (
  fee_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id  TEXT    NOT NULL
                CHECK (length(student_id) = 10 AND student_id GLOB 'B[0-9][0-9]DC[A-Z][A-Z][0-9][0-9][0-9]'),
  semester    TEXT    NOT NULL
                CHECK (semester GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]_HK[1-3]'),
  description TEXT    NOT NULL CHECK (length(trim(description)) > 0),
  credits     INTEGER NOT NULL CHECK (credits > 0),
  total_fee   INTEGER NOT NULL CHECK (total_fee > 0),
  due_date    TEXT    NOT NULL
                CHECK (due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  UNIQUE (student_id, semester)
);
CREATE INDEX IF NOT EXISTS idx_fees_student ON tuition_fees(student_id);

CREATE TABLE IF NOT EXISTS payments (
  payment_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  fee_id          INTEGER NOT NULL REFERENCES tuition_fees(fee_id),
  student_id      TEXT    NOT NULL
                    CHECK (length(student_id) = 10 AND student_id GLOB 'B[0-9][0-9]DC[A-Z][A-Z][0-9][0-9][0-9]'),
  amount          INTEGER NOT NULL CHECK (amount > 0),
  method          TEXT    NOT NULL CHECK (method IN ('CASH','BANK_TRANSFER','CARD')),
  note            TEXT,
  idempotency_key TEXT    UNIQUE,
  paid_at         TEXT    NOT NULL CHECK (length(trim(paid_at)) > 0)
);
CREATE INDEX IF NOT EXISTS idx_payments_fee ON payments(fee_id);

CREATE TRIGGER IF NOT EXISTS trg_payments_no_overpay
BEFORE INSERT ON payments
BEGIN
  SELECT CASE
    WHEN (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE fee_id = NEW.fee_id) + NEW.amount
         > (SELECT total_fee FROM tuition_fees WHERE fee_id = NEW.fee_id)
    THEN RAISE(ABORT, 'CHECK constraint failed: paid_amount exceeds total_fee')
  END;
END;`;

const SAMPLE_FEES = [
  [1,  'B21DCCN001', '2025-2026_HK1', 'Học phí học kỳ 1 năm học 2025-2026', 18, 10800000, '2025-10-15', 10800000, 'BANK_TRANSFER'],
  [2,  'B21DCCN001', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 16,  9600000, '2026-03-15',  9600000, 'BANK_TRANSFER'],
  [3,  'B21DCCN002', '2025-2026_HK1', 'Học phí học kỳ 1 năm học 2025-2026', 18, 10800000, '2025-10-15', 10800000, 'CARD'],
  [4,  'B21DCCN002', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 17, 10200000, '2026-03-15',  5000000, 'BANK_TRANSFER'],
  [5,  'B21DCCN003', '2025-2026_HK1', 'Học phí học kỳ 1 năm học 2025-2026', 15,  9000000, '2025-10-15',        0, null],
  [6,  'B21DCAT004', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 19, 11400000, '2026-03-15', 11400000, 'CARD'],
  [7,  'B21DCAT005', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 18, 10800000, '2026-03-15',  4000000, 'CASH'],
  [8,  'B22DCCN006', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 20, 12000000, '2026-03-15',        0, null],
  [9,  'B22DCVT007', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 17, 10200000, '2026-03-15', 10200000, 'BANK_TRANSFER'],
  [10, 'B22DCPT008', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 16,  9600000, '2026-03-15',  3000000, 'CASH'],
  [11, 'B20DCCN009', '2024-2025_HK2', 'Học phí học kỳ 2 năm học 2024-2025', 10,  6000000, '2025-03-15',  6000000, 'CASH'],
  [12, 'B22DCKT010', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 18, 10800000, '2026-03-15',        0, null],
  [13, 'B23DCCN011', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 21, 12600000, '2026-03-15', 12600000, 'CARD'],
  [14, 'B23DCAT012', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 15,  9000000, '2026-12-31',        0, null],
  [15, 'B23DCVT013', '2025-2026_HK2', 'Học phí học kỳ 2 năm học 2025-2026', 19, 11400000, '2026-03-15', 11400000, 'BANK_TRANSFER'],

];

function seed(db) {
  db.exec('DROP TABLE IF EXISTS payments; DROP TABLE IF EXISTS tuition_fees;');
  db.exec(SCHEMA);
  const insertFee = db.prepare(
    `INSERT INTO tuition_fees (fee_id, student_id, semester, description, credits, total_fee, due_date)
     VALUES (?,?,?,?,?,?,?)`
  );
  const insertPayment = db.prepare(
    `INSERT INTO payments (fee_id, student_id, amount, method, note, paid_at) VALUES (?,?,?,?,?,?)`
  );
  db.exec('BEGIN');
  for (const [feeId, sid, sem, desc, credits, totalFee, due, paid, method] of SAMPLE_FEES) {
    insertFee.run(feeId, sid, sem, desc, credits, totalFee, due);
    if (paid > 0) {
      const paidAt = new Date(new Date(due).getTime() - 10 * 86400000).toISOString();
      insertPayment.run(feeId, sid, paid, method, 'Dữ liệu mẫu', paidAt);
    }
  }
  db.exec('COMMIT');
  return SAMPLE_FEES.length;
}

function ping(db) {
  try {
    const row = db.prepare('SELECT 1 AS ok').get();
    return row?.ok === 1;
  } catch {
    return false;
  }
}

function openDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='tuition_fees'").get();

  if (existing && !existing.sql?.includes('total_fee')) {
    seed(db);
    return db;
  }
  db.exec(SCHEMA);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM tuition_fees').get();
  if (n < SAMPLE_FEES.length) seed(db);
  return db;
}

module.exports = { openDb, seed, ping, DB_PATH, SAMPLE_FEES };
