const SUCCESS_OUTCOMES = ['OK', 'NOT_FOUND'];
const isFailure = (r) => !SUCCESS_OUTCOMES.includes(r.outcome);

function sourceInfo(r) {
  const info = {
    url: r.url,
    outcome: r.outcome,
    http_status: r.http_status,
    duration_ms: r.duration_ms,
    error: r.error_message,
  };
  if (r.circuit_state) info.circuit_state = r.circuit_state;
  return info;
}

function aggregate(studentId, academic, finance, cache = null, semester = null) {
  const sources = { academic: sourceInfo(academic), finance: sourceInfo(finance) };
  const tuitionCacheKey = `tuition:${studentId}:${semester || 'ALL'}`;

  if (cache) {
    if (academic.outcome === 'OK') cache.set(`student:${studentId}`, academic.body.data);
    if (finance.outcome === 'OK') cache.set(tuitionCacheKey, finance.body.data);
    if (finance.outcome === 'NOT_FOUND') cache.delete(tuitionCacheKey);
  }

  if (academic.outcome === 'NOT_FOUND') {
    return {
      status: 404,
      error: { code: 'STUDENT_NOT_FOUND', message: `Không tìm thấy sinh viên có mã ${studentId}.` },
      extra: { sources },
    };
  }

  if (isFailure(academic)) {
    if (isFailure(finance)) {
      return {
        status: 503,
        error: {
          code: 'SERVICES_UNAVAILABLE',
          message: 'Cả dịch vụ Đào tạo và Tài chính đều không phản hồi. Vui lòng thử lại sau.',
        },
        extra: { sources },
      };
    }
    const timeout = academic.outcome === 'TIMEOUT';
    return {
      status: timeout ? 504 : 502,
      error: {
        code: timeout ? 'ACADEMIC_TIMEOUT' : 'ACADEMIC_SERVICE_UNAVAILABLE',
        message: `Không lấy được thông tin sinh viên từ dịch vụ Đào tạo: ${academic.error_message}`,
      },
      extra: {
        sources,
        partial_data: { tuition: finance.outcome === 'OK' ? finance.body.data : null },
      },
    };
  }

  const warnings = [];
  const notices = [];
  let tuition = null;
  let tuitionMeta = { from_cache: false, cached_at: null };

  if (finance.outcome === 'OK') {
    tuition = finance.body.data;
  } else if (finance.outcome === 'NOT_FOUND') {
    notices.push({
      service: 'finance',
      code: 'NO_TUITION_RECORD',
      message: semester
        ? `Sinh viên chưa có khoản học phí nào trong học kỳ ${semester}.`
        : 'Sinh viên chưa có khoản học phí nào trong hệ thống Tài chính.',
    });
  } else {

    const cachedTuition = cache ? cache.get(tuitionCacheKey) : null;
    if (cachedTuition) {
      tuition = cachedTuition.data;
      tuitionMeta = { from_cache: true, cached_at: cachedTuition.cached_at };
    }
    warnings.push({
      service: 'finance',
      code: `FINANCE_${finance.outcome}`,
      message: cachedTuition
        ? `Dịch vụ Học phí gián đoạn (${finance.error_message}) — đang hiển thị dữ liệu lưu đệm lúc ${new Date(cachedTuition.cached_at).toLocaleTimeString('vi-VN', { hour12: false })}.`
        : `Dịch vụ Học phí tạm thời không khả dụng: ${finance.error_message}`,
    });
  }

  return {
    status: 200,
    data: { student_id: studentId, student: academic.body.data, tuition },
    extra: {
      partial: warnings.length > 0,
      tuition_meta: tuitionMeta,
      warnings,
      notices,
      sources,
    },
  };
}

module.exports = { aggregate };
