// Gọi API máy chủ. Mọi yêu cầu thay đổi dữ liệu kèm header X-Requested-With (chống CSRF).
export class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

const listeners = { unauthorized: [], mustChangePassword: [], mustSetup2fa: [] };
export function onApi(event, fn) { listeners[event].push(fn); }

export async function api(path, { method = 'GET', body, form, query, raw } = {}) {
  let url = path.startsWith('/api') ? path : `/api${path}`;
  if (query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    const s = qs.toString();
    if (s) url += (url.includes('?') ? '&' : '?') + s;
  }
  const opts = { method, headers: { 'X-Requested-With': 'qtdh' }, credentials: 'same-origin' };
  if (form) opts.body = form;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opts); } catch (e) { throw new ApiError(0, 'Không kết nối được máy chủ. Kiểm tra mạng.'); }
  if (raw) return res;
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) data = await res.json(); else data = await res.text();
  if (!res.ok) {
    const msg = (data && data.error) || `Lỗi ${res.status}`;
    if (res.status === 401 && !url.includes('/auth/login')) listeners.unauthorized.forEach((f) => f());
    if (res.status === 403 && data && data.details && data.details.code === 'MUST_CHANGE_PASSWORD') listeners.mustChangePassword.forEach((f) => f());
    if (res.status === 403 && data && data.details && data.details.code === 'MUST_SETUP_2FA') listeners.mustSetup2fa.forEach((f) => f());
    throw new ApiError(res.status, msg, data && data.details);
  }
  return data;
}
api.get = (p, query) => api(p, { query });
api.post = (p, body) => api(p, { method: 'POST', body: body || {} });
api.put = (p, body) => api(p, { method: 'PUT', body: body || {} });
api.patch = (p, body) => api(p, { method: 'PATCH', body: body || {} });
api.del = (p, body) => api(p, { method: 'DELETE', body });
/** Tải tệp lên: trả về danh sách {id, original_name, ...}. extra: {entity, entity_id} */
api.upload = async (fileList, extra = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  for (const f of fileList) fd.append('files', f);
  return api('/files', { method: 'POST', form: fd });
};
