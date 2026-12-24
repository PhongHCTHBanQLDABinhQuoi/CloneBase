import { api } from '@/api/client';

// Khớp crates/platform-web/src/delegation.rs
export const delegationApi = {
  meta: () => api.get('/api/delegation/meta'),
  current: () => api.get('/api/delegation/current'),
  list: (query) => api.get('/api/delegation', { query }),
  // Xuất tệp: máy chủ Rust chuyển tiếp yêu cầu ?format= sang Node
  export: (query, format) => api.download(api.withQuery('/api/delegation', { ...query, format }), `danh-sach-uy-quyen.${format}`),
  detail: (id) => api.get(`/api/delegation/${id}`),
  create: (body) => api.post('/api/delegation', body),
  cancel: (id, reason) => api.post(`/api/delegation/${id}/cancel`, { reason })
};
