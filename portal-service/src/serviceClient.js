async function callService({
  name,
  baseUrl,
  path,
  method = 'GET',
  body,
  headers = {},
  requestId,
  timeoutMs,
  breaker = null,
}) {
  const url = `${baseUrl}${path}`;
  const result = {
    service: name,
    method,
    url,
    outcome: null,
    http_status: null,
    duration_ms: 0,
    body: null,
    headers: {},
    error_message: null,
    circuit_state: breaker ? breaker.state : undefined,
  };

  if (breaker && !breaker.canRequest()) {
    const retrySec = Math.ceil(breaker.retryAfterMs() / 1000);
    result.outcome = 'CIRCUIT_OPEN';
    result.circuit_state = breaker.state;
    result.error_message = `Cầu dao đang NGẮT MẠCH (OPEN) để bảo vệ hệ thống — tự thử lại sau ${retrySec}s`;
    return result;
  }

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const reqHeaders = { Accept: 'application/json', ...headers };
  if (requestId) reqHeaders['X-Request-Id'] = requestId;
  if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';

  try {
    const res = await fetch(url, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    result.http_status = res.status;
    result.headers = {
      location: res.headers.get('location') || undefined,
      idempotent_replayed: res.headers.get('x-idempotent-replayed') === 'true',
    };
    try {
      const parsed = await res.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        result.outcome = 'BAD_RESPONSE';
        result.error_message = 'Phản hồi JSON không phải object hợp lệ';
        return result;
      }
      result.body = parsed;
    } catch (parseErr) {
      if (parseErr?.name === 'AbortError' || controller.signal.aborted) {
        throw parseErr;
      }
      result.outcome = 'BAD_RESPONSE';
      result.error_message = 'Phản hồi không phải JSON hợp lệ';
      return result;
    }
    if (res.ok) result.outcome = 'OK';
    else if (res.status === 404) result.outcome = 'NOT_FOUND';
    else if (res.status < 500) result.outcome = 'CLIENT_ERROR';
    else result.outcome = 'SERVER_ERROR';
    if (!res.ok) result.error_message = result.body?.error?.message || `HTTP ${res.status}`;
    return result;
  } catch (err) {
    if (err?.name === 'AbortError' || controller.signal.aborted) {
      result.outcome = 'TIMEOUT';
      result.error_message = `Không phản hồi sau ${timeoutMs} ms`;
    } else {
      result.outcome = 'UNREACHABLE';
      result.error_message = `Không kết nối được tới ${baseUrl} (${err.cause?.code || err.message})`;
    }
    return result;
  } finally {
    clearTimeout(timer);
    result.duration_ms = Date.now() - started;
    if (breaker) {
      breaker.recordOutcome(result.outcome, result.error_message);
      result.circuit_state = breaker.state;
    }
    if (process.env.LOG_ALL === 'true' || !String(path).endsWith('/health')) {
      console.log(
        `[portal] rid=${requestId || '-'} | -> ${name} ${method} ${url} | ${result.outcome} | HTTP ${result.http_status ?? '-'} | ${result.duration_ms} ms`
      );
    }
  }
}

module.exports = { callService };
