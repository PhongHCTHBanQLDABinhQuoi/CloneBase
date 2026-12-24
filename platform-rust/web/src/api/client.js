const DEFAULT_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'qtdh'
};

let onUnauthorized = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

export class ApiError extends Error {
  constructor(status, message, data = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: DEFAULT_HEADERS,
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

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
    if (res.status === 401 && onUnauthorized) {
      onUnauthorized();
    }
    // Ở bước đăng nhập, 401 là "sai mật khẩu / sai mã" chứ không phải hết phiên: hiện đúng lời của máy chủ.
    const signingIn = url.startsWith('/api/auth/login');
    const msg = res.status === 401 && !signingIn
      ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.'
      : ((data && (data.error || data.message)) || `Lỗi máy chủ (${res.status})`);
    throw new ApiError(res.status, msg, data);
  }

  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  del: (url) => request('DELETE', url)
};
