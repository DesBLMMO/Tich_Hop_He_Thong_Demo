const express = require('express');
const { sendSuccess, sendError, requireAdminKey } = require('./http');

const VALID_MODES = ['normal', 'delay', 'error', 'db_error'];

function createChaos() {
  const state = { mode: 'normal', ms: 0 };

  function middleware(req, res, next) {
    if (state.mode === 'delay') {
      return setTimeout(next, state.ms);
    }
    if (state.mode === 'error') {
      return sendError(req, res, 500, 'SIMULATED_FAILURE', 'Lỗi giả lập (chaos mode = error)');
    }
    if (state.mode === 'db_error') {
      return sendError(
        req,
        res,
        500,
        'DB_ERROR',
        'Không truy cập được cơ sở dữ liệu (giả lập chaos mode = db_error).'
      );
    }
    next();
  }

  const router = express.Router();
  router.use(requireAdminKey());

  router.get('/chaos', (req, res) => sendSuccess(req, res, state));

  router.post('/chaos', (req, res) => {
    const { mode, ms } = req.body || {};
    if (!VALID_MODES.includes(mode)) {
      return sendError(req, res, 400, 'VALIDATION_ERROR', `mode phải là một trong: ${VALID_MODES.join(', ')}`);
    }
    if (mode === 'delay' && !(Number.isInteger(ms) && ms > 0 && ms <= 60000)) {
      return sendError(req, res, 400, 'VALIDATION_ERROR', 'ms phải là số nguyên từ 1 đến 60000');
    }
    state.mode = mode;
    state.ms = mode === 'delay' ? ms : 0;
    console.log(`[chaos] Chuyển chế độ -> ${state.mode}${state.ms ? ` (${state.ms} ms)` : ''}`);
    return sendSuccess(req, res, state);
  });

  return { state, middleware, router };
}

module.exports = { createChaos };
