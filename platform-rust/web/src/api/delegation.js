import { api } from '@/api/client';

// Khớp crates/platform-web/src/delegation.rs
export const delegationApi = {
  meta: () => api.get('/api/delegation/meta'),
  current: () => api.get('/api/delegation/current'),
  list: (query) => api.get('/api/delegation', { query }),
  // Xuất tệp: máy chủ Rust tự sinh csv / xlsx theo ?format=
  export: (query, format) => api.download(api.withQuery('/api/delegation', { ...query, format }), `danh-sach-uy-quyen.${format}`),
  detail: (id) => api.get(`/api/delegation/${id}`),
  create: (body) => api.post('/api/delegation', body),
  update: (id, body) => api.put(`/api/delegation/${id}`, body),
  actions: (id) => api.get(`/api/delegation/${id}/actions`),
  suggestions: () => api.get('/api/delegation/suggestions'),
  cancel: (id, reason) => api.post(`/api/delegation/${id}/cancel`, { reason })
};
