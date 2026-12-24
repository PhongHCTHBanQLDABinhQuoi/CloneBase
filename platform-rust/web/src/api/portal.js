import { api } from '@/api/client';

export const portalApi = {
  overview: (opts) => api.get('/api/portal', opts),
  calendar: (from, to, opts) => api.get('/api/portal/calendar', { ...opts, query: { from, to } }),
  downloadIcs: (from, to) => api.download(api.withQuery('/api/portal/calendar.ics', { from, to }), `lich-cua-toi-${from}-${to}.ics`),
  icalGet: () => api.get('/api/portal/ical-token'),
  icalNew: () => api.post('/api/portal/ical-token', {}),
  icalRevoke: () => api.del('/api/portal/ical-token')
};
