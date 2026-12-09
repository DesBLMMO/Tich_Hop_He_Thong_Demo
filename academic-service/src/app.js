const path = require('node:path');
const express = require('express');
const {
  normalizeStudentId, validateMajorCode, validateFilterText, sendSuccess, sendError,
  DatabaseError, requestId, requestLogger, requireAdminKey, methodNotAllowedHandler,
  notFoundHandler, errorHandler,
} = require('../../shared/http');
const { createChaos } = require('../../shared/chaos');
const { mountDocs } = require('../../shared/docs');
const { openDb, seed, ping } = require('./db');

const SERVICE = 'academic';

const ROUTE_SPECS = [
  { pattern: /^\/health\/?$/, methods: ['GET'] },
  { pattern: /^\/admin\/chaos\/?$/, methods: ['GET', 'POST'] },
  { pattern: /^\/admin\/reset\/?$/, methods: ['POST'] },
  { pattern: /^\/api\/v1\/students\/?$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/students\/[^/]+\/?$/, methods: ['GET'] },
];

function toStudentDto(row) {
  return {
    student_id: row.student_id,
    full_name: row.full_name,
    date_of_birth: row.date_of_birth,
    gender: row.gender,
    email: row.email,
    class_name: row.class_name,
    major_code: row.major_code,
    major_name: row.major_name,
    enrollment_year: row.enrollment_year,
    gpa: row.gpa === null ? null : Math.round(Number(row.gpa) * 100) / 100,
    status: row.status,
  };
}

function parsePositiveInt(value, fallback) {
  if (value === undefined) return fallback;
  return /^\d+$/.test(String(value)) ? Number(value) : NaN;
}

function runDb(fn) {
  try {
    return fn();
  } catch (err) {
    throw new DatabaseError('Không truy cập được CSDL Academic.', err);
  }
}

function createApp(db = openDb()) {
  const app = express();
  const chaos = createChaos();
  const startedAt = Date.now();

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
        service: 'academic-service',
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
    sendSuccess(req, res, { message: 'Đã khôi phục dữ liệu mẫu', students: count });
  });

  const api = express.Router();
  api.use(chaos.middleware);

  api.get('/students', (req, res) => {
    let majorFilter = null;
    if (req.query.major !== undefined) {
      const checked = validateMajorCode(req.query.major);
      if (checked.error) {
        return sendError(req, res, 400, 'INVALID_MAJOR', checked.error, [{ field: 'major', value: req.query.major }]);
      }
      majorFilter = checked.value;
    }

    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 20);
    const errors = [];
    if (!(page >= 1)) errors.push({ field: 'page', message: 'page phải là số nguyên >= 1' });
    if (!(limit >= 1 && limit <= 100)) errors.push({ field: 'limit', message: 'limit phải là số nguyên từ 1 đến 100' });

    let status = null;
    if (req.query.status !== undefined) {
      if (typeof req.query.status !== 'string') {
        errors.push({ field: 'status', message: 'status phải là chuỗi ký tự STUDYING | SUSPENDED | GRADUATED' });
      } else {
        status = req.query.status.trim().toUpperCase();
        if (!['STUDYING', 'SUSPENDED', 'GRADUATED'].includes(status)) {
          errors.push({ field: 'status', message: 'status phải là STUDYING | SUSPENDED | GRADUATED' });
        }
      }
    }

    let classNameFilter = null;
    if (req.query.class_name !== undefined) {
      const checked = validateFilterText(req.query.class_name, 'class_name');
      if (checked.error) errors.push({ field: 'class_name', message: checked.error });
      else classNameFilter = checked.value.toUpperCase();
    }

    if (errors.length) return sendError(req, res, 400, 'VALIDATION_ERROR', 'Tham số truy vấn không hợp lệ', errors);

    const where = [];
    const params = [];
    if (majorFilter) { where.push('major_code = ?'); params.push(majorFilter); }
    if (classNameFilter) { where.push('class_name = ?'); params.push(classNameFilter); }
    if (status) { where.push('status = ?'); params.push(status); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { total, rows } = runDb(() => ({
      total: db.prepare(`SELECT COUNT(*) AS total FROM students ${whereSql}`).get(...params).total,
      rows: db
        .prepare(`SELECT * FROM students ${whereSql} ORDER BY student_id LIMIT ? OFFSET ?`)
        .all(...params, limit, (page - 1) * limit),
    }));

    return sendSuccess(req, res, rows.map(toStudentDto), 200, {
      count: rows.length,
      filters: { major: majorFilter, class_name: classNameFilter, status: status || null },
      pagination: { page, limit, total, total_pages: Math.ceil(total / limit) },
    });
  });

  api.get('/students/:student_id', (req, res) => {
    const { value: studentId, valid, message } = normalizeStudentId(req.params.student_id);
    if (!valid) {
      return sendError(req, res, 400, 'INVALID_STUDENT_ID', message,
        [{ field: 'student_id', value: req.params.student_id }]);
    }
    const row = runDb(() => db.prepare('SELECT * FROM students WHERE student_id = ?').get(studentId));
    if (!row) {
      return sendError(req, res, 404, 'STUDENT_NOT_FOUND', `Không tìm thấy sinh viên có mã ${studentId}.`);
    }
    return sendSuccess(req, res, toStudentDto(row));
  });

  app.use('/api/v1', api);
  app.use(methodNotAllowedHandler(ROUTE_SPECS));
  app.use(notFoundHandler());
  app.use(errorHandler(SERVICE));
  return app;
}

module.exports = { createApp };
