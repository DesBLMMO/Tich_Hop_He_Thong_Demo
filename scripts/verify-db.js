const { openDb: openAcademicDb, SAMPLE_STUDENTS } = require('../academic-service/src/db');
const { openDb: openFinanceDb, SAMPLE_FEES } = require('../finance-service/src/db');

const results = [];

function check(code, label, actual, expected, pass) {
  results.push({ code, label, actual, expected, status: pass ? 'ĐẠT' : 'KHÔNG ĐẠT' });
}

function expectConstraintFail(db, code, label, sql, params = []) {
  try {
    db.prepare(sql).run(...params);
    check(code, label, 'LỌT QUA (không báo lỗi)', 'Bị ràng buộc DB từ chối', false);
  } catch (err) {
    check(code, label, err.message, 'Bị ràng buộc DB từ chối', true);
  }
}

function main() {
  const academicDb = openAcademicDb();
  const financeDb = openFinanceDb();

  try {

    const acadCount = academicDb.prepare('SELECT COUNT(*) AS n FROM students').get().n;
    const feeCount = financeDb.prepare('SELECT COUNT(*) AS n FROM tuition_fees').get().n;
    const payCount = financeDb.prepare('SELECT COUNT(*) AS n FROM payments').get().n;
    const fkEnabled = financeDb.prepare('PRAGMA foreign_keys').get().foreign_keys;

    check('A01', 'Số sinh viên trong academic.db', acadCount, SAMPLE_STUDENTS.length, acadCount === SAMPLE_STUDENTS.length);
    check('A02', 'Số khoản học phí trong finance.db', feeCount, SAMPLE_FEES.length, feeCount === SAMPLE_FEES.length);
    check('A03', 'Số giao dịch mẫu trong payments', payCount, '> 0', payCount > 0);
    check('A04', 'Bật PRAGMA foreign_keys ở finance.db', fkEnabled, 1, fkEnabled === 1);

    const acadIdx = academicDb.prepare("PRAGMA index_list('students')").all().map((r) => r.name);
    const feeIdx = financeDb.prepare("PRAGMA index_list('tuition_fees')").all().map((r) => r.name);
    const payIdx = financeDb.prepare("PRAGMA index_list('payments')").all().map((r) => r.name);
    const triggerRow = financeDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = 'trg_payments_no_overpay'")
      .get();

    check(
      'A05',
      'Chỉ mục students (idx_students_major & idx_students_class)',
      acadIdx.filter((n) => n.startsWith('idx_students_')).join(', '),
      'idx_students_major, idx_students_class',
      acadIdx.includes('idx_students_major') && acadIdx.includes('idx_students_class')
    );
    check(
      'A06',
      'Chỉ mục tuition_fees & payments',
      `${feeIdx.includes('idx_fees_student')} / ${payIdx.includes('idx_payments_fee')}`,
      'true / true',
      feeIdx.includes('idx_fees_student') && payIdx.includes('idx_payments_fee')
    );
    check(
      'A07',
      'Trigger trg_payments_no_overpay trên payments',
      triggerRow?.name || null,
      'trg_payments_no_overpay',
      triggerRow?.name === 'trg_payments_no_overpay'
    );

    const vnStudent = academicDb.prepare("SELECT full_name FROM students WHERE student_id = 'B22DCVT007'").get();
    check('B01', 'Tiếng Việt UTF-8 (B22DCVT007)', vnStudent?.full_name, 'Đặng Ngọc Lan', vnStudent?.full_name === 'Đặng Ngọc Lan');

    const majorCounts = Object.fromEntries(
      academicDb
        .prepare('SELECT major_code, COUNT(*) AS n FROM students GROUP BY major_code ORDER BY major_code')
        .all()
        .map((r) => [r.major_code, r.n])
    );
    const majorActual = Object.entries(majorCounts)
      .map(([k, v]) => `${k}:${v}`)
      .join(', ');
    const majorPass =
      majorCounts.CN === 7 &&
      majorCounts.AT === 4 &&
      majorCounts.VT === 2 &&
      majorCounts.PT === 1 &&
      majorCounts.KT === 1;
    check('B02', 'Phân bố sinh viên theo 5 ngành', majorActual, 'AT:4, CN:7, KT:1, PT:1, VT:2', majorPass);

    const nullGpaCount = academicDb.prepare('SELECT COUNT(*) AS n FROM students WHERE gpa IS NULL').get().n;
    const boundaryGpa = academicDb.prepare('SELECT COUNT(*) AS n FROM students WHERE gpa IN (0.0, 4.0)').get().n;
    check('B03', 'Sinh viên chưa có GPA (NULL)', nullGpaCount, 2, nullGpaCount === 2);
    check('B04', 'Sinh viên có GPA biên (0.00 & 4.00)', boundaryGpa, 2, boundaryGpa === 2);

    const academicIds = new Set(academicDb.prepare('SELECT student_id FROM students').all().map((r) => r.student_id));
    const financeIds = new Set(financeDb.prepare('SELECT DISTINCT student_id FROM tuition_fees').all().map((r) => r.student_id));
    const withoutTuition = [...academicIds].filter((id) => !financeIds.has(id)).sort();
    const orphanFees = [...financeIds].filter((id) => !academicIds.has(id));

    check(
      'B05',
      'SV có ở Academic nhưng chưa có học phí',
      withoutTuition.join(', '),
      'B25DCAT015, B25DCCN014',
      withoutTuition.join(',') === 'B25DCAT015,B25DCCN014'
    );
    check('B06', 'Khoản phí không khớp SV nào (phải rỗng)', orphanFees.length, 0, orphanFees.length === 0);

    const b21Total = financeDb
      .prepare("SELECT SUM(total_fee) AS s FROM tuition_fees WHERE student_id = 'B21DCCN001'")
      .get().s;
    check('B07', 'Tổng học phí B21DCCN001', b21Total, 20400000, b21Total === 20400000);

    const b21Remain = financeDb
      .prepare(
        `SELECT f.total_fee - COALESCE(SUM(p.amount), 0) AS remaining
         FROM tuition_fees f LEFT JOIN payments p ON p.fee_id = f.fee_id
         WHERE f.student_id = 'B21DCCN002' AND f.semester = '2025-2026_HK2'
         GROUP BY f.fee_id`
      )
      .get()?.remaining;
    check('B08', 'Số còn nợ B21DCCN002 (2025-2026_HK2)', b21Remain, 5200000, b21Remain === 5200000);

    const nonDemoEmail = academicDb
      .prepare("SELECT COUNT(*) AS n FROM students WHERE email NOT LIKE '%@demo.ptit.local'")
      .get().n;
    check('B09', 'Email ngoài tên miền @demo.ptit.local (phải 0)', nonDemoEmail, 0, nonDemoEmail === 0);

    expectConstraintFail(
      academicDb,
      'C01',
      'Chặn GPA 4.50 vượt thang 4',
      `INSERT INTO students VALUES ('B99DCCN991','Kiểm Thử 1','2004-01-01','Nam','kt991@demo.ptit.local','D99CQCN01-B','CN','Công nghệ thông tin',2024,4.50,'STUDYING')`
    );
    expectConstraintFail(
      academicDb,
      'C02',
      'Chặn mã SV chữ thường (b99dccn992)',
      `INSERT INTO students VALUES ('b99dccn992','Kiểm Thử 2','2004-01-01','Nam','kt992@demo.ptit.local','D99CQCN01-B','CN','Công nghệ thông tin',2024,3.00,'STUDYING')`
    );
    expectConstraintFail(
      academicDb,
      'C03',
      'Chặn mã ngành AT không khớp mã SV B99DCCN993',
      `INSERT INTO students VALUES ('B99DCCN993','Kiểm Thử 3','2004-01-01','Nam','kt993@demo.ptit.local','D99CQCN01-B','AT','An toàn thông tin',2024,3.00,'STUDYING')`
    );
    expectConstraintFail(
      academicDb,
      'C04',
      'Chặn trùng mã SV (PRIMARY KEY)',
      `INSERT INTO students VALUES ('B21DCCN001','Kiểm Thử 4','2004-01-01','Nam','kt994@demo.ptit.local','D99CQCN01-B','CN','Công nghệ thông tin',2024,3.00,'STUDYING')`
    );
    expectConstraintFail(
      academicDb,
      'C05',
      'Chặn trùng email (UNIQUE)',
      `INSERT INTO students VALUES ('B99DCCN995','Kiểm Thử 5','2004-01-01','Nam','annv.21cn001@demo.ptit.local','D99CQCN01-B','CN','Công nghệ thông tin',2024,3.00,'STUDYING')`
    );
    expectConstraintFail(
      academicDb,
      'C06',
      'Chặn email ngoài tên miền @demo.ptit.local',
      `INSERT INTO students VALUES ('B99DCCN996','Kiểm Thử 6','2004-01-01','Nam','kt996@gmail.com','D99CQCN01-B','CN','Công nghệ thông tin',2024,3.00,'STUDYING')`
    );
    expectConstraintFail(
      financeDb,
      'C07',
      'Chặn học kỳ sai định dạng (HK1)',
      `INSERT INTO tuition_fees (student_id, semester, description, credits, total_fee, due_date) VALUES ('B99DCCN997','HK1','Test',10,6000000,'2026-10-15')`
    );
    expectConstraintFail(
      financeDb,
      'C08',
      'Chặn học phí total_fee = 0',
      `INSERT INTO tuition_fees (student_id, semester, description, credits, total_fee, due_date) VALUES ('B99DCCN998','2025-2026_HK1','Test',10,0,'2026-10-15')`
    );
    expectConstraintFail(
      financeDb,
      'C09',
      'Chặn trùng (student_id, semester)',
      `INSERT INTO tuition_fees (student_id, semester, description, credits, total_fee, due_date) VALUES ('B21DCCN001','2025-2026_HK1','Kiểm thử trùng',10,6000000,'2025-10-15')`
    );
    expectConstraintFail(
      financeDb,
      'C10',
      'Chặn thanh toán vượt total_fee (trg_payments_no_overpay)',
      `INSERT INTO payments (fee_id, student_id, amount, method, paid_at) VALUES (4,'B21DCCN002',6000000,'CASH','2026-12-01T00:00:00Z')`
    );
    expectConstraintFail(
      financeDb,
      'C11',
      'Chặn phương thức thanh toán không hợp lệ (CRYPTO)',
      `INSERT INTO payments (fee_id, student_id, amount, method, paid_at) VALUES (4,'B21DCCN002',100000,'CRYPTO','2026-12-01T00:00:00Z')`
    );
    expectConstraintFail(
      financeDb,
      'C12',
      'Chặn thanh toán trỏ fee_id không tồn tại (FOREIGN KEY)',
      `INSERT INTO payments (fee_id, student_id, amount, method, paid_at) VALUES (999999,'B21DCCN001',100000,'CASH','2026-12-01T00:00:00Z')`
    );

    academicDb.exec('BEGIN');
    academicDb
      .prepare(
        `INSERT INTO students VALUES ('B99DCCN999','Kiểm Thử Hợp Lệ','2004-01-01','Nữ','kt999@demo.ptit.local','D99CQCN01-B','CN','Công nghệ thông tin',2024,4.00,'STUDYING')`
      )
      .run();
    const insertedCount = academicDb.prepare("SELECT COUNT(*) AS n FROM students WHERE student_id = 'B99DCCN999'").get().n;
    academicDb.exec('ROLLBACK');
    const leakedCount = academicDb.prepare("SELECT COUNT(*) AS n FROM students WHERE student_id LIKE 'B99%'").get().n;
    check(
      'D01',
      'INSERT hợp lệ được chấp nhận và ROLLBACK sạch',
      `${insertedCount} / leak=${leakedCount}`,
      '1 / leak=0',
      insertedCount === 1 && leakedCount === 0
    );

    console.table(results);
    const failed = results.filter((r) => r.status !== 'ĐẠT');
    if (failed.length > 0) {
      console.error(`\n[verify-db] CÓ ${failed.length} MỤC KHÔNG ĐẠT!`);
      process.exitCode = 1;
    } else {
      console.log(`\n[verify-db] TẤT CẢ ${results.length}/${results.length} MỤC KIỂM TRA ĐỀU ĐẠT.`);
    }
  } finally {
    academicDb.close();
    financeDb.close();
  }
}

main();
