const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.resolve(__dirname, '..', 'data', 'academic.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS students (
  student_id      TEXT PRIMARY KEY
                    CHECK (length(student_id) = 10 AND student_id GLOB 'B[0-9][0-9]DC[A-Z][A-Z][0-9][0-9][0-9]'),
  full_name       TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  date_of_birth   TEXT NOT NULL
                    CHECK (date_of_birth GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  gender          TEXT NOT NULL CHECK (gender IN ('Nam','Nữ')),
  email           TEXT NOT NULL UNIQUE CHECK (email LIKE '%@demo.ptit.local'),
  class_name      TEXT NOT NULL CHECK (length(trim(class_name)) > 0),
  major_code      TEXT NOT NULL CHECK (length(major_code) = 2 AND major_code = substr(student_id, 6, 2)),
  major_name      TEXT NOT NULL CHECK (length(trim(major_name)) > 0),
  enrollment_year INTEGER NOT NULL CHECK (enrollment_year >= 2000 AND enrollment_year <= 2100),
  gpa             REAL CHECK (gpa IS NULL OR (gpa >= 0.0 AND gpa <= 4.0)),
  status          TEXT NOT NULL CHECK (status IN ('STUDYING','SUSPENDED','GRADUATED'))
);
CREATE INDEX IF NOT EXISTS idx_students_major ON students(major_code);
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_name);`;

const SAMPLE_STUDENTS = [
  ['B21DCCN001', 'Nguyễn Văn An',   '2003-03-15', 'Nam', 'annv.21cn001@demo.ptit.local',   'D21CQCN01-B', 'CN', 'Công nghệ thông tin',          2021, 3.45, 'STUDYING'],
  ['B21DCCN002', 'Trần Thị Bình',   '2003-07-22', 'Nữ',  'binhtt.21cn002@demo.ptit.local', 'D21CQCN01-B', 'CN', 'Công nghệ thông tin',          2021, 3.12, 'STUDYING'],
  ['B21DCCN003', 'Lê Hoàng Cường',  '2003-11-02', 'Nam', 'cuonglh.21cn003@demo.ptit.local','D21CQCN02-B', 'CN', 'Công nghệ thông tin',          2021, 2.05, 'SUSPENDED'],
  ['B21DCAT004', 'Phạm Minh Dũng',  '2003-01-30', 'Nam', 'dungpm.21at004@demo.ptit.local', 'D21CQAT01-B', 'AT', 'An toàn thông tin',            2021, 3.78, 'STUDYING'],
  ['B21DCAT005', 'Hoàng Thu Hà',    '2003-09-09', 'Nữ',  'haht.21at005@demo.ptit.local',   'D21CQAT01-B', 'AT', 'An toàn thông tin',            2021, 2.90, 'STUDYING'],
  ['B22DCCN006', 'Vũ Đức Huy',      '2004-04-18', 'Nam', 'huyvd.22cn006@demo.ptit.local',  'D22CQCN03-B', 'CN', 'Công nghệ thông tin',          2022, 3.01, 'STUDYING'],
  ['B22DCVT007', 'Đặng Ngọc Lan',   '2004-06-25', 'Nữ',  'landn.22vt007@demo.ptit.local',  'D22CQVT01-B', 'VT', 'Kỹ thuật Điện tử viễn thông',  2022, 3.55, 'STUDYING'],
  ['B22DCPT008', 'Bùi Quang Minh',  '2004-12-01', 'Nam', 'minhbq.22pt008@demo.ptit.local', 'D22CQPT02-B', 'PT', 'Công nghệ đa phương tiện',     2022, 2.67, 'STUDYING'],
  ['B20DCCN009', 'Ngô Thị Ngọc',    '2002-02-14', 'Nữ',  'ngocnt.20cn009@demo.ptit.local', 'D20CQCN04-B', 'CN', 'Công nghệ thông tin',          2020, 3.20, 'GRADUATED'],
  ['B22DCKT010', 'Đỗ Thành Phát',   '2004-08-08', 'Nam', 'phatdt.22kt010@demo.ptit.local', 'D22CQKT01-B', 'KT', 'Kế toán',                      2022, 2.40, 'STUDYING'],
  ['B23DCCN011', 'Trương Mỹ Linh',  '2005-03-03', 'Nữ',  'linhtm.23cn011@demo.ptit.local', 'D23CQCN02-B', 'CN', 'Công nghệ thông tin',          2023, 4.00, 'STUDYING'],
  ['B23DCAT012', 'Phan Quốc Bảo',   '2005-10-11', 'Nam', 'baopq.23at012@demo.ptit.local',  'D23CQAT02-B', 'AT', 'An toàn thông tin',            2023, 0.00, 'STUDYING'],
  ['B23DCVT013', 'Mai Xuân Trường', '2005-12-24', 'Nam', 'truongmx.23vt013@demo.ptit.local','D23CQVT01-B','VT', 'Kỹ thuật Điện tử viễn thông',  2023, 2.75, 'STUDYING'],
  ['B25DCCN014', 'Trịnh Mai Quỳnh', '2007-05-05', 'Nữ',  'quynhtm.25cn014@demo.ptit.local','D25CQCN01-B', 'CN', 'Công nghệ thông tin',          2025, null, 'STUDYING'],
  ['B25DCAT015', 'Lý Gia Sơn',      '2007-10-20', 'Nam', 'sonlg.25at015@demo.ptit.local',  'D25CQAT01-B', 'AT', 'An toàn thông tin',            2025, null, 'STUDYING'],
];

function seed(db) {
  db.exec('DROP TABLE IF EXISTS students;');
  db.exec(SCHEMA);
  const insert = db.prepare(`INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  db.exec('BEGIN');
  for (const row of SAMPLE_STUDENTS) insert.run(...row);
  db.exec('COMMIT');
  return SAMPLE_STUDENTS.length;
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
  const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='students'").get();

  if (existing && !existing.sql?.includes('demo.ptit.local')) {
    seed(db);
    return db;
  }
  db.exec(SCHEMA);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM students').get();
  if (n < SAMPLE_STUDENTS.length) seed(db);
  return db;
}

module.exports = { openDb, seed, ping, DB_PATH, SAMPLE_STUDENTS };
