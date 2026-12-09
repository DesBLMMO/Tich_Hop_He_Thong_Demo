const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const {
  normalizeStudentId, validateSemester, validatePaymentPayload, sendSuccess, sendError,
  requestId, requestLogger, methodNotAllowedHandler, notFoundHandler, errorHandler,
} = require('../../shared/http');
const { mountDocs } = require('../../shared/docs');
const { callService } = require('./serviceClient');
const { aggregate } = require('./aggregator');
const { CircuitBreaker, FallbackCache } = require('./resilience');

const SERVICE = 'portal';

const ROUTE_SPECS = [
  { pattern: /^\/$/, methods: ['GET', 'HEAD'] },
  { pattern: /^\/lookup\/?$/, methods: ['POST'] },
  { pattern: /^\/api\/v1\/portal\/lookup\/?$/, methods: ['POST'] },
  { pattern: /^\/api\/v1\/portal\/students\/[^/]+\/overview\/?$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/portal\/students\/[^/]+\/payments\/?$/, methods: ['POST'] },
  { pattern: /^\/api\/v1\/portal\/health\/?$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/portal\/demo\/chaos\/?$/, methods: ['POST'] },
  { pattern: /^\/api\/v1\/portal\/demo\/reset\/?$/, methods: ['POST'] },
];

function createApp(config) {
  const {
    academicUrl,
    financeUrl,
    timeoutMs,
    adminKey = process.env.ADMIN_KEY || 'demo-admin-key',
    demoMode = String(process.env.DEMO_MODE ?? 'true').trim().toLowerCase() === 'true',
    cbFailureThreshold = Number(process.env.CB_FAILURE_THRESHOLD || 3),
    cbCooldownMs = Number(process.env.CB_COOLDOWN_MS || 15000),
    cacheTtlMs = Number(process.env.CACHE_TTL_MS || 10 * 60 * 1000),
  } = config;

  function requireDemoMode(req, res, next) {
    if (!demoMode) {
      return sendError(req, res, 403, 'DEMO_MODE_DISABLED', 'Chức năng demo đang tắt (DEMO_MODE=false).');
    }
    next();
  }

  const breakers = {
    academic: new CircuitBreaker('academic', { failureThreshold: cbFailureThreshold, cooldownMs: cbCooldownMs }),
    finance: new CircuitBreaker('finance', { failureThreshold: cbFailureThreshold, cooldownMs: cbCooldownMs }),
  };
  const cache = new FallbackCache({ ttlMs: cacheTtlMs });

  const app = express();
  app.disable('x-powered-by');
  app.use(requestId());
  app.use(requestLogger(SERVICE));
  app.use(express.json());
  app.use(express.static(path.resolve(__dirname, '..', 'public')));
  mountDocs(app, path.resolve(__dirname, '..', 'openapi.yaml'));

  const api = express.Router();

  async function runOverviewLookup(req, res, { rawStudentId, rawSemester, bypassCache }) {
    const { value: studentId, valid, message } = normalizeStudentId(rawStudentId);

    if (!valid) {
      return sendError(req, res, 400, 'INVALID_STUDENT_ID', message,
        [{ field: 'student_id', value: rawStudentId ?? null }]);
    }

    let semester = null;
    if (rawSemester !== undefined && rawSemester !== null && rawSemester !== '') {
      const checked = validateSemester(rawSemester);
      if (checked.error) {
        return sendError(req, res, 400, 'INVALID_SEMESTER', checked.error,
          [{ field: 'semester', value: rawSemester }]);
      }
      semester = checked.value;
    }

    const started = Date.now();
    const common = { requestId: req.requestId, timeoutMs };
    const encodedId = encodeURIComponent(studentId);
    const financePath = semester
      ? `/api/v1/tuitions/${encodedId}?semester=${encodeURIComponent(semester)}`
      : `/api/v1/tuitions/${encodedId}`;

    const [academic, finance] = await Promise.all([
      callService({
        ...common,
        name: 'academic',
        baseUrl: academicUrl,
        path: `/api/v1/students/${encodedId}`,
        breaker: breakers.academic,
      }),
      callService({
        ...common,
        name: 'finance',
        baseUrl: financeUrl,
        path: financePath,
        breaker: breakers.finance,
      }),
    ]);

    const result = aggregate(studentId, academic, finance, bypassCache ? null : cache, semester);
    res.set('X-Total-Duration-Ms', String(Date.now() - started));
    if (result.error) {
      return sendError(req, res, result.status, result.error.code, result.error.message, undefined, result.extra);
    }
    return sendSuccess(req, res, result.data, result.status, result.extra);
  }

  api.get('/students/:student_id/overview', (req, res) =>
    runOverviewLookup(req, res, {
      rawStudentId: req.params.student_id,
      rawSemester: req.query.semester,
      bypassCache: req.query.bypass_cache === 'true',
    })
  );

  function handlePostLookup(req, res) {
    if (!req.is('application/json') || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return sendError(
        req,
        res,
        400,
        'INVALID_REQUEST_BODY',
        'Body phải là JSON object, ví dụ {"student_id": "B21DCCN001"}, với header Content-Type: application/json.'
      );
    }
    return runOverviewLookup(req, res, {
      rawStudentId: req.body.student_id,
      rawSemester: req.body.semester,
      bypassCache: req.body.bypass_cache === true,
    });
  }
  api.post('/lookup', handlePostLookup);

  api.post('/students/:student_id/payments', async (req, res) => {
    const { value: studentId, valid, message } = normalizeStudentId(req.params.student_id);
    if (!valid) {
      return sendError(req, res, 400, 'INVALID_STUDENT_ID', message,
        [{ field: 'student_id', value: req.params.student_id }]);
    }

    const { value, errors } = validatePaymentPayload(req.body, req.get('Idempotency-Key'));
    if (errors.length) {
      return sendError(req, res, 400, 'VALIDATION_ERROR', 'Dữ liệu thanh toán không hợp lệ', errors);
    }
    const { fee_id, amount, method, note, idempotency_key } = value;
    const idemKey = idempotency_key || crypto.randomUUID();
    res.set('Idempotency-Key', idemKey);

    const finance = await callService({
      name: 'finance',
      method: 'POST',
      baseUrl: financeUrl,
      path: `/api/v1/tuitions/${encodeURIComponent(studentId)}/payments`,
      body: { fee_id, amount, method, note },
      headers: { 'Idempotency-Key': idemKey },
      requestId: req.requestId,
      timeoutMs,
      breaker: breakers.finance,
    });

    const sources = {
      finance: {
        url: finance.url,
        outcome: finance.outcome,
        http_status: finance.http_status,
        duration_ms: finance.duration_ms,
        circuit_state: finance.circuit_state,
        error: finance.error_message,
      },
    };

    if (finance.outcome === 'OK') {

      cache.deleteByPrefix(`tuition:${studentId}:`);
      if (finance.headers.idempotent_replayed) res.set('X-Idempotent-Replayed', 'true');
      if (finance.headers.location) res.set('Location', finance.headers.location);
      return sendSuccess(req, res, finance.body.data, finance.http_status, { sources });
    }

    if (finance.outcome === 'NOT_FOUND' || finance.outcome === 'CLIENT_ERROR') {
      const upstreamErr = finance.body?.error || { code: 'FINANCE_ERROR', message: finance.error_message };
      return sendError(req, res, finance.http_status, upstreamErr.code, upstreamErr.message, upstreamErr.details, {
        sources,
        idempotency_key: idemKey,
      });
    }

    if (finance.outcome === 'CIRCUIT_OPEN') {
      return sendError(req, res, 503, 'FINANCE_CIRCUIT_OPEN', finance.error_message, undefined, {
        sources,
        idempotency_key: idemKey,
      });
    }
    if (finance.outcome === 'TIMEOUT') {
      return sendError(req, res, 504, 'FINANCE_TIMEOUT',
        `Dịch vụ Tài chính không phản hồi sau ${timeoutMs} ms. Bạn có thể gửi lại với cùng Idempotency-Key mà không lo bị trừ tiền 2 lần.`,
        undefined, { sources, idempotency_key: idemKey });
    }
    return sendError(req, res, 502, 'FINANCE_SERVICE_UNAVAILABLE',
      `Không thực hiện được giao dịch tại dịch vụ Tài chính: ${finance.error_message}`,
      undefined, { sources, idempotency_key: idemKey });
  });

  api.get('/health', async (req, res) => {
    const common = { requestId: req.requestId, timeoutMs: Math.min(timeoutMs, 1500), path: '/health' };
    const [academic, finance] = await Promise.all([
      callService({ ...common, name: 'academic', baseUrl: academicUrl }),
      callService({ ...common, name: 'finance', baseUrl: financeUrl }),
    ]);
    const up = [academic, finance].filter((r) => r.outcome === 'OK').length;
    const fmt = (r, brk) => ({
      url: r.url.replace('/health', ''),
      status: r.outcome === 'OK' ? 'UP' : (r.body?.data?.status || 'DOWN'),
      database: r.body?.data?.database || (r.outcome === 'OK' ? 'UP' : 'DOWN'),
      outcome: r.outcome,
      http_status: r.http_status,
      duration_ms: r.duration_ms,
      chaos: r.body?.data?.chaos || null,
      circuit: brk.snapshot(),
    });
    return sendSuccess(req, res, {
      service: 'portal-service',
      status: up === 2 ? 'UP' : up === 1 ? 'DEGRADED' : 'DOWN',
      demo_mode: demoMode,
      timeout_ms: timeoutMs,
      cache: cache.stats(),
      dependencies: {
        academic: fmt(academic, breakers.academic),
        finance: fmt(finance, breakers.finance),
      },
    });
  });

  api.post('/demo/chaos', requireDemoMode, async (req, res) => {
    const { target, mode, ms, reset_circuit = true } = req.body || {};
    if (!['academic', 'finance'].includes(target)) {
      return sendError(req, res, 400, 'VALIDATION_ERROR', 'target phải là academic hoặc finance');
    }
    const baseUrl = target === 'academic' ? academicUrl : financeUrl;
    const r = await callService({
      name: target,
      method: 'POST',
      baseUrl,
      path: '/admin/chaos',
      body: { mode, ms },
      headers: { 'X-Admin-Key': adminKey },
      requestId: req.requestId,
      timeoutMs: 2000,
    });
    if (r.outcome !== 'OK') {
      return sendError(req, res, r.http_status || 502, 'CHAOS_CONTROL_FAILED',
        `Không đặt được chế độ ${mode} cho ${target}: ${r.error_message}`);
    }
    if (mode === 'normal' && reset_circuit !== false) {
      breakers[target].reset();
    }
    return sendSuccess(req, res, {
      target,
      chaos: r.body.data,
      circuit: breakers[target].snapshot(),
    });
  });

  api.post('/demo/reset', requireDemoMode, async (req, res) => {
    const {
      clear_cache = true,
      reset_circuits = true,
      reset_chaos = false,
      reset_data = false,
    } = req.body || {};

    if (clear_cache) cache.clear();
    if (reset_circuits) {
      breakers.academic.reset();
      breakers.finance.reset();
    }

    const upstream = {};
    if (reset_chaos) {
      const [ca, cf] = await Promise.all([
        callService({ name: 'academic', method: 'POST', baseUrl: academicUrl, path: '/admin/chaos', body: { mode: 'normal' }, headers: { 'X-Admin-Key': adminKey }, requestId: req.requestId, timeoutMs: 2000 }),
        callService({ name: 'finance', method: 'POST', baseUrl: financeUrl, path: '/admin/chaos', body: { mode: 'normal' }, headers: { 'X-Admin-Key': adminKey }, requestId: req.requestId, timeoutMs: 2000 }),
      ]);
      upstream.chaos = { academic: ca.outcome, finance: cf.outcome };
    }
    if (reset_data) {
      const [da, df] = await Promise.all([
        callService({ name: 'academic', method: 'POST', baseUrl: academicUrl, path: '/admin/reset', headers: { 'X-Admin-Key': adminKey }, requestId: req.requestId, timeoutMs: 3000 }),
        callService({ name: 'finance', method: 'POST', baseUrl: financeUrl, path: '/admin/reset', headers: { 'X-Admin-Key': adminKey }, requestId: req.requestId, timeoutMs: 3000 }),
      ]);
      upstream.data = { academic: da.outcome, finance: df.outcome };
    }

    return sendSuccess(req, res, {
      cache: cache.stats(),
      circuits: { academic: breakers.academic.snapshot(), finance: breakers.finance.snapshot() },
      upstream,
    });
  });

  app.post('/lookup', handlePostLookup);
  app.use('/api/v1/portal', api);
  app.use(methodNotAllowedHandler(ROUTE_SPECS));
  app.use(notFoundHandler());
  app.use(errorHandler(SERVICE));
  return app;
}

module.exports = { createApp };
