import { api } from '@/api/client';

const C = '/api/chat/conversations';
const M = '/api/chat/messages';

export const chatApi = {
  unread: () => api.get('/api/chat/unread'),
  // /presence do máy chủ Node trả (Node giữ kết nối SSE)
  presence: (ids) => api.get('/api/chat/presence', { query: { ids } }),
  search: (q, limit) => api.get('/api/chat/search', { query: { q, limit } }),
  saved: () => api.get('/api/chat/saved'),
  adminChannels: () => api.get('/api/chat/admin/channels'),
  direct: (userId) => api.post('/api/chat/direct', { user_id: userId }),

  list: () => api.get(C),
  create: (body) => api.post(C, body),
  detail: (id) => api.get(`${C}/${id}`),
  update: (id, body) => api.put(`${C}/${id}`, body),
  remove: (id) => api.del(`${C}/${id}`),
  messages: (id, query) => api.get(`${C}/${id}/messages`, { query }),
  send: (id, body) => api.post(`${C}/${id}/messages`, body),
  read: (id, messageId) => api.post(`${C}/${id}/read`, { message_id: messageId }),
  typing: (id) => api.post(`${C}/${id}/typing`, {}),
  pin: (id, pinned) => api.post(`${C}/${id}/pin`, { pinned }),
  mute: (id, muted) => api.post(`${C}/${id}/mute`, { muted }),
  pins: (id) => api.get(`${C}/${id}/pins`),
  files: (id) => api.get(`${C}/${id}/files`),
  searchIn: (id, q) => api.get(`${C}/${id}/search`, { query: { q } }),
  addMembers: (id, userIds) => api.post(`${C}/${id}/members`, { user_ids: userIds }),
  leave: (id) => api.post(`${C}/${id}/leave`, {}),
  setRole: (id, uid, role) => api.put(`${C}/${id}/members/${uid}`, { role }),
  removeMember: (id, uid) => api.del(`${C}/${id}/members/${uid}`),
  createPoll: (id, body) => api.post(`${C}/${id}/polls`, body),
  webhooks: (id) => api.get(`${C}/${id}/webhooks`),
  createWebhook: (id, name) => api.post(`${C}/${id}/webhooks`, { name }),
  revokeWebhook: (id, wid) => api.del(`${C}/${id}/webhooks/${wid}`),

  message: (mid) => api.get(`${M}/${mid}`),
  edit: (mid, body) => api.put(`${M}/${mid}`, { body }),
  locate: (mid) => api.get(`${M}/${mid}/locate`),
  thread: (mid) => api.get(`${M}/${mid}/thread`),
  recall: (mid) => api.post(`${M}/${mid}/recall`, {}),
  cardConfirm: (mid) => api.post(`${M}/${mid}/card-confirm`, {}),
  react: (mid, emoji) => api.post(`${M}/${mid}/react`, { emoji }),
  pinMessage: (mid, pinned) => api.post(`${M}/${mid}/pin`, { pinned }),
  save: (mid, saved) => api.post(`${M}/${mid}/save`, { saved }),
  forward: (mid, body) => api.post(`${M}/${mid}/forward`, body),
  vote: (mid, optionIds) => api.post(`${M}/${mid}/vote`, { option_ids: optionIds }),
  closePoll: (mid) => api.post(`${M}/${mid}/poll-close`, {}),
  createTask: (mid, body) => api.post(`${M}/${mid}/task`, body),
  linkRequest: (mid, requestId) => api.post(`${M}/${mid}/links`, { kind: 'request', target_id: requestId }),

  tabs: (id) => api.get(`${C}/${id}/tabs`),
  addTab: (id, body) => api.post(`${C}/${id}/tabs`, body),
  removeTab: (id, tabId) => api.del(`${C}/${id}/tabs/${tabId}`),
  postCard: (id, body) => api.post(`${C}/${id}/cards`, body),
  organize: () => api.get('/api/chat/organize'),
  setCategory: (id, category) => api.put(`${C}/${id}/category`, { category }),
  setLabels: (id, labels) => api.put(`${C}/${id}/labels`, { labels }),
  invites: (id) => api.get(`${C}/${id}/invites`),
  createInvite: (id, body) => api.post(`${C}/${id}/invites`, body),
  revokeInvite: (id, inviteId) => api.del(`${C}/${id}/invites/${inviteId}`),
  joinInvite: (token) => api.post('/api/chat/invite/join', { token }),
  topics: (id) => api.get(`${C}/${id}/topics`),
  createTopic: (id, name) => api.post(`${C}/${id}/topics`, { name }),
  joinTopic: (id) => api.post(`${C}/${id}/join-topic`, {}),
  draft: (id) => api.get(`${C}/${id}/draft`),
  saveDraft: (id, body) => api.put(`${C}/${id}/draft`, { body }),
  urgent: (mid) => api.post(`${M}/${mid}/urgent`, {}),

  assistant: () => api.get('/api/chat/assistant'),
  setAssistant: (enabled) => api.put('/api/chat/assistant', { enabled }),
  previewAssistant: () => api.post('/api/chat/assistant/preview', {}),
  assistantSettings: (body) => api.put('/api/chat/assistant/settings', body),
  runAssistant: () => api.post('/api/chat/assistant/run', {})
};

export function chatFileUrl(fileId, inline = false) {
  return `/api/files/${fileId}${inline ? '?inline=1' : ''}`;
}
