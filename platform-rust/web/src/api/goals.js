import { api } from '@/api/client';

export const goalsApi = {
  meta: () => api.get('/api/goals/meta'),
  list: (query) => api.get('/api/goals', { query }),
  detail: (id) => api.get(`/api/goals/${id}`),
  create: (body) => api.post('/api/goals', body),
  update: (id, body) => api.put(`/api/goals/${id}`, body),
  remove: (id) => api.del(`/api/goals/${id}`),
  checkin: (id, body) => api.post(`/api/goals/${id}/checkins`, body),
  share: (id, userIds) => api.put(`/api/goals/${id}/viewers`, { user_ids: userIds }),
  review: (id, body) => api.put(`/api/goals/${id}/review`, body),

  createKr: (goalId, body) => api.post(`/api/goals/${goalId}/krs`, body),
  updateKr: (kid, body) => api.put(`/api/goals/krs/${kid}`, body),
  removeKr: (kid) => api.del(`/api/goals/krs/${kid}`),
  checkinKr: (kid, body) => api.post(`/api/goals/krs/${kid}/checkins`, body),
  linkTask: (kid, taskId) => api.post(`/api/goals/krs/${kid}/tasks`, { task_id: taskId }),
  unlinkTask: (kid, taskId) => api.del(`/api/goals/krs/${kid}/tasks/${taskId}`),

  createPeriod: (body) => api.post('/api/goals/periods', body),
  updatePeriod: (pid, body) => api.put(`/api/goals/periods/${pid}`, body),
  removePeriod: (pid) => api.del(`/api/goals/periods/${pid}`),
  copyPeriod: (pid, body) => api.post(`/api/goals/periods/${pid}/copy`, body),
  periodStatus: (pid, status) => api.post(`/api/goals/periods/${pid}/status`, { status }),
  periodLock: (pid, locked) => api.post(`/api/goals/periods/${pid}/lock`, { locked }),

  config: () => api.get('/api/goals/ext/config'),
  saveConfig: (body) => api.put('/api/goals/ext/config', body),
  scoreboard: (periodId, type) => api.get('/api/goals/scoreboard', { query: { period_id: periodId, type } }),
  exportScoreboard: (periodId, type) =>
    api.download(api.withQuery('/api/goals/scoreboard', { period_id: periodId, type, format: 'xlsx' }), 'bang-diem-muc-tieu.xlsx'),
  exportGoals: (periodId) => api.download(api.withQuery('/api/goals/export', { period_id: periodId }), 'muc-tieu.xlsx'),
  importTemplate: () => api.download('/api/goals/import/template', 'mau-nhap-muc-tieu.xlsx'),
  importGoals: (body) => api.post('/api/goals/import', body)
};
