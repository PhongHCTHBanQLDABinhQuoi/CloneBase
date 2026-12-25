import { api } from '@/api/client';

const B = '/api/attendance';
const q = (query) => ({ query });

export const att = {
  meta: () => api.get(`${B}/meta`),
  counts: () => api.get(`${B}/counts`),
  today: () => api.get(`${B}/today`),
  punch: (body) => api.post(`${B}/punch`, body),
  my: (p) => api.get(`${B}/my`, q(p)),
  violations: (p) => api.get(`${B}/violations`, q(p)),

  shifts: (all) => api.get(`${B}/shifts`, q({ all: all ? 1 : '' })),
  saveShift: (id, body) => (id ? api.put(`${B}/shifts/${id}`, body) : api.post(`${B}/shifts`, body)),
  delShift: (id) => api.del(`${B}/shifts/${id}`),
  settings: () => api.get(`${B}/settings`),
  saveSettings: (body) => api.put(`${B}/settings`, body),

  groups: () => api.get(`${B}/groups`),
  saveGroup: (id, body) => (id ? api.put(`${B}/groups/${id}`, body) : api.post(`${B}/groups`, body)),
  delGroup: (id) => api.del(`${B}/groups/${id}`),

  schedule: (p) => api.get(`${B}/schedule`, q(p)),
  saveSchedule: (body) => api.put(`${B}/schedule`, body),
  copyWeek: (body) => api.post(`${B}/schedule/copy-week`, body),
  publish: (body) => api.post(`${B}/schedule/publish`, body),

  list: (kind, p) => api.get(`${B}/${kind}`, q(p)),
  detail: (kind, id) => api.get(`${B}/${kind}/${id}`),
  create: (kind, body) => api.post(`${B}/${kind}`, body),
  action: (kind, id, name, body) => api.post(`${B}/${kind}/${id}/${name}`, body || {}),
  otPreview: (p) => api.get(`${B}/overtime/preview`, q(p)),
  otCsv: (p) => api.download(api.withQuery(`${B}/overtime`, { ...p, format: 'csv' }), 'lam-them-gio.csv'),
  otXlsx: (p) => api.download(api.withQuery(`${B}/overtime`, { ...p, format: 'xlsx' }), 'lam-them-gio.xlsx'),

  openShifts: (p) => api.get(`${B}/open-shifts`, q(p)),
  createOpenShift: (body) => api.post(`${B}/open-shifts`, body),
  openShiftAction: (id, name, body) => api.post(`${B}/open-shifts/${id}/${name}`, body || {}),
  claimAction: (id, name, body) => api.post(`${B}/open-claims/${id}/${name}`, body || {}),
  unavailability: (p) => api.get(`${B}/unavailability`, q(p)),
  addUnavailability: (body) => api.post(`${B}/unavailability`, body),
  delUnavailability: (id) => api.del(`${B}/unavailability/${id}`),
  locks: (p) => api.get(`${B}/schedule-locks`, q(p)),
  addLock: (body) => api.post(`${B}/schedule-locks`, body),
  delLock: (id) => api.del(`${B}/schedule-locks/${id}`),

  locations: (all) => api.get(`${B}/locations`, q({ all: all ? 1 : '' })),
  saveLocation: (id, body) => (id ? api.put(`${B}/locations/${id}`, body) : api.post(`${B}/locations`, body)),
  delLocation: (id) => api.del(`${B}/locations/${id}`),
  policies: () => api.get(`${B}/policies`),
  myPolicy: (p) => api.get(`${B}/policies/me`, q(p)),
  savePolicy: (body) => api.post(`${B}/policies`, body),
  delPolicy: (id) => api.del(`${B}/policies/${id}`),

  punches: (p) => api.get(`${B}/punches`, q(p)),
  delPunch: (id, reason) => api.del(`${B}/punches/${id}`, { reason }),
  importCsv: (body) => api.post(`${B}/import`, body),
  imports: () => api.get(`${B}/imports`),
  proxyPunch: (body) => api.post(`${B}/proxy-punch`, body),
  proxyPunches: (p) => api.get(`${B}/proxy-punches`, q(p)),

  confirmation: (p) => api.get(`${B}/confirmation`, q(p)),
  confirm: (body) => api.post(`${B}/confirmation`, body),
  confirmations: (p) => api.get(`${B}/confirmations`, q(p)),
  remind: (body) => api.post(`${B}/confirmations/remind`, body),
  respond: (uid, body) => api.post(`${B}/confirmations/${uid}/respond`, body),
  monthSummary: (p) => api.get(`${B}/month-summary`, q(p)),

  timesheet: (p) => api.get(`${B}/timesheet`, q(p)),
  timesheetFile: (p, format) => api.download(api.withQuery(`${B}/timesheet`, { ...p, format }), `bang-cong-${p.month}.${format}`),
  timesheetAction: (name, body) => api.post(`${B}/timesheet/${name}`, body),
  approvals: (p) => api.get(`${B}/timesheet/approvals`, q(p)),
  print: (p) => api.get(`${B}/timesheet/print`, q(p))
};
