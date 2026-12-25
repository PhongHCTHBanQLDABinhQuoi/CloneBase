import { api } from '@/api/client';

const B = '/api/training';

export const trainingApi = {
  meta: () => api.get(`${B}/meta`),
  counts: () => api.get(`${B}/counts`),
  settings: () => api.get(`${B}/settings`),
  saveSettings: (body) => api.put(`${B}/settings`, body),

  plans: (query) => api.get(`${B}/plans`, { query }),
  plan: (id) => api.get(`${B}/plans/${id}`),
  createPlan: (body) => api.post(`${B}/plans`, body),
  updatePlan: (id, body) => api.put(`${B}/plans/${id}`, body),
  deletePlan: (id) => api.del(`${B}/plans/${id}`),
  addItem: (id, body) => api.post(`${B}/plans/${id}/items`, body),
  updateItem: (id, iid, body) => api.put(`${B}/plans/${id}/items/${iid}`, body),
  deleteItem: (id, iid) => api.del(`${B}/plans/${id}/items/${iid}`),
  itemToCourse: (id, iid) => api.post(`${B}/plans/${id}/items/${iid}/course`, {}),
  submitPlan: (id) => api.post(`${B}/plans/${id}/submit`, {}),
  approvePlan: (id, note) => api.post(`${B}/plans/${id}/approve`, { note: note || null }),
  rejectPlan: (id, note) => api.post(`${B}/plans/${id}/reject`, { note }),
  exportPlan: (id, format) => api.download(`${B}/plans/${id}/export`, `ke-hoach-dao-tao.${format}`, { query: { format } }),

  courses: (query) => api.get(`${B}/courses`, { query }),
  coursesMeta: (query) => api.getMeta(`${B}/courses`, { query }),
  course: (id) => api.get(`${B}/courses/${id}`),
  createCourse: (body) => api.post(`${B}/courses`, body),
  updateCourse: (id, body) => api.put(`${B}/courses/${id}`, body),
  deleteCourse: (id) => api.del(`${B}/courses/${id}`),
  setGraders: (id, userIds) => api.put(`${B}/courses/${id}/graders`, { user_ids: userIds }),

  addLesson: (cid, body) => api.post(`${B}/courses/${cid}/lessons`, body),
  reorderLessons: (cid, ids) => api.post(`${B}/courses/${cid}/lessons/reorder`, { ids }),
  updateLesson: (lid, body) => api.put(`${B}/lessons/${lid}`, body),
  deleteLesson: (lid) => api.del(`${B}/lessons/${lid}`),

  addQuiz: (cid, body) => api.post(`${B}/courses/${cid}/quizzes`, body),
  updateQuiz: (qzid, body) => api.put(`${B}/quizzes/${qzid}`, body),
  deleteQuiz: (qzid) => api.del(`${B}/quizzes/${qzid}`),
  questions: (qzid) => api.get(`${B}/quizzes/${qzid}/questions`),
  addQuestion: (qzid, body) => api.post(`${B}/quizzes/${qzid}/questions`, body),
  updateQuestion: (qid, body) => api.put(`${B}/questions/${qid}`, body),
  deleteQuestion: (qid) => api.del(`${B}/questions/${qid}`),

  enrollments: (cid, query) => api.get(`${B}/courses/${cid}/enrollments`, { query }),
  exportEnrollments: (cid, format) => api.download(`${B}/courses/${cid}/enrollments`, `hoc-vien.${format}`, { query: { format } }),
  enroll: (cid, body) => api.post(`${B}/courses/${cid}/enroll`, body),
  selfEnroll: (cid) => api.post(`${B}/courses/${cid}/self-enroll`, {}),
  remind: (cid) => api.post(`${B}/courses/${cid}/remind`, {}),
  updateEnrollment: (eid, body) => api.put(`${B}/enrollments/${eid}`, body),
  cancelEnrollment: (eid) => api.del(`${B}/enrollments/${eid}`),
  hrmSync: (eid) => api.post(`${B}/enrollments/${eid}/hrm-sync`, {}),
  certificate: (eid) => api.get(`${B}/enrollments/${eid}/certificate`),

  my: () => api.get(`${B}/my`),
  learn: (cid) => api.get(`${B}/learn/${cid}`),
  lessonDone: (cid, lid) => api.post(`${B}/learn/${cid}/lessons/${lid}/done`, {}),
  ack: (cid) => api.post(`${B}/learn/${cid}/ack`, {}),

  startAttempt: (qzid) => api.post(`${B}/quizzes/${qzid}/start`, {}),
  attempt: (aid) => api.get(`${B}/attempts/${aid}`),
  saveAnswers: (aid, answers) => api.put(`${B}/attempts/${aid}/answers`, { answers }),
  submitAttempt: (aid, answers) => api.post(`${B}/attempts/${aid}/submit`, { answers }),
  grading: (status) => api.get(`${B}/grading`, { query: { status } }),
  gradingMeta: (status) => api.getMeta(`${B}/grading`, { query: { status } }),
  grade: (aid, body) => api.post(`${B}/attempts/${aid}/grade`, body),

  reports: (query) => api.get(`${B}/reports`, { query }),
  reportsMeta: (query) => api.getMeta(`${B}/reports`, { query }),
  exportReport: (query, format) => api.download(`${B}/reports`, `bao-cao-dao-tao.${format}`, { query: { ...query, format } })
};
