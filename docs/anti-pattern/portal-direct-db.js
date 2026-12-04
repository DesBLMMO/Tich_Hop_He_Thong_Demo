const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const studentId = process.argv[2] || 'B21DCCN002';

const db = new DatabaseSync(path.resolve(__dirname, '../../finance-service/data/finance.db'));

const rows = db.prepare(`
  SELECT f.fee_id, f.semester, f.description, f.total_fee, COALESCE(SUM(p.amount),0) AS paid
  FROM tuition_fees f LEFT JOIN payments p ON p.fee_id = f.fee_id
  WHERE f.student_id = ? GROUP BY f.fee_id`).all(studentId);

console.table(rows.map((r) => ({ ...r, status: r.paid >= r.total_fee ? 'PAID' : 'UNPAID' })));
