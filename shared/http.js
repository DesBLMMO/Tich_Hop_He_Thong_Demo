const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

function loadEnv() {
  const envFile = path.resolve(__dirname, '..', '.env');
  if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  }
}

const MAX_INPUT_LENGTH = 50;
const STUDENT_ID_REGEX = /^B\d{2}DC[A-Z]{2}\d{3}$/;
const MAJOR_CODE_REGEX = /^[A-Z]{2}$/;
const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{1,64}$/;
const SEMESTER_REGEX = /^\d{4}-\d{4}_HK[1-3]$/;
const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'CARD'];

function normalizeStudentId(raw) {
  if (raw === undefined || raw === null) {
    return { value: '', valid: false, message: 'Mã sinh viên không được để trống.' };
  }
  if (typeof raw !== 'string') {
    return { value: '', valid: false, message: 'Mã sinh viên phải là chuỗi ký tự.' };
  }
  if (raw.length > MAX_INPUT_LENGTH) {
    return {
      value: raw.slice(0, MAX_INPUT_LENGTH),
      valid: false,
      message: `Mã sinh viên quá dài (tối đa ${MAX_INPUT_LENGTH} ký tự).`,
    };
  }
  const value = raw.trim().toUpperCase();
  if (!value) {
    return { value, valid: false, message: 'Mã sinh viên không được để trống.' };
  }
  if (!STUDENT_ID_REGEX.test(value)) {
    return {
      value,
      valid: false,
      message: 'Mã sinh viên không đúng định dạng. Định dạng đúng: B + 2 số + DC + 2 chữ + 3 số, ví dụ B21DCCN001.',
    };
  }
  return { value, valid: true, message: null };
}

function validateMajorCode(raw) {
  if (typeof raw !== 'string') {
    return { value: null, error: 'Mã ngành phải là chuỗi ký tự.' };
  }
  if (raw.length > MAX_INPUT_LENGTH) {
    return { value: null, error: `Mã ngành quá dài (tối đa ${MAX_INPUT_LENGTH} ký tự).` };
  }
  const value = raw.trim().toUpperCase();
  if (!MAJOR_CODE_REGEX.test(value)) {
    return { value: null, error: 'Mã ngành phải gồm đúng 2 chữ cái, ví dụ CN, AT, VT.' };
  }
  return { value, error: null };
}

function validateSemester(raw) {
  if (typeof raw !== 'string') {
    return { value: null, error: 'Học kỳ phải là chuỗi ký tự.' };
  }
  if (raw.length > MAX_INPUT_LENGTH) {
    return { value: null, error: `Học kỳ quá dài (tối đa ${MAX_INPUT_LENGTH} ký tự).` };
  }
  const value = raw.trim().toUpperCase();
  if (!value || !SEMESTER_REGEX.test(value)) {
    return { value: null, error: 'Học kỳ không đúng định dạng YYYY-YYYY_HKn, ví dụ 2025-2026_HK1.' };
  }
  const [startYear, endYear] = value.slice(0, 9).split('-').map(Number);
  if (endYear !== startYear + 1) {
    return { value: null, error: 'Năm kết thúc học kỳ phải lớn hơn năm bắt đầu đúng 1 năm, ví dụ 2025-2026_HK1.' };
  }
  return { value, error: null };
}

function validateFilterText(raw, fieldName) {
  if (typeof raw !== 'string') {
    return { value: null, error: `${fieldName} phải là chuỗi ký tự` };
  }
  if (raw.length > MAX_INPUT_LENGTH) {
    return { value: null, error: `${fieldName} quá dài (tối đa ${MAX_INPUT_LENGTH} ký tự)` };
  }
  if (/[\r\n\x00-\x1f]/.test(raw)) {
    return { value: null, error: `${fieldName} chứa ký tự điều khiển không hợp lệ` };
  }
  const value = raw.trim();
  if (!value) {
    return { value: null, error: `${fieldName} không được để trống khi truyền tham số` };
  }
  return { value, error: null };
}

function validatePaymentPayload(body, rawIdemHeader) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      value: null,
      errors: [{ field: 'body', message: 'Body phải là JSON object chứa fee_id, amount, method' }],
    };
  }
  const { fee_id, amount, method, note } = body;
  const rawKey = rawIdemHeader ?? body.idempotency_key;
  const idempotency_key = rawKey !== undefined && rawKey !== null ? String(rawKey).trim() : null;

  const errors = [];
  if (!Number.isInteger(fee_id) || fee_id <= 0) {
    errors.push({ field: 'fee_id', message: 'fee_id phải là số nguyên dương' });
  }
  if (!Number.isInteger(amount) || amount <= 0) {
    errors.push({ field: 'amount', message: 'amount phải là số nguyên dương (VND)' });
  }
  if (!PAYMENT_METHODS.includes(method)) {
    errors.push({ field: 'method', message: `method phải là ${PAYMENT_METHODS.join(' | ')}` });
  }
  if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > 200)) {
    errors.push({ field: 'note', message: 'note là chuỗi tối đa 200 ký tự' });
  }
  if (idempotency_key !== null && (idempotency_key.length === 0 || idempotency_key.length > 100)) {
    errors.push({ field: 'Idempotency-Key', message: 'Idempotency-Key phải từ 1 đến 100 ký tự' });
  }
  return {
    value: { fee_id, amount, method, note, idempotency_key },
    errors,
  };
}

function meta(req) {
  return { request_id: req.requestId, timestamp: new Date().toISOString() };
}

function sendSuccess(req, res, data, status = 200, extra = {}) {
  res.set('Cache-Control', 'no-store');
  return res.status(status).json({ success: true, data, ...extra, meta: meta(req) });
}

function sendError(req, res, status, code, message, details, extra = {}) {
  res.set('Cache-Control', 'no-store');
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return res.status(status).json({ success: false, error, ...extra, meta: meta(req) });
}

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

class DatabaseError extends Error {
  constructor(publicMessage = 'Không truy cập được cơ sở dữ liệu.', cause = null) {
    super(cause?.message || publicMessage);
    this.name = 'DatabaseError';
    this.publicMessage = publicMessage;
    this.cause = cause;
  }
}

function requestId() {
  return (req, res, next) => {
    const incoming = (req.get('X-Request-Id') || '').trim();
    req.requestId = SAFE_REQUEST_ID_REGEX.test(incoming) ? incoming : crypto.randomUUID();
    res.set('X-Request-Id', req.requestId);
    next();
  };
}

function requestLogger(serviceName) {
  const SKIP = /\/health$|^\/docs|^\/openapi|\.(css|js|png|ico|html)$|^\/$/;
  return (req, res, next) => {
    if (process.env.LOG_ALL !== 'true' && SKIP.test(req.path)) return next();
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const time = new Date().toLocaleTimeString('vi-VN', { hour12: false });
      const safeUrl = String(req.originalUrl || req.path).replace(/[\r\n]/g, '');
      console.log(
        `[${serviceName}] ${time} | rid=${req.requestId} | ${req.method} ${safeUrl} -> ${res.statusCode} (${ms.toFixed(1)} ms)`
      );
    });
    next();
  };
}

function requireAdminKey() {
  return (req, res, next) => {
    const expected = process.env.ADMIN_KEY || 'demo-admin-key';
    if (req.get('X-Admin-Key') !== expected) {
      return sendError(req, res, 401, 'UNAUTHORIZED', 'Thiếu hoặc sai header X-Admin-Key');
    }
    next();
  };
}

function methodNotAllowedHandler(routeSpecs) {
  return (req, res, next) => {
    const matched = routeSpecs.find((spec) => spec.pattern.test(req.path));
    if (!matched) return next();
    res.set('Allow', matched.methods.join(', '));
    return sendError(
      req,
      res,
      405,
      'METHOD_NOT_ALLOWED',
      `Endpoint ${req.path} không hỗ trợ phương thức ${req.method}. Hỗ trợ: ${matched.methods.join(', ')}.`
    );
  };
}

function notFoundHandler() {
  return (req, res) =>
    sendError(req, res, 404, 'ROUTE_NOT_FOUND', `Không tồn tại endpoint ${req.method} ${req.originalUrl}`);
}

function errorHandler(serviceName) {
  return (err, req, res, next) => {
    if (err instanceof ApiError) {
      return sendError(req, res, err.status, err.code, err.message, err.details);
    }
    if (err instanceof DatabaseError || String(err?.code || '').startsWith('ERR_SQLITE')) {
      console.error(`[${serviceName}] rid=${req.requestId} | DB_ERROR |`, err.message);
      return sendError(
        req,
        res,
        500,
        'DB_ERROR',
        err.publicMessage || `Không truy cập được CSDL ${serviceName}.`
      );
    }
    if (err.type === 'entity.parse.failed') {
      return sendError(req, res, 400, 'INVALID_JSON', 'Body của request không phải JSON hợp lệ');
    }
    console.error(`[${serviceName}] Lỗi không mong muốn:`, err);
    return sendError(req, res, 500, 'INTERNAL_ERROR', 'Lỗi hệ thống, vui lòng thử lại sau');
  };
}

module.exports = {
  loadEnv,
  MAX_INPUT_LENGTH,
  STUDENT_ID_REGEX,
  MAJOR_CODE_REGEX,
  SAFE_REQUEST_ID_REGEX,
  SEMESTER_REGEX,
  PAYMENT_METHODS,
  normalizeStudentId,
  validateMajorCode,
  validateSemester,
  validateFilterText,
  validatePaymentPayload,
  sendSuccess,
  sendError,
  ApiError,
  DatabaseError,
  requestId,
  requestLogger,
  requireAdminKey,
  methodNotAllowedHandler,
  notFoundHandler,
  errorHandler,
};
