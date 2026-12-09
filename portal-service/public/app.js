const STUDENT_ID_REGEX = /^B\d{2}DC[A-Z]{2}\d{3}$/;
const $ = (id) => document.getElementById(id);

const LABELS = {
  studentStatus: {
    STUDYING: ['Đang học', 'b-ok'],
    SUSPENDED: ['Bảo lưu', 'b-bad'],
    GRADUATED: ['Đã tốt nghiệp', 'b-purple'],
  },
  feeStatus: {
    PAID: ['Đã đóng đủ', 'b-ok'],
    PARTIAL: ['Đóng một phần', 'b-warn'],
    UNPAID: ['Chưa đóng', 'b-warn'],
  },
  outcome: {
    OK: ['Phản hồi tốt', 'b-ok'],
    NOT_FOUND: ['Không có dữ liệu', 'b-info'],
    TIMEOUT: ['Quá thời gian chờ', 'b-bad'],
    UNREACHABLE: ['Không kết nối được', 'b-bad'],
    SERVER_ERROR: ['Trả lỗi 5xx', 'b-bad'],
    CLIENT_ERROR: ['Trả lỗi 4xx', 'b-bad'],
    BAD_RESPONSE: ['Dữ liệu lỗi', 'b-bad'],
    CIRCUIT_OPEN: ['⚡ Ngắt mạch (OPEN)', 'b-purple'],
  },
};

let currentStudentId = null;
let currentFees = [];
let activePayFee = null;

const escapeHtml = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = (n) => (n == null ? '—' : Number(n).toLocaleString('vi-VN') + ' ₫');
const date = (s) => {
  if (!s) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split('-').reverse().join('/');
  return new Date(s).toLocaleDateString('vi-VN');
};
const newKey = (prefix = 'pay') =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function validateInput(raw) {
  const value = raw.trim().toUpperCase();
  if (!value) return { value, error: 'Vui lòng nhập mã sinh viên.' };
  if (!STUDENT_ID_REGEX.test(value)) {
    return { value, error: 'Mã sinh viên gồm 10 ký tự: B + 2 số + DC + 2 chữ + 3 số (ví dụ B21DCCN001).' };
  }
  return { value, error: null };
}

function showFieldError(msg) {
  $('fieldError').textContent = msg || '';
  $('fieldError').hidden = !msg;
  $('studentId').classList.toggle('invalid', !!msg);
}

async function search(rawId) {
  showFieldError(null);
  const { value, error } = validateInput(rawId);
  if (error && !$('skipClientValidation').checked) {
    showFieldError(error);
    return;
  }
  const id = value || rawId || ' ';
  $('studentId').value = id.trim().toUpperCase();

  const params = new URLSearchParams();
  if ($('bypassCache').checked) params.set('bypass_cache', 'true');
  const semester = $('semesterFilter')?.value;
  if (semester) params.set('semester', semester);
  const qs = params.toString() ? `?${params.toString()}` : '';

  $('submitBtn').disabled = true;
  $('submitBtn').textContent = 'Đang tra cứu...';
  $('result').hidden = false;
  $('statusLine').innerHTML = '<span class="spinner"></span> Portal đang gọi song song Academic API và Finance API…';
  $('alerts').innerHTML = '';
  ['studentCard', 'tuitionCard', 'cacheBadge'].forEach((c) => ($(c).hidden = true));
  $('sourcesSummary').innerHTML = '';
  $('liveDiagram').innerHTML = '';

  const started = performance.now();
  try {
    const res = await fetch(`/api/v1/portal/students/${encodeURIComponent(id)}/overview${qs}`, {
      headers: { Accept: 'application/json' },
    });
    const body = await res.json();
    render(res, body, Math.round(performance.now() - started), id);
    refreshHealth();
  } catch (err) {
    $('statusLine').innerHTML = '';
    $('alerts').innerHTML = alertBox('error', 'Không kết nối được tới Portal', err.message);
  } finally {
    $('submitBtn').disabled = false;
    $('submitBtn').textContent = 'Tra cứu';
  }
}

function alertBox(type, title, message) {
  return `<div class="alert ${type}"><strong>${escapeHtml(title)}</strong>${escapeHtml(message)}</div>`;
}

function render(res, body, ms, queriedId) {
  const cls = `s${String(res.status)[0]}`;
  const reqId = res.headers.get('X-Request-Id') || body.meta?.request_id || '';

  $('statusLine').innerHTML =
    `<span class="http-pill ${cls}">HTTP ${res.status}</span>` +
    `<span>${body.success ? 'Thành công' : escapeHtml(body.error?.code)}</span>` +
    `<span>· Tổng thời gian: <b>${ms} ms</b></span>` +
    (body.partial ? '<span>· <b style="color:var(--warn)">Chế độ suy giảm nhẹ nhàng (Partial)</b></span>' : '') +
    (reqId
      ? `<span>· X-Request-Id: <button type="button" class="copy-id-btn" data-copy="${escapeHtml(reqId)}" title="Bấm để sao chép toàn bộ mã truy vết">${escapeHtml(reqId)}</button></span>`
      : '');

  const copyBtn = $('statusLine').querySelector('.copy-id-btn');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(reqId);
      copyBtn.textContent = '✓ Đã chép: ' + reqId.slice(0, 12) + '…';
      setTimeout(() => (copyBtn.textContent = reqId), 1500);
    });
  }

  let alerts = '';
  if (!body.success) alerts += alertBox(res.status >= 500 ? 'error' : 'warning', errorTitle(res.status), body.error?.message);
  (body.warnings || []).forEach((w) => {
    const title = w.code === 'FINANCE_CIRCUIT_OPEN'
      ? '⚡ Cầu dao Finance đang NGẮT MẠCH (Circuit Breaker = OPEN)'
      : '⚠️ Kết quả chưa đầy đủ: một dịch vụ đang gặp sự cố';
    alerts += alertBox('warning', title, w.message);
  });
  (body.notices || []).forEach((n) => (alerts += alertBox('info', 'Thông báo', n.message)));
  $('alerts').innerHTML = alerts;

  renderSourcesSummary(body.sources);
  renderLiveDiagram(queriedId, res.status, ms, body.sources, body.tuition_meta);

  if (body.data?.student) {
    currentStudentId = body.data.student_id;
    renderStudent(body.data.student);
  } else {
    currentStudentId = null;
  }

  const tuition = body.data?.tuition ?? body.partial_data?.tuition;
  if (tuition) {
    renderTuition(tuition, body.tuition_meta);
  }

  $('rawJson').textContent = JSON.stringify(body, null, 2);
}

function errorTitle(status) {
  return {
    400: 'Dữ liệu đầu vào không hợp lệ',
    404: 'Không tìm thấy dữ liệu',
    405: 'Phương thức HTTP không được hỗ trợ',
    502: 'Dịch vụ Đào tạo gặp lỗi (Bad Gateway)',
    503: 'Hệ thống tạm thời gián đoạn (Service Unavailable)',
    504: 'Dịch vụ Đào tạo không phản hồi kịp (Gateway Timeout)',
  }[status] || 'Có lỗi xảy ra';
}

function renderSourcesSummary(sources) {
  if (!sources) {
    $('sourcesSummary').innerHTML = '<div><b>Portal:</b> <span class="badge b-warn">Từ chối sớm (400)</span> Không gọi Academic / Finance</div>';
    return;
  }
  $('sourcesSummary').innerHTML = Object.entries(sources)
    .map(([name, s]) => {
      const [label, cls] = LABELS.outcome[s.outcome] || [s.outcome, 'b-info'];
      const title = name.charAt(0).toUpperCase() + name.slice(1);
      return `<div><b>${title}:</b> <span class="badge ${cls}">${escapeHtml(label)}</span> <span>HTTP ${s.http_status ?? '-'} · ${s.duration_ms} ms</span></div>`;
    })
    .join('');
}

function renderLiveDiagram(queriedId, portalStatus, totalMs, sources, tuitionMeta) {
  if (!sources) {
    $('liveDiagram').innerHTML = `
      <div class="diag-node"><b>Trình duyệt</b><small>Nhập "${escapeHtml(queriedId)}"</small></div>
      <div class="diag-arrow">──▶</div>
      <div class="diag-node portal"><b>Portal</b><small style="color:var(--bad);font-weight:600">HTTP 400 · Chặn ngay</small></div>
      <div class="diag-arrow" style="color:var(--muted)">✕</div>
      <div class="diag-branches">
        <div class="diag-branch warn">
          <b>Không gọi dịch vụ phía sau</b>
          <small>Tham số đầu vào sai định dạng nên Portal từ chối ngay tại biên để tiết kiệm tài nguyên mạng.</small>
        </div>
      </div>`;
    return;
  }

  const branchHtml = (label, s, isFinance) => {
    const css =
      s.outcome === 'OK' ? 'ok'
      : s.outcome === 'NOT_FOUND' ? 'warn'
      : s.outcome === 'CIRCUIT_OPEN' ? 'circuit'
      : 'fail';
    const [outLabel] = LABELS.outcome[s.outcome] || [s.outcome];
    const cbCls = s.circuit_state === 'OPEN' ? 'OPEN' : s.circuit_state === 'HALF_OPEN' ? 'HALF_OPEN' : '';
    const cbBadge = s.circuit_state ? `<span class="cb-pill ${cbCls}">CB: ${s.circuit_state}</span>` : '';
    const cacheTag = isFinance && tuitionMeta?.from_cache
      ? `<span class="cache-badge">📦 Bù bằng Fallback Cache</span>`
      : '';
    return `
      <div class="diag-branch ${css}">
        <div class="diag-branch-top">
          <span><b>${label}</b> ${cbBadge} ${cacheTag}</span>
          <span class="outcome-tag ${css}">${s.http_status ? 'HTTP ' + s.http_status + ' · ' : ''}${escapeHtml(outLabel)} (${s.duration_ms} ms)</span>
        </div>
        <div class="diag-branch-url">
          <code>GET ${escapeHtml(s.url)}</code>
        </div>
        ${s.error && s.outcome !== 'NOT_FOUND' ? `<div style="font-size:12px;color:var(--bad)">${escapeHtml(s.error)}</div>` : ''}
      </div>`;
  };

  $('liveDiagram').innerHTML = `
    <div class="diag-node">
      <b>Trình duyệt</b>
      <small>Tra cứu ${escapeHtml(queriedId)}</small>
    </div>
    <div class="diag-arrow">──▶</div>
    <div class="diag-node portal">
      <b>Portal</b>
      <small>HTTP ${portalStatus} · ${totalMs} ms<br/>Promise.all song song</small>
    </div>
    <div class="diag-arrow">══▶</div>
    <div class="diag-branches">
      ${branchHtml('Academic API', sources.academic, false)}
      ${branchHtml('Finance API', sources.finance, true)}
    </div>`;
}

function renderStudent(s) {
  const rows = [
    ['Mã sinh viên', s.student_id],
    ['Họ và tên', s.full_name],
    ['Ngày sinh', date(s.date_of_birth)],
    ['Giới tính', s.gender],
    ['Lớp', s.class_name],
    ['Ngành', `${s.major_name} (${s.major_code})`],
    ['Email', s.email],
    ['Năm nhập học', s.enrollment_year],
    ['Điểm TB tích lũy', s.gpa == null ? 'Chưa có' : Number(s.gpa).toFixed(2)],
  ];
  const [stLabel, stCls] = LABELS.studentStatus[s.status] || [s.status, 'b-info'];
  $('studentInfo').innerHTML =
    rows.map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v ?? '—')}</dd>`).join('') +
    `<dt>Tình trạng</dt><dd><span class="badge ${stCls}">${escapeHtml(stLabel)}</span></dd>`;
  $('studentCard').hidden = false;
}

function renderTuition(t, tuitionMeta) {
  currentFees = t.items || [];
  const fromCache = !!tuitionMeta?.from_cache;
  if (fromCache) {
    const at = new Date(tuitionMeta.cached_at).toLocaleTimeString('vi-VN', { hour12: false });
    $('cacheBadge').textContent = `📦 Đang hiển thị bản lưu dự phòng (Fallback Cache lúc ${at})`;
    $('cacheBadge').hidden = false;
  } else {
    $('cacheBadge').hidden = true;
  }

  const s = t.summary;
  $('tuitionSummary').innerHTML = `
    <div class="total"><span>Tổng phải đóng</span><b>${vnd(s.total_fee)}</b></div>
    <div class="total green"><span>Đã đóng</span><b>${vnd(s.total_paid)}</b></div>
    <div class="total ${s.total_remaining > 0 ? 'red' : 'green'}"><span>Còn nợ</span><b>${vnd(s.total_remaining)}</b></div>
    <div class="total ${s.overdue_count > 0 ? 'red' : ''}"><span>Khoản quá hạn</span><b>${s.overdue_count}</b></div>`;

  $('feeRows').innerHTML = currentFees
    .map((f) => {
      const canPay = f.remaining_amount > 0 && currentStudentId;
      const [label, cls] = LABELS.feeStatus[f.status] || [f.status, 'b-info'];
      const statusBadge = `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
      const overdueBadge = f.is_overdue ? `<span class="badge b-bad">Quá hạn</span>` : '';
      return `<tr>
        <td>${escapeHtml(f.semester)}</td>
        <td>${escapeHtml(f.description)}</td>
        <td class="num">${f.credits ?? '—'}</td>
        <td class="num">${vnd(f.total_fee)}</td>
        <td class="num">${vnd(f.paid_amount)}</td>
        <td class="num">${vnd(f.remaining_amount)}</td>
        <td>${date(f.due_date)}</td>
        <td>${statusBadge}${overdueBadge}</td>
        <td>${canPay ? `<button type="button" class="pay-btn" data-fee-id="${f.fee_id}">Đóng phí</button>` : '<span style="color:var(--muted)">Hoàn tất</span>'}</td>
      </tr>`;
    })
    .join('');

  $('feeRows').querySelectorAll('.pay-btn').forEach((btn) =>
    btn.addEventListener('click', () => openPayModal(Number(btn.dataset.feeId)))
  );
  $('tuitionCard').hidden = false;
}

function openPayModal(feeId) {
  const fee = currentFees.find((f) => f.fee_id === feeId);
  if (!fee || !currentStudentId) return;
  activePayFee = fee;

  $('payModalDesc').textContent =
    `${currentStudentId} · ${fee.semester} · Còn nợ: ${vnd(fee.remaining_amount)}`;
  const suggested = Math.min(1000000, fee.remaining_amount);
  $('payAmount').value = suggested;
  $('payIdemKey').value = newKey(`portal-${currentStudentId.toLowerCase()}-f${fee.fee_id}`);
  $('payFeedback').innerHTML = '';

  const amounts = [];
  if (fee.remaining_amount > 1000000) amounts.push([1000000, '1.000.000 ₫']);
  if (fee.remaining_amount > 2000000) amounts.push([2000000, '2.000.000 ₫']);
  amounts.push([fee.remaining_amount, `Đóng hết nợ (${vnd(fee.remaining_amount)})`]);
  $('quickAmounts').innerHTML = amounts
    .map(([val, label]) => `<button type="button" class="chip quick-amt" data-amt="${val}">${label}</button>`)
    .join('');
  $('quickAmounts').querySelectorAll('.quick-amt').forEach((b) =>
    b.addEventListener('click', () => {
      $('payAmount').value = b.dataset.amt;
    })
  );

  $('payModal').hidden = false;
}

async function submitPayment() {
  if (!activePayFee || !currentStudentId) return;
  const amount = Number($('payAmount').value);
  const method = $('payMethod').value;
  const note = `Đóng học phí qua Portal (${activePayFee.semester})`;
  const idemKey = $('payIdemKey').value.trim();

  $('paySubmitBtn').disabled = true;
  $('payFeedback').innerHTML = '<div class="status-line"><span class="spinner"></span> Đang xử lý thanh toán…</div>';

  try {
    const res = await fetch(`/api/v1/portal/students/${encodeURIComponent(currentStudentId)}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({ fee_id: activePayFee.fee_id, amount, method, note }),
    });
    const body = await res.json();
    const replayed = res.headers.get('X-Idempotent-Replayed') === 'true' || body.data?.idempotent_replayed;

    if (res.status === 201) {
      $('payModalDesc').textContent =
        `${currentStudentId} · ${activePayFee.semester} · Còn nợ: ${vnd(body.data.fee.remaining_amount)}`;
      $('payFeedback').innerHTML = alertBox(
        'success',
        'Xác nhận đã đóng học phí thành công',
        `Mã giao dịch #${body.data.payment_id} · Đã đóng ${vnd(amount)} · Còn nợ: ${vnd(body.data.fee.remaining_amount)}.`
      );
      await search(currentStudentId);
    } else if (res.status === 200 && replayed) {
      $('payFeedback').innerHTML = alertBox(
        'error',
        'Lỗi: Mã giao dịch đã được sử dụng (không trừ tiền)',
        `Giao dịch #${body.data.payment_id} đã được xử lý trước đó nên hệ thống không trừ tiền lần 2. Bấm "Sinh mã mới" nếu muốn đóng tiếp.`
      );
    } else {
      $('payFeedback').innerHTML = alertBox(
        'error',
        'Không thể thanh toán',
        body.error?.message || 'Giao dịch thất bại.'
      );
    }
    refreshHealth();
  } catch (err) {
    $('payFeedback').innerHTML = alertBox('error', 'Lỗi kết nối Portal', err.message);
  } finally {
    $('paySubmitBtn').disabled = false;
    $('payFeedback').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

async function refreshHealth() {
  try {
    const res = await fetch('/api/v1/portal/health');
    const { data } = await res.json();
    const acad = data.dependencies.academic;
    const fin = data.dependencies.finance;

    if (data.demo_mode === false) {
      $('toggleLabBtn').hidden = true;
      $('labPanel').hidden = true;
    } else {
      $('toggleLabBtn').hidden = false;
    }

    const item = (label, d) => {
      const cb = d.circuit?.state || 'CLOSED';
      const dotCls = d.status !== 'UP' ? 'red' : d.chaos?.mode && d.chaos.mode !== 'normal' ? 'yellow' : 'green';
      const dbTag = d.database === 'DOWN' ? '<span class="mini-cb OPEN">DB:DOWN</span>' : '';
      const cbHtml = cb !== 'CLOSED' ? `<span class="mini-cb ${cb}">CB:${cb}</span>` : '';
      const stateText = d.status === 'UP' ? `${d.duration_ms}ms` : d.database === 'DOWN' ? 'DB DOWN' : 'DOWN';
      return `<span class="svc" title="${escapeHtml(d.url)}"><span class="dot ${dotCls}"></span>${label} ${stateText} ${dbTag} ${cbHtml}</span>`;
    };
    $('health').innerHTML =
      item('Academic', acad) +
      item('Finance', fin) +
      `<span class="svc" title="Số bản ghi lưu trong Fallback Cache">📦 Cache: ${data.cache?.entries ?? 0}</span>`;

    updateLabUi('academic', acad);
    updateLabUi('finance', fin);
  } catch {
    $('health').innerHTML = '<span class="dot red"></span> Portal mất kết nối';
  }
}

function updateLabUi(target, dep) {
  const cbEl = $(target === 'academic' ? 'labAcademicCb' : 'labFinanceCb');
  const cb = dep.circuit || { state: 'CLOSED', failures: 0, failure_threshold: 3, retry_after_ms: 0 };
  cbEl.className = `cb-pill ${cb.state}`;
  cbEl.textContent =
    cb.state === 'OPEN'
      ? `⚡ CB: OPEN (thử lại sau ${Math.ceil(cb.retry_after_ms / 1000)}s)`
      : `CB: ${cb.state} (${cb.failures}/${cb.failure_threshold} lỗi)`;

  const activeMode = dep.chaos?.mode || 'normal';
  document.querySelectorAll(`.chaos-btns[data-target="${target}"] .chaos-btn`).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === activeMode);
  });
}

async function setChaos(target, mode, ms) {
  try {
    await fetch('/api/v1/portal/demo/chaos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target, mode, ms: ms ? Number(ms) : undefined }),
    });
    await refreshHealth();
  } catch (err) {
    alert('Không đổi được chế độ giả lập sự cố: ' + err.message);
  }
}

async function resetDemo(full = false) {
  await fetch('/api/v1/portal/demo/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clear_cache: true,
      reset_circuits: true,
      reset_chaos: full,
      reset_data: full,
    }),
  });
  await refreshHealth();
  if (full && currentStudentId) await search(currentStudentId);
}

$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  search($('studentId').value);
});
document.querySelectorAll('.hint code[data-id]').forEach((code) =>
  code.addEventListener('click', () => {
    $('studentId').value = code.dataset.id;
    search(code.dataset.id);
  })
);
$('toggleLabBtn').addEventListener('click', () => {
  const hidden = !$('labPanel').hidden;
  $('labPanel').hidden = hidden;
  $('toggleLabBtn').classList.toggle('active', !hidden);
});
document.querySelectorAll('.chaos-btns').forEach((group) => {
  const target = group.dataset.target;
  group.querySelectorAll('.chaos-btn').forEach((btn) =>
    btn.addEventListener('click', () => setChaos(target, btn.dataset.mode, btn.dataset.ms))
  );
});
$('resetPortalBtn').addEventListener('click', () => resetDemo(false));
$('resetAllBtn').addEventListener('click', () => resetDemo(true));

$('closePayModal').addEventListener('click', () => ($('payModal').hidden = true));
$('payModal').addEventListener('click', (e) => {
  if (e.target === $('payModal')) $('payModal').hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('payModal').hidden) $('payModal').hidden = true;
});
$('newIdemKeyBtn').addEventListener('click', () => {
  if (!activePayFee || !currentStudentId) return;
  $('payIdemKey').value = newKey(`portal-${currentStudentId.toLowerCase()}-f${activePayFee.fee_id}`);
  $('payFeedback').innerHTML = '';
});
$('payForm').addEventListener('submit', (e) => {
  e.preventDefault();
  submitPayment();
});

refreshHealth();
setInterval(refreshHealth, 3000);
