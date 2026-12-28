const CSRF_HEADER = { 'X-Requested-With': 'qtdh' };

let onUnauthorized = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

// 403 do cổng chung của máy chủ (MUST_CHANGE_PASSWORD, MUST_SETUP_2FA) → đưa người dùng tới đúng màn chặn.
let onAccountGate = null;

export function setAccountGateHandler(fn) {
  onAccountGate = fn;
}

// Chế độ xem mẫu (`?preview=sample`) phải TUYỆT ĐỐI không chạm máy chủ: nếu còn phiên
// đăng nhập thật thì dữ liệu thật sẽ hiện dưới dải báo "dữ liệu giả lập". Cờ này do
// store xác thực bật/tắt; khi bật, mọi lời gọi API bị chặn ngay tại đây.
let samplePreview = false;

export function setSamplePreview(on) {
  samplePreview = !!on;
}

export class ApiError extends Error {
  constructor(status, message, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.details = data?.details ?? null;
  }
}

export function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (!v.length) continue;
      qs.set(k, v.join(','));
    } else if (typeof v === 'boolean') {
      qs.set(k, v ? '1' : '0');
    } else {
      qs.set(k, String(v));
    }
  }
  return qs.toString();
}

export function withQuery(url, params) {
  const s = buildQuery(params);
  if (!s) return url;
  return url + (url.includes('?') ? '&' : '?') + s;
}

function parseFilename(disposition, fallback = 'tai-ve') {
  if (!disposition) return fallback;
  const utfMatch = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utfMatch) {
    try {
      return decodeURIComponent(utfMatch[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // Fall through to filename=
    }
  }
  const plainMatch = disposition.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (plainMatch) return plainMatch[1].trim();
  return fallback;
}

export async function request(method, url, body, opts = {}) {
  const { query, signal, form, headers: extraHeaders, skipUnauthorized = false } = opts;
  const finalUrl = query ? withQuery(url, query) : url;
  const headers = { ...CSRF_HEADER, ...(extraHeaders || {}) };
  let fetchBody;

  if (form) {
    fetchBody = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(body);
  }

  if (samplePreview) {
    throw new ApiError(0, 'Chế độ xem mẫu: không gọi máy chủ. Thoát chế độ xem mẫu để dùng dữ liệu thật.');
  }

  let res;
  try {
    res = await fetch(finalUrl, {
      method,
      headers,
      credentials: 'include',
      body: fetchBody,
      signal
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'Không kết nối được máy chủ. Vui lòng kiểm tra lại mạng.');
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!res.ok) {
    if (res.status === 401 && !skipUnauthorized && onUnauthorized) {
      const signingIn = finalUrl.startsWith('/api/auth/login');
      if (!signingIn) onUnauthorized();
    }
    if (res.status === 403 && data?.details?.code && onAccountGate) onAccountGate(data.details.code);
    const signingIn = finalUrl.startsWith('/api/auth/login');
    const msg = res.status === 401 && !signingIn
      ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.'
      : res.status === 403
        ? ((data && (data.error || data.message)) || 'Bạn không có quyền thực hiện thao tác này.')
        : ((data && (data.error || data.message)) || `Lỗi máy chủ (${res.status})`);
    throw new ApiError(res.status, msg, data);
  }

  if (opts.returnMeta) {
    // Tổng số THẬT (đã lọc theo quyền) + cờ "bị cắt bớt" do máy chủ đính qua header; body giữ nguyên.
    const raw = res.headers.get('X-Total-Count');
    const total = raw === null ? null : Number(raw);
    return {
      data,
      total: Number.isFinite(total) ? total : null,
      truncated: res.headers.get('X-Truncated') === '1'
    };
  }
  return data;
}

export async function uploadFiles(fileList, extra = {}, opts = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(extra || {})) {
    if (v !== undefined && v !== null && v !== '') {
      fd.append(k, String(v));
    }
  }
  const arr = Array.from(fileList || []);
  for (const f of arr) {
    fd.append('files', f);
  }
  return request('POST', '/api/files', undefined, { ...opts, form: fd });
}

export async function fetchBlob(url, opts = {}) {
  const { query, signal } = opts;
  const finalUrl = query ? withQuery(url, query) : url;
  let res;
  try {
    res = await fetch(finalUrl, {
      method: 'GET',
      headers: { ...CSRF_HEADER },
      credentials: 'include',
      signal
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'Không kết nối được máy chủ.');
  }
  if (!res.ok) {
    if (res.status === 401 && onUnauthorized) onUnauthorized();
    let msg = `Lỗi tải tệp (${res.status})`;
    try {
      const txt = await res.text();
      if (txt) {
        const j = JSON.parse(txt);
        msg = j.error || j.message || msg;
      }
    } catch {
      // keep default msg
    }
    throw new ApiError(res.status, msg);
  }
  const blob = await res.blob();
  const filename = parseFilename(res.headers.get('content-disposition'), '');
  const contentType = res.headers.get('content-type') || '';
  return { blob, filename, contentType };
}

// Gửi JSON, nhận về tệp (máy chủ dựng tệp từ dữ liệu người dùng gửi lên, ví dụ điền mẫu văn bản).
export async function postDownload(url, body, fallbackFilename = 'tai-ve') {
  if (samplePreview) throw new ApiError(0, 'Chế độ xem mẫu: không gọi máy chủ.');
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { ...CSRF_HEADER, 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body)
    });
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ.');
  }
  if (!res.ok) {
    if (res.status === 401 && onUnauthorized) onUnauthorized();
    let msg = `Lỗi tạo tệp (${res.status})`;
    try {
      msg = (await res.json()).error || msg;
    } catch {
      // giữ thông báo mặc định
    }
    throw new ApiError(res.status, msg);
  }
  const objectUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = parseFilename(res.headers.get('content-disposition'), fallbackFilename);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 2500);
}

export async function downloadFile(url, fallbackFilename = 'tai-ve', opts = {}) {
  const { blob, filename } = await fetchBlob(url, opts);
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename || fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 2500);
  return filename || fallbackFilename;
}

export const api = {
  get: (url, opts) => request('GET', url, undefined, opts),
  // Như get nhưng trả { data, total, truncated } (đọc header X-Total-Count / X-Truncated).
  getMeta: (url, opts) => request('GET', url, undefined, { ...(opts || {}), returnMeta: true }),
  post: (url, body, opts) => request('POST', url, body, opts),
  put: (url, body, opts) => request('PUT', url, body, opts),
  patch: (url, body, opts) => request('PATCH', url, body, opts),
  del: (url, bodyOrOpts, maybeOpts) => {
    if (bodyOrOpts && (bodyOrOpts.signal || bodyOrOpts.query || bodyOrOpts.headers || bodyOrOpts.skipUnauthorized !== undefined)) {
      return request('DELETE', url, undefined, bodyOrOpts);
    }
    return request('DELETE', url, bodyOrOpts, maybeOpts);
  },
  upload: uploadFiles,
  blob: fetchBlob,
  download: downloadFile,
  postDownload,
  buildQuery,
  withQuery
};
