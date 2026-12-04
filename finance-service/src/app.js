const path = require('node:path');
const express = require('express');
const {
  normalizeStudentId, validateSemester, validatePaymentPayload, sendSuccess, sendError,
  DatabaseError, requestId, requestLogger, requireAdminKey, methodNotAllowedHandler,
  notFoundHandler, errorHandler,
} = require('../../shared/http');
const { createChaos } = require('../../shared/chaos');
const { mountDocs } = require('../../shared/docs');
const { openDb, seed, ping } = require('./db');

const SERVICE = 'finance';

const ROUTE_SPECS = [
  { pattern: /^\/health\/?$/, methods: ['GET'] },
  { pattern: /^\/admin\/chaos\/?$/, methods: ['GET', 'POST'] },
  { pattern: /^\/admin\/reset\/?$/, methods: ['POST'] },
  { pattern: /^\/api\/v1\/tuitions\/[^/]+\/?$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/tuitions\/[^/]+\/payments\/?$/, methods: ['POST'] },
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function paymentStatus(totalFee, paidAmount) {
  if (paidAmount >= totalFee) return 'PAID';
  return paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
}

function runDb(fn) {
  try {
    return fn();
  } catch (err) {
    throw new DatabaseError('Không truy cập được CSDL Finance.', err);
  }
}

function createApp(db = openDb()) {
  const app = express();
  const chaos = createChaos();
  const startedAt = Date.now();

  const stmt = {
    feesByStudent: db.prepare(`
      SELECT f.*, COALESCE(SUM(p.amount), 0) AS paid_amount
      FROM tuition_fees f LEFT JOIN payments p ON p.fee_id = f.fee_id
      WHERE f.student_id = ? AND (? IS NULL OR f.semester = ?)
      GROUP BY f.fee_id ORDER BY f.semester, f.fee_id`),
    feeById: db.prepare(`
      SELECT f.*, COALESCE(SUM(p.amount), 0) AS paid_amount
      FROM tuition_fees f LEFT JOIN payments p ON p.fee_id = f.fee_id
      WHERE f.fee_id = ? GROUP BY f.fee_id`),
    paymentsByFee: db.prepare(
      'SELECT payment_id, amount, method, note, idempotency_key, paid_at FROM payments WHERE fee_id = ? ORDER BY paid_at'),
    paymentByIdemKey: db.prepare(
      'SELECT * FROM payments WHERE idempotency_key = ?'),
    studentHasFees: db.prepare('SELECT 1 FROM tuition_fees WHERE student_id = ? LIMIT 1'),
    insertPayment: db.prepare(
      'INSERT INTO payments (fee_id, student_id, amount, method, note, idempotency_key, paid_at) VALUES (?,?,?,?,?,?,?)'),
  };

  function toPaymentDto(p) {
    return {
      payment_id: p.payment_id,
      amount: p.amount,
      method: p.method,
      note: p.note,
      idempotency_key: p.idempotency_key || null,
      paid_at: p.paid_at,
    };
  }

  function toFeeDto(row) {
    const paid = Number(row.paid_amount);
    const total = Number(row.total_fee);
    return {
      fee_id: row.fee_id,
      semester: row.semester,
      description: row.description,
      credits: row.credits,
      total_fee: total,
      paid_amount: paid,
      remaining_amount: Math.max(total - paid, 0),
      due_date: row.due_date,
      status: paymentStatus(total, paid),
      is_overdue: paid < total && row.due_date < today(),
      payments: stmt.paymentsByFee.all(row.fee_id).map(toPaymentDto),
    };
  }

  app.disable('x-powered-by');
  app.use(requestId());
  app.use(requestLogger(SERVICE));
  app.use(express.json());

  mountDocs(app, path.resolve(__dirname, '..', 'openapi.yaml'));

  app.get('/health', (req, res) => {
    const dbUp = chaos.state.mode !== 'db_error' && ping(db);
    return sendSuccess(
      req,
      res,
      {
        service: 'finance-service',
        status: dbUp ? 'UP' : 'DEGRADED',
        database: dbUp ? 'UP' : 'DOWN',
        uptime_seconds: Math.round((Date.now() - startedAt) / 1000),
        chaos: chaos.state,
      },
      dbUp ? 200 : 503
    );
  });

  app.use('/admin', chaos.router);
  app.post('/admin/reset', requireAdminKey(), (req, res) => {
    const count = runDb(() => seed(db));
    sendSuccess(req, res, { message: 'Đã khôi phục dữ liệu mẫu', fees: count });
  });

  const api = express.Router();
  api.use(chaos.middleware);

  api.param('student_id', (req, res, next, raw) => {
    const { value, valid, message } = normalizeStudentId(raw);
    if (!valid) {
      return sendError(req, res, 400, 'INVALID_STUDENT_ID', message, [{ field: 'student_id', value: raw }]);
    }
    req.studentId = value;
    next();
  });

  api.get('/tuitions/:student_id', (req, res) => {
    let semester = null;
    if (req.query.semester !== undefined) {
      const checked = validateSemester(req.query.semester);
      if (checked.error) {
        return sendError(req, res, 400, 'INVALID_SEMESTER', checked.error,
          [{ field: 'semester', value: req.query.semester }]);
      }
      semester = checked.value;
    }

    const rows = runDb(() => stmt.feesByStudent.all(req.studentId, semester, semester));
    if (rows.length === 0) {
      const where = semester ? ` trong học kỳ ${semester}` : '';
      return sendError(req, res, 404, 'TUITION_NOT_FOUND', `Không có khoản học phí nào của mã ${req.studentId}${where}.`);
    }
    const items = runDb(() => rows.map(toFeeDto));
    const totalFee = items.reduce((s, f) => s + f.total_fee, 0);
    const totalPaid = items.reduce((s, f) => s + Math.min(f.paid_amount, f.total_fee), 0);
    return sendSuccess(req, res, {
      student_id: req.studentId,
      semester_filter: semester,
      summary: {
        item_count: items.length,
        total_fee: totalFee,
        total_paid: totalPaid,
        total_remaining: totalFee - totalPaid,
        overdue_count: items.filter((f) => f.is_overdue).length,
        currency: 'VND',
      },
      items,
    });
  });

  api.post('/tuitions/:student_id/payments', (req, res) => {
    const { value, errors } = validatePaymentPayload(req.body, req.get('Idempotency-Key'));
    if (errors.length) {
      return sendError(req, res, 400, 'VALIDATION_ERROR', 'Dữ liệu thanh toán không hợp lệ', errors);
    }
    const { fee_id, amount, method, note, idempotency_key } = value;

    if (idempotency_key) {
      const existing = runDb(() => stmt.paymentByIdemKey.get(idempotency_key));
      if (existing) {
        if (
          existing.student_id !== req.studentId ||
          existing.fee_id !== fee_id ||
          existing.amount !== amount ||
          existing.method !== method
        ) {
          return sendError(
            req, res, 409, 'IDEMPOTENCY_KEY_CONFLICT',
            `Idempotency-Key '${idempotency_key}' đã được sử dụng cho một giao dịch có tham số khác`
          );
        }
        res.set('X-Idempotent-Replayed', 'true');
        return sendSuccess(req, res, {
          payment_id: existing.payment_id,
          student_id: existing.student_id,
          fee_id: existing.fee_id,
          amount: existing.amount,
          method: existing.method,
          idempotency_key,
          idempotent_replayed: true,
          fee: runDb(() => toFeeDto(stmt.feeById.get(existing.fee_id))),
        }, 200);
      }
    }

    const hasFees = runDb(() => stmt.studentHasFees.get(req.studentId));
    if (!hasFees) {
      return sendError(req, res, 404, 'TUITION_NOT_FOUND', `Không có dữ liệu học phí của sinh viên ${req.studentId}.`);
    }
    const fee = runDb(() => stmt.feeById.get(fee_id));
    if (!fee || fee.student_id !== req.studentId) {
      return sendError(req, res, 404, 'FEE_NOT_FOUND', `Khoản phí ${fee_id} không thuộc sinh viên ${req.studentId}.`);
    }
    const remaining = fee.total_fee - fee.paid_amount;
    if (remaining <= 0) {
      return sendError(req, res, 409, 'FEE_ALREADY_PAID', `Khoản phí ${fee_id} đã được thanh toán đầy đủ.`);
    }
    if (amount > remaining) {
      return sendError(req, res, 422, 'AMOUNT_EXCEEDS_OUTSTANDING',
        `Số tiền ${amount} vượt quá số còn nợ ${remaining}.`, [{ field: 'amount', max: remaining }]);
    }

    const { payment_id, updatedFee } = runDb(() => {
      const { lastInsertRowid } = stmt.insertPayment.run(
        fee_id, req.studentId, amount, method, note ?? null, idempotency_key, new Date().toISOString());
      return { payment_id: Number(lastInsertRowid), updatedFee: toFeeDto(stmt.feeById.get(fee_id)) };
    });
    res.location(`/api/v1/tuitions/${req.studentId}/payments/${payment_id}`);
    return sendSuccess(req, res, {
      payment_id,
      student_id: req.studentId,
      fee_id,
      amount,
      method,
      idempotency_key,
      idempotent_replayed: false,
      fee: updatedFee,
    }, 201);
  });

  app.use('/api/v1', api);
  app.use(methodNotAllowedHandler(ROUTE_SPECS));
  app.use(notFoundHandler());
  app.use(errorHandler(SERVICE));
  return app;
}

module.exports = { createApp };
