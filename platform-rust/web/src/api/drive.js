import { api } from '@/api/client';

/** API phân hệ Tệp / Tài liệu — đối chiếu `crates/platform-web/src/drive.rs`. */
export const driveApi = {
  spaces: () => api.get('/api/drive/spaces'),
  // query: { space, dept, folder } — có `folder` thì backend bỏ qua space/dept
  list: (query) => api.get('/api/drive/list', { query }),
  tree: (query) => api.get('/api/drive/tree', { query }),
  targets: () => api.get('/api/drive/targets'),
  search: (q) => api.get('/api/drive/search', { query: { q } }),
  stats: () => api.get('/api/drive/stats'),

  createFolder: (body) => api.post('/api/drive/folders', body),
  folder: (id) => api.get(`/api/drive/folders/${id}`),
  updateFolder: (id, body) => api.put(`/api/drive/folders/${id}`, body),

  createFiles: (body) => api.post('/api/drive/files', body),
  file: (id) => api.get(`/api/drive/files/${id}`),
  updateFile: (id, body) => api.put(`/api/drive/files/${id}`, body),
  addVersion: (id, body) => api.post(`/api/drive/files/${id}/versions`, body),
  restoreVersion: (id, vid) => api.post(`/api/drive/files/${id}/versions/${vid}/restore`),
  lock: (id) => api.post(`/api/drive/files/${id}/lock`),
  unlock: (id) => api.post(`/api/drive/files/${id}/unlock`),
  text: (id) => api.get(`/api/drive/files/${id}/text`),
  saveText: (id, body) => api.put(`/api/drive/files/${id}/text`, body),

  sendToEsign: (id) => api.post(`/api/drive/files/${id}/send-to-esign`),
  exportList: (query) => api.download(api.withQuery('/api/drive/export', query), 'kiem-ke-tai-lieu.xlsx'),
  zip: (items) => api.download(api.withQuery('/api/drive/zip', { items: items.map((x) => `${x.type}:${x.id}`).join(',') }), 'tai-lieu.zip'),

  move: (body) => api.post('/api/drive/move', body),
  copy: (body) => api.post('/api/drive/copy', body),
  trash: (items) => api.post('/api/drive/trash', { items }),
  restore: (items) => api.post('/api/drive/restore', { items }),
  purge: (items) => api.post('/api/drive/purge', { items }),
  purgeAll: () => api.post('/api/drive/purge', { all: true }),

  shares: (itemType, itemId) => api.get('/api/drive/shares', { query: { item_type: itemType, item_id: itemId } }),
  addShares: (body) => api.post('/api/drive/shares', body),
  updateShare: (sid, permission) => api.put(`/api/drive/shares/${sid}`, { permission }),
  removeShare: (sid) => api.del(`/api/drive/shares/${sid}`),

  quota: () => api.get('/api/drive/quota'),
  quotas: () => api.get('/api/drive/quotas'),
  setQuota: (body) => api.put('/api/drive/quotas', body),
  setQuotaDefaults: (body) => api.put('/api/drive/quotas/defaults', body),

  favorite: (itemType, itemId, favorite) => api.post('/api/drive/favorites', { item_type: itemType, item_id: itemId, favorite }),

  createDoc: (body) => api.post('/api/drive/docs', body),
  doc: (id) => api.get(`/api/drive/docs/${id}`),
  saveDoc: (id, body) => api.put(`/api/drive/docs/${id}/content`, body),
  docVersions: (id) => api.get(`/api/drive/docs/${id}/versions`),
  saveDocVersion: (id, note) => api.post(`/api/drive/docs/${id}/versions`, { note }),
  docVersion: (id, vid) => api.get(`/api/drive/docs/${id}/versions/${vid}`),
  restoreDocVersion: (id, vid) => api.post(`/api/drive/docs/${id}/versions/${vid}/restore`),
  docText: (id) => api.get(`/api/drive/docs/${id}/text`),
  exportDoc: (id, name, withTitle) =>
    api.download(api.withQuery(`/api/drive/docs/${id}/export`, { title: withTitle ? '1' : '' }), `${name || 'tai-lieu'}.docx`),

  /** Tải tệp lên kho tệp lõi (chưa gắn) — trả mảng [{ id, ... }]; sau đó gọi createFiles / addVersion. */
  upload: (files) => api.upload(files)
};
