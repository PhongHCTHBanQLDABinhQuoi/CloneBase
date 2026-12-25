import { api } from '@/api/client';

export const dashboardApi = {
  main: (query, opts) => api.get('/api/dashboard', { ...opts, query }),
  widgets: (opts) => api.get('/api/dashboard/widgets', opts),
  boards: (opts) => api.get('/api/dashboard/boards', opts),
  boardDetail: (id, opts) => api.get(`/api/dashboard/boards/${id}`, opts),
  boardData: (id, query, opts) => api.get(`/api/dashboard/boards/${id}/data`, { ...opts, query }),
  createBoard: (body) => api.post('/api/dashboard/boards', body),
  updateBoard: (id, body) => api.put(`/api/dashboard/boards/${id}`, body),
  deleteBoard: (id) => api.del(`/api/dashboard/boards/${id}`)
};
