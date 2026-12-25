// API phân hệ Tiếp công dân – Đơn thư (`/api/citizen/*`).
// QUY TẮC PII: từ khóa tìm kiếm (họ tên, số CCCD) chỉ đi trong thân POST …/search, KHÔNG đưa lên URL.
import { api, request } from '@/api/client';

const BASE = '/api/citizen';

/** Bỏ từ khóa tìm kiếm khỏi tham số xuất tệp (tránh lọt họ tên/CCCD lên URL). */
function noKeyword(params) {
  const { q, page, size, ...rest } = params || {};
  return rest;
}

export const citizenApi = {
  overview: () => api.get(`${BASE}/overview`),
  projects: (q = '') => api.get(`${BASE}/projects`, { query: { q } }),
  config: () => api.get(`${BASE}/config`),
  saveConfig: (body) => api.put(`${BASE}/config`, body),
  runDeadlines: () => api.post(`${BASE}/jobs/deadlines`, {}),
  generateSchedules: (body) => api.post(`${BASE}/schedules/generate`, body),
  docData: (id, kind, query) => api.get(`${BASE}/petitions/${id}/docdata/${kind}`, { query }),
  docx: (id, kind, query, name) => api.download(api.withQuery(`${BASE}/petitions/${id}/docx/${kind}`, query), name),
  workflow: (id, template) => api.post(`${BASE}/petitions/${id}/workflow`, { template }),

  // tệp đính kèm: kind = 'petitions' | 'receptions'
  uploadFiles: (kind, id, fileList) => {
    const form = new FormData();
    for (const f of Array.from(fileList || [])) form.append('files', f);
    return request('POST', `${BASE}/${kind}/${id}/files`, undefined, { form });
  },
  deleteFile: (fid) => api.del(`${BASE}/files/${fid}`),
  /** Tải tệp qua lõi `/api/files/{id}` — máy chủ kiểm quyền xem tệp (kể cả chế độ giữ bí mật). */
  downloadAttachment: (fid, name) => api.download(`/api/files/${fid}`, name),

  exportPetitions: (params) => api.download(api.withQuery(`${BASE}/petitions/export`, { ...noKeyword(params), format: 'xlsx' }), 'so-don-thu.xlsx'),
  exportReceptions: (params) => api.download(api.withQuery(`${BASE}/receptions/export`, { ...noKeyword(params), format: 'xlsx' }), 'so-tiep-cong-dan.xlsx'),
  exportReport: (params) => api.download(api.withQuery(`${BASE}/reports/export`, params), 'bao-cao-tiep-cong-dan.xlsx')
};
