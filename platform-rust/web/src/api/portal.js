import { api } from '@/api/client';

export const portalApi = {
  overview: (opts) => api.get('/api/portal', opts),
  calendar: (from, to, sources, opts) => api.get('/api/portal/calendar', { ...opts, query: { from, to, sources } }),
  downloadIcs: (from, to) => api.download(api.withQuery('/api/portal/calendar.ics', { from, to }), `lich-cua-toi-${from}-${to}.ics`),
  icalGet: () => api.get('/api/portal/ical-token'),
  icalNew: () => api.post('/api/portal/ical-token', {}),
  icalRevoke: () => api.del('/api/portal/ical-token'),
  apps: (opts) => api.get('/api/portal/apps', opts),
  actions: (opts) => api.get('/api/portal/actions', opts),
  prefs: (opts) => api.get('/api/portal/prefs', opts),
  savePrefs: (patch) => api.put('/api/portal/prefs', patch),
  links: (opts) => api.get('/api/portal/quick-links', opts),
  createLink: (body) => api.post('/api/portal/quick-links', body),
  updateLink: (id, body) => api.put(`/api/portal/quick-links/${id}`, body),
  deleteLink: (id) => api.del(`/api/portal/quick-links/${id}`),
  search: (q, opts) => api.get('/api/portal/search', { ...opts, query: { q } })
};
