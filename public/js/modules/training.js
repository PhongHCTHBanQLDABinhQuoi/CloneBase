// Giao diện module ĐÀO TẠO – BỒI DƯỠNG: khóa học của tôi (học bài, làm bài kiểm tra, xác nhận đã đọc, chứng nhận),
// chấm tự luận, quản lý khóa học (bài học, bài kiểm tra, ngân hàng câu hỏi, người chấm, ghi danh, tiến độ),
// kế hoạch đào tạo năm, báo cáo theo người, phòng, khóa (xuất Excel), cấu hình.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, statusBadge, fmtDate, fmtDateTime, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog,
  promptDialog, toast, toastError, download, qs, todayStr, loadCss, pager, debounce, unaccent, textToHtml, progressBar, fmtSize,
} from '../core/ui.js';
import { mountComments, mountAttachments } from '../core/components.js';

const PLAN_COLOR = { draft: 'gray', submitted: 'orange', approved: 'green', rejected: 'red' };
const ITEM_COLOR = { planned: 'blue', ongoing: 'violet', done: 'green', cancelled: 'gray' };
const COURSE_COLOR = { draft: 'gray', published: 'green', archived: 'gray' };
const LESSON_ICON = { text: 'file-text', file: 'file', video: 'monitor', link: 'link' };
const num = (v, d = 1) => (v === null || v === undefined || v === '' ? '' : fmtNum(v, d));
const money = (v) => (v === null || v === undefined || v === '' ? '' : `${fmtNum(v)} đồng`);
const yearNow = () => Number(todayStr().slice(0, 4));
const map = (obj, color) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, [v, color[k] || 'gray']]));

let metaCache = null;
async function meta(force = false) { if (!metaCache || force) metaCache = await api.get('/training/meta'); return metaCache; }

function shell(m, active, counts = {}) {
  const p = m.perms;
  return html`${pageHead({ title: 'Đào tạo – Bồi dưỡng', sub: 'Khóa học nội bộ, bài kiểm tra, tài liệu cần xác nhận đã đọc, kế hoạch đào tạo năm' })}
  ${tabs([
    { key: 'my', label: 'Khóa học của tôi', href: '#/training', icon: 'book', count: counts.todo || null },
    p.grader ? { key: 'grading', label: 'Chấm tự luận', href: '#/training/grading', icon: 'check-square', count: counts.grading || null } : null,
    p.manage ? { key: 'courses', label: 'Quản lý khóa học', href: '#/training/courses', icon: 'layers' } : null,
    p.manage || p.leader || p.manager ? { key: 'plans', label: 'Kế hoạch năm', href: '#/training/plans', icon: 'calendar', count: counts.plans || null } : null,
    { key: 'reports', label: 'Báo cáo', href: '#/training/reports', icon: 'bar-chart' },
    p.manage ? { key: 'settings', label: 'Cấu hình', href: '#/training/settings', icon: 'settings' } : null,
  ].filter(Boolean), active)}`;
}
async function start(ctx, title) {
  loadCss('/css/m-training.css');
  ctx.setTitle(title);
  const [m, counts] = await Promise.all([meta(), api.get('/training/counts')]);
  return { m, counts };
}
const dueBadge = (e) => {
  if (e.status === 'completed') return badge('Đã hoàn thành', 'green');
  if (e.overdue) return badge(`Quá hạn ${fmtDate(e.due_date)}`, 'red');
  return e.due_date ? badge(`Hạn ${fmtDate(e.due_date)}`, 'blue') : badge('Đang học', 'blue');
};

// =====================================================================================================
// KHÓA HỌC CỦA TÔI
// =====================================================================================================
async function myPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Khóa học của tôi');
  const d = await api.get('/training/my');
  const tab = ['todo', 'done', 'catalog'].includes(ctx.query.tab) ? ctx.query.tab : 'todo';
  const todo = d.items.filter((e) => e.status === 'active');
  const done = d.items.filter((e) => e.status === 'completed');
  const card = (e) => html`<a class="card tr-course" href="#/training/learn/${e.course_id}">
    <div class="row between"><span class="small muted">${e.code || ''}, ${m.course_kinds[e.kind]}</span>${dueBadge(e)}</div>
    <h3>${e.title}</h3>${e.description ? html`<div class="small muted tr-clip">${e.description}</div>` : ''}
    ${e.status === 'active' ? html`<div class="mt">${progressBar(e.progress_pct)}<div class="small muted">Tiến độ ${e.progress_pct}%</div></div>`
    : html`<div class="small mt">Hoàn thành ${fmtDate(e.completed_at)}${e.certificate_no ? `, chứng nhận số ${e.certificate_no}` : ''}${e.best_percent !== null ? `, điểm ${num(e.best_percent)}%` : ''}</div>`}</a>`;
  el.innerHTML = String(html`${shell(m, 'my', counts)}
    <div class="filters"><div class="row">${[['todo', `Cần hoàn thành (${todo.length})`], ['done', `Đã hoàn thành (${done.length})`], ['catalog', `Tự ghi danh (${d.catalog.length})`]].map(([k, l]) => html`<button class="btn sm ${tab === k ? 'primary' : ''}" data-tab="${k}">${l}</button>`)}</div></div>
    ${tab === 'catalog' ? (d.catalog.length ? html`<div class="grid c3">${d.catalog.map((c) => html`<div class="card tr-course"><span class="small muted">${c.code || ''}, ${m.course_kinds[c.kind]}${c.hours ? `, ${num(c.hours)} giờ` : ''}</span>
        <h3>${c.title}</h3>${c.description ? html`<div class="small muted tr-clip">${c.description}</div>` : ''}<div class="row mt"><a class="btn sm" href="#/training/learn/${c.id}">Xem giới thiệu</a><button class="btn sm primary" data-enroll="${c.id}">Ghi danh</button></div></div>`)}</div>`
      : html`<div class="card">${empty('Chưa có khóa học mở cho tự ghi danh', 'book')}</div>`)
    : ((tab === 'todo' ? todo : done).length ? html`<div class="grid c3">${(tab === 'todo' ? todo : done).map(card)}</div>`
      : html`<div class="card">${empty(tab === 'todo' ? 'Bạn không có khóa học cần hoàn thành' : 'Chưa hoàn thành khóa học nào', 'book')}</div>`)}`);
  on(el, 'click', '[data-tab]', (e, t) => ctx.setQuery({ tab: t.dataset.tab }, { replace: true }));
  on(el, 'click', '[data-enroll]', async (e, t) => {
    try { await api.post(`/training/courses/${t.dataset.enroll}/self-enroll`); toast('Đã ghi danh', 'success'); ctx.navigate(`/training/learn/${t.dataset.enroll}`); } catch (err) { toastError(err); }
  });
}

// =====================================================================================================
// HỌC BÀI
// =====================================================================================================
function lessonBody(l) {
  const f = l.file;
  const furl = f ? `/api/files/${f.id}` : null;
  if (l.kind === 'text') return html`<div class="tr-text">${textToHtml(l.body || '')}</div>`;
  if (l.kind === 'link') return html`<p>Tài liệu ở trang ngoài. Mở liên kết, đọc xong quay lại đánh dấu đã học.</p><a class="btn" href="${l.url}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'sm')} Mở liên kết</a><div class="small muted mt">${l.url}</div>`;
  if (l.kind === 'video') {
    if (f && /^video\/mp4$/.test(f.mime || '')) return html`<video class="tr-video" controls preload="metadata" src="${furl}?inline=1"></video>`;
    if (l.url) return html`<a class="btn" href="${l.url}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'sm')} Mở video</a><div class="small muted mt">${l.url}</div>`;
    if (f) return html`<a class="btn" href="${furl}">${icon('download', 'sm')} Tải video ${f.original_name}</a>`;
  }
  if (f) {
    if (f.mime === 'application/pdf') return html`<iframe class="tr-pdf" src="${furl}?inline=1" title="${f.original_name}"></iframe><div class="small mt"><a href="${furl}">${icon('download', 'sm')} Tải ${f.original_name}</a> (${fmtSize(f.size)})</div>`;
    return html`<a class="btn" href="${furl}">${icon('download', 'sm')} Tải ${f.original_name}</a> <span class="small muted">${fmtSize(f.size)}</span>`;
  }
  if (l.url) return html`<a class="btn" href="${l.url}" target="_blank" rel="noopener noreferrer">${icon('external-link', 'sm')} Mở tài liệu</a>`;
  return html`<span class="muted">Bài học chưa có nội dung</span>`;
}
async function learnPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Khóa học');
  const d = await api.get(`/training/learn/${ctx.params.id}`);
  const c = d.course; const e = d.enrollment;
  ctx.setTitle(c.title);
  const content = d.enrolled || d.staff;
  const lid = Number(ctx.query.lesson) || (d.lessons.find((l) => !l.done) || d.lessons[0] || {}).id;
  const cur = d.lessons.find((l) => l.id === lid);
  const reload = () => ctx.setQuery({}, { replace: true });
  el.innerHTML = String(html`${shell(m, 'my', counts)}
    <div class="row wrap mb"><a class="btn sm ghost" href="#/training">${icon('arrow-left', 'sm')} Khóa học của tôi</a><h2 style="margin:0">${c.title}</h2>
      <span class="small muted">${c.code || ''}, ${m.course_kinds[c.kind]}${c.hours ? `, ${num(c.hours)} giờ` : ''}</span>
      <div class="ml-auto row">${e ? dueBadge({ ...e, overdue: e.status === 'active' && e.due_date && e.due_date < m.today }) : ''}
        ${!d.enrolled && c.self_enroll && c.status === 'published' ? html`<button class="btn primary" data-act="enroll">Ghi danh</button>` : ''}
        ${e && e.status === 'completed' && c.certificate && e.certificate_no ? html`<a class="btn primary" href="#/training/certificate/${e.id}">${icon('award', 'sm')} Chứng nhận</a>` : ''}
        ${d.staff && m.perms.manage ? html`<a class="btn sm" href="#/training/courses/${c.id}">${icon('settings', 'sm')} Quản lý khóa</a>` : ''}</div></div>
    ${e ? html`<div class="card card-body mb"><div class="row">${progressBar(e.progress_pct)}<b class="nowrap">${e.progress_pct}%</b></div>
      <div class="small muted mt">${e.status === 'completed' ? `Hoàn thành ${fmtDateTime(e.completed_at)}` : 'Hoàn thành các bài học bắt buộc'}${d.quizzes.some((q) => q.required) ? ', đạt các bài kiểm tra bắt buộc' : ''}${c.kind === 'policy' ? ' và xác nhận đã đọc' : ''}${e.status !== 'completed' ? ' để hoàn thành khóa.' : '.'}</div></div>` : ''}
    ${c.description ? html`<div class="card card-body mb pre">${c.description}</div>` : ''}
    ${!content ? html`<div class="notice">Ghi danh để xem nội dung bài học và làm bài kiểm tra.</div>` : html`<div class="tr-learn">
      <aside class="card"><div class="card-head">${icon('list')}<h3>Bài học</h3></div>
        ${d.lessons.length ? html`<div class="tr-lessons">${d.lessons.map((l, i) => html`<a class="${l.id === lid ? 'active' : ''}" href="#/training/learn/${c.id}?lesson=${l.id}">
          <span class="tr-dot ${l.done ? 'done' : ''}">${l.done ? icon('check', 'sm') : i + 1}</span><span><b>${l.title}</b><span class="small muted">${m.lesson_kinds[l.kind]}${l.required ? '' : ', tùy chọn'}${l.duration_min ? `, ${l.duration_min} phút` : ''}</span></span></a>`)}</div>` : html`<div class="card-body muted small">Không có bài học</div>`}
        ${d.quizzes.length ? html`<div class="card-head">${icon('check-square')}<h3>Bài kiểm tra</h3></div><div class="card-body">${d.quizzes.map((q) => html`<div class="tr-quiz">
          <div><b>${q.title}</b>${q.passed ? html` ${badge('Đã đạt', 'green')}` : ''}${q.required ? '' : html` ${badge('Tùy chọn', 'gray')}`}</div>
          <div class="small muted">${q.question_count} câu${q.time_limit_min ? `, ${q.time_limit_min} phút` : ''}, đạt từ ${num(q.pass_percent)}%${q.max_attempts ? `, còn ${q.attempts_left}/${q.max_attempts} lượt` : ''}</div>
          ${q.attempts.filter((a) => a.status !== 'in_progress').map((a) => html`<div class="small"><a href="#/training/attempts/${a.id}">Lần ${a.attempt_no}</a>: ${a.status === 'pending_grading' ? 'chờ chấm tự luận' : `${num(a.percent)}%, ${a.passed ? 'đạt' : 'chưa đạt'}`}</div>`)}
          ${d.enrolled && c.status === 'published' ? (q.in_progress ? html`<button class="btn sm primary mt" data-quiz="${q.id}">Làm tiếp</button>` : (q.attempts_left === 0 ? '' : html`<button class="btn sm mt ${q.passed ? '' : 'primary'}" data-quiz="${q.id}">${q.attempts.length ? 'Làm lại' : 'Bắt đầu làm bài'}</button>`)) : ''}</div>`)}</div>` : ''}
      </aside>
      <div class="stack">
        ${cur ? html`<section class="card"><div class="card-head">${icon(LESSON_ICON[cur.kind] || 'file')}<h3>${cur.title}</h3>${cur.done ? html`<div class="actions">${badge('Đã học', 'green')}</div>` : ''}</div>
          <div class="card-body">${lessonBody(cur)}
          ${d.enrolled && !cur.done && c.status === 'published' ? html`<div class="row mt"><button class="btn primary" data-done="${cur.id}">${icon('check', 'sm')} Đánh dấu đã học</button></div>` : ''}</div></section>` : ''}
        ${c.kind === 'policy' && e ? html`<section class="card"><div class="card-head">${icon('shield')}<h3>Xác nhận đã đọc</h3></div><div class="card-body">
          <p class="pre">${c.ack_text || 'Tôi xác nhận đã đọc, hiểu và cam kết thực hiện nội dung tài liệu, quy chế này.'}</p>
          ${e.ack_at ? html`<div class="text-success">${icon('check', 'sm')} Đã xác nhận lúc ${fmtDateTime(e.ack_at)}</div>`
    : html`<button class="btn primary" data-act="ack" ${d.can_ack ? '' : raw('disabled')}>Tôi xác nhận đã đọc</button>${d.can_ack ? '' : html`<div class="small muted mt">Đọc hết tài liệu bắt buộc và đạt câu hỏi kiểm tra trước khi xác nhận.</div>`}`}</div></section>` : ''}
        <div class="card card-body" data-qa></div>
      </div></div>`}`);
  if (content) mountComments($('[data-qa]', el), { entity: 'tr_course', entityId: c.id });
  on(el, 'click', '[data-act=enroll]', async () => { try { await api.post(`/training/courses/${c.id}/self-enroll`); toast('Đã ghi danh', 'success'); reload(); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-done]', async (ev, t) => {
    try { const r = await api.post(`/training/learn/${c.id}/lessons/${t.dataset.done}/done`); if (r.status === 'completed') toast('Bạn đã hoàn thành khóa học', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=ack]', async () => {
    if (!(await confirmDialog('Xác nhận bạn đã đọc, hiểu và cam kết thực hiện tài liệu, quy chế này?', { okText: 'Xác nhận' }))) return;
    try { await api.post(`/training/learn/${c.id}/ack`); toast('Đã xác nhận', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-quiz]', async (ev, t) => {
    const q = d.quizzes.find((x) => x.id === Number(t.dataset.quiz));
    if (!q.in_progress && !(await confirmDialog(`Bắt đầu “${q.title}”: ${q.question_count} câu${q.time_limit_min ? `, thời gian ${q.time_limit_min} phút tính từ lúc bắt đầu` : ''}${q.max_attempts ? `, lượt thứ ${q.max_attempts - q.attempts_left + 1}/${q.max_attempts}` : ''}.`, { okText: 'Bắt đầu' }))) return;
    try { const r = await api.post(`/training/quizzes/${q.id}/start`); ctx.navigate(`/training/attempts/${r.id}`); } catch (err) { toastError(err); }
  });
}

// =====================================================================================================
// LÀM BÀI KIỂM TRA, XEM KẾT QUẢ
// =====================================================================================================
let quizTimer = null;
async function attemptPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Bài kiểm tra');
  if (quizTimer) { clearInterval(quizTimer); quizTimer = null; }
  const a = await api.get(`/training/attempts/${ctx.params.id}`);
  ctx.setTitle(a.quiz.title);
  const back = html`<a class="btn sm ghost" href="#/training/learn/${a.quiz.course_id}">${icon('arrow-left', 'sm')} ${a.quiz.course_title || 'Khóa học'}</a>`;
  if (a.status === 'in_progress') {
    const answers = { ...a.answers };
    el.innerHTML = String(html`${shell(m, 'my', counts)}
      <div class="row wrap mb">${back}<h2 style="margin:0">${a.quiz.title}</h2><span class="small muted">Lần ${a.attempt_no}</span>
        <div class="ml-auto row">${a.deadline_at ? html`<span class="tr-timer" data-timer></span>` : ''}<span class="small muted" data-saved></span></div></div>
      ${a.quiz.description ? html`<div class="notice mb pre">${a.quiz.description}</div>` : ''}
      <form class="stack" data-form>${a.questions.map((q, i) => html`<div class="card card-body tr-q"><div class="row between"><b>Câu ${i + 1}</b><span class="small muted">${num(q.points, 2)} điểm, ${{ single: 'chọn một đáp án', multi: 'chọn một hoặc nhiều đáp án', truefalse: 'đúng hay sai', short: 'trả lời ngắn' }[q.type]}</span></div>
        <div class="pre mt">${q.text}</div>
        ${q.type === 'short' ? html`<textarea rows="4" data-q="${q.id}" class="mt">${answers[q.id] || ''}</textarea>`
    : html`<div class="tr-opts mt">${q.options.map((o) => html`<label class="check"><input type="${q.type === 'multi' ? 'checkbox' : 'radio'}" name="q${q.id}" value="${o.id}" data-q="${q.id}" ${(answers[q.id] || []).includes(o.id) ? raw('checked') : ''}> ${o.text}</label>`)}</div>`}</div>`)}
      <div class="row"><button class="btn primary" type="button" data-act="submit">${icon('send', 'sm')} Nộp bài</button><span class="small muted">Câu trả lời được lưu tự động.</span></div></form>`);
    const collect = () => {
      const out = {};
      for (const q of a.questions) {
        if (q.type === 'short') out[q.id] = ($(`textarea[data-q="${q.id}"]`, el) || {}).value || '';
        else out[q.id] = $$(`input[data-q="${q.id}"]:checked`, el).map((i) => i.value);
      }
      return out;
    };
    let submitted = false;
    const save = debounce(async () => { if (submitted) return; try { await api.put(`/training/attempts/${a.id}/answers`, { answers: collect() }); const s = $('[data-saved]', el); if (s) s.textContent = `Đã lưu lúc ${new Date().toLocaleTimeString('vi-VN')}`; } catch (err) { toastError(err); } }, 700);
    $('[data-form]', el).addEventListener('input', save); $('[data-form]', el).addEventListener('change', save);
    const submit = async (auto) => {
      if (submitted) return;
      if (!auto) {
        const ans = collect(); const blank = a.questions.filter((q) => (q.type === 'short' ? !String(ans[q.id]).trim() : !ans[q.id].length)).length;
        if (!(await confirmDialog(`Nộp bài?${blank ? ` Còn ${blank} câu chưa trả lời.` : ''} Sau khi nộp không sửa được.`, { okText: 'Nộp bài' }))) return;
      }
      submitted = true;
      if (quizTimer) { clearInterval(quizTimer); quizTimer = null; }
      try { await api.post(`/training/attempts/${a.id}/submit`, { answers: collect() }); toast(auto ? 'Hết giờ, bài đã được nộp' : 'Đã nộp bài', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { submitted = false; toastError(err); }
    };
    on(el, 'click', '[data-act=submit]', () => submit(false));
    if (a.deadline_at) {
      const skew = Date.now() - new Date(a.server_now.replace(' ', 'T')).getTime();
      const end = new Date(a.deadline_at.replace(' ', 'T')).getTime() + skew;
      const tick = () => {
        const t = $('[data-timer]', el);
        if (!t || !document.body.contains(t)) { clearInterval(quizTimer); quizTimer = null; return; }
        const left = Math.max(0, Math.round((end - Date.now()) / 1000));
        t.textContent = `Còn ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
        t.classList.toggle('low', left < 60);
        if (left <= 0) submit(true);
      };
      tick(); quizTimer = setInterval(tick, 1000);
    }
    return;
  }
  // Kết quả
  el.innerHTML = String(html`${shell(m, 'my', counts)}
    <div class="row wrap mb">${back}<h2 style="margin:0">${a.quiz.title}</h2><span class="small muted">Lần ${a.attempt_no}${a.user_name ? `, ${a.user_name}` : ''}</span></div>
    <div class="grid c3 mb">
      <div class="card stat ${a.passed === 1 ? 'tone-green' : a.passed === 0 ? 'tone-red' : 'tone-orange'}"><div class="val">${a.percent === null ? 'Chờ chấm' : `${num(a.percent)}%`}</div><div class="lbl">${a.status === 'pending_grading' ? 'Có câu tự luận chờ người chấm' : (a.passed ? 'Đạt' : 'Chưa đạt')} (đạt từ ${num(a.quiz.pass_percent)}%)</div></div>
      <div class="card stat"><div class="val">${num(a.points, 2)} / ${num(a.max_points, 2)}</div><div class="lbl">Điểm${a.status === 'pending_grading' ? ' phần trắc nghiệm' : ''}</div></div>
      <div class="card stat"><div class="val">${fmtDateTime(a.submitted_at)}</div><div class="lbl">Thời điểm nộp</div></div></div>
    ${a.grade_note ? html`<div class="notice mb">Nhận xét của người chấm: ${a.grade_note}</div>` : ''}
    ${a.questions.map((q, i) => html`<div class="card card-body mb tr-q"><div class="row between"><b>Câu ${i + 1}</b><span class="small">${q.earned === null ? badge('Chờ chấm', 'orange') : badge(`${num(q.earned, 2)}/${num(q.points, 2)} điểm`, q.earned >= q.points ? 'green' : (q.earned > 0 ? 'orange' : 'red'))}</span></div>
      <div class="pre mt">${q.text}</div>
      ${q.type === 'short' ? html`<div class="tr-answer mt pre">${q.answer || html`<span class="muted">(không trả lời)</span>`}</div>${q.answer_hint ? html`<div class="small muted mt">Gợi ý chấm: ${q.answer_hint}</div>` : ''}`
    : html`<div class="tr-opts mt">${q.options.map((o) => { const chosen = (q.answer || []).includes(o.id); const right = q.correct ? q.correct.includes(o.id) : null; return html`<div class="tr-opt ${chosen ? 'chosen' : ''} ${right === true ? 'right' : ''} ${chosen && right === false ? 'wrong' : ''}">${chosen ? icon('check', 'sm') : html`<span class="tr-sp"></span>`} ${o.text}${right ? html` ${badge('Đáp án đúng', 'green')}` : ''}</div>`; })}</div>`}
      ${q.explanation ? html`<div class="small muted mt">Giải thích: ${q.explanation}</div>` : ''}</div>`)}
    ${!a.revealed ? html`<div class="small muted">Bài kiểm tra này không hiển thị đáp án sau khi nộp.</div>` : ''}`);
}

// =====================================================================================================
// CHẤM TỰ LUẬN
// =====================================================================================================
async function gradingPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Chấm tự luận');
  const status = ctx.query.status === 'graded' ? 'graded' : 'pending_grading';
  const rows = await api.get('/training/grading', { status });
  el.innerHTML = String(html`${shell(m, 'grading', counts)}
    <div class="filters"><button class="btn sm ${status === 'pending_grading' ? 'primary' : ''}" data-st="">Chờ chấm</button><button class="btn sm ${status === 'graded' ? 'primary' : ''}" data-st="graded">Đã chấm</button></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Học viên</th><th>Phòng</th><th>Khóa học</th><th>Bài kiểm tra</th><th>Nộp lúc</th><th>Kết quả</th></tr></thead><tbody>
      ${rows.map((r) => html`<tr class="clickable" data-href="/training/grading/${r.id}"><td><b>${r.user_name}</b></td><td>${r.department_name || ''}</td><td>${r.course_title}</td><td>${r.quiz_title} (lần ${r.attempt_no})</td><td>${fmtDateTime(r.submitted_at)}</td>
        <td>${r.status === 'graded' ? html`${num(r.percent)}% ${r.passed ? badge('Đạt', 'green') : badge('Chưa đạt', 'red')}<div class="small muted">${r.graded_by_name || ''}</div>` : badge('Chờ chấm', 'orange')}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(status === 'graded' ? 'Chưa có bài đã chấm' : 'Không có bài chờ chấm', 'check-square')}</div>`}`);
  on(el, 'click', '[data-st]', (e, t) => ctx.setQuery({ status: t.dataset.st }, { replace: true }));
  on(el, 'click', 'tr[data-href]', (e, t) => ctx.navigate(t.dataset.href));
}
async function gradeOnePage(el, ctx) {
  const { m, counts } = await start(ctx, 'Chấm tự luận');
  const a = await api.get(`/training/attempts/${ctx.params.id}`);
  const shorts = a.questions.filter((q) => q.type === 'short');
  el.innerHTML = String(html`${shell(m, 'grading', counts)}
    <div class="row wrap mb"><a class="btn sm ghost" href="#/training/grading">${icon('arrow-left', 'sm')} Danh sách chờ chấm</a><h2 style="margin:0">${a.quiz.title}</h2>
      <span class="small muted">${a.user_name || ''}, lần ${a.attempt_no}, nộp ${fmtDateTime(a.submitted_at)}</span></div>
    <div class="notice mb">Điểm phần trắc nghiệm (chấm tự động): ${num(a.points, 2)} / ${num(a.max_points, 2)}. Chấm từng câu tự luận rồi bấm “Lưu kết quả chấm”.</div>
    ${shorts.length ? shorts.map((q) => html`<div class="card card-body mb tr-q"><div class="pre"><b>${q.text}</b></div>
      <div class="tr-answer mt pre">${q.answer || html`<span class="muted">(không trả lời)</span>`}</div>
      ${q.answer_hint ? html`<div class="small muted mt">Gợi ý chấm: ${q.answer_hint}</div>` : ''}
      <label class="row mt">Điểm (tối đa ${num(q.points, 2)}) <input type="number" min="0" max="${q.points}" step="0.25" data-score="${q.id}" value="${q.earned ?? ''}" style="width:120px"></label></div>`)
    : html`<div class="card">${empty('Bài làm không có câu tự luận', 'check-square')}</div>`}
    ${shorts.length ? html`<div class="field mb"><label class="lbl">Nhận xét</label><textarea rows="2" data-note>${a.grade_note || ''}</textarea></div><button class="btn primary" data-act="save">${icon('check', 'sm')} Lưu kết quả chấm</button>` : ''}`);
  on(el, 'click', '[data-act=save]', async () => {
    const scores = {}; $$('[data-score]', el).forEach((i) => { if (i.value !== '') scores[i.dataset.score] = Number(i.value); });
    try { const r = await api.post(`/training/attempts/${a.id}/grade`, { scores, note: $('[data-note]', el).value }); toast(r.status === 'graded' ? `Đã chấm: ${num(r.percent)}%` : 'Đã lưu, còn câu chưa chấm', 'success'); ctx.navigate('/training/grading'); } catch (err) { toastError(err); }
  });
}

// =====================================================================================================
// CHỨNG NHẬN (IN THEO MẪU)
// =====================================================================================================
const fill = (s, data) => String(s || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (x, k) => (data[k] !== undefined && data[k] !== null ? String(data[k]) : ''));
async function certificatePage(el, ctx) {
  loadCss('/css/m-training.css');
  const d = await api.get(`/training/enrollments/${ctx.params.id}/certificate`);
  const t = d.template; const v = d.data;
  ctx.setTitle(`Chứng nhận ${v.so_chung_nhan}`);
  const day = String(d.completed_at || todayStr()).slice(0, 10);
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    title: 'Chứng nhận hoàn thành', sub: `${v.khoa_hoc}, ${v.ho_ten}`,
    actions: html`<a class="btn" href="#/training">${icon('arrow-left', 'sm')} Quay lại</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet landscape tr-cert"><div class="tr-cert-in">
    <div class="tr-cert-head"><div>${String(d.org.parent || '').toUpperCase()}<br><b>${String(d.org.name || '').toUpperCase()}</b></div>
      <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b></div></div>
    <h1>${fill(t.title, v)}</h1>${t.subtitle ? html`<div class="tr-cert-sub">${fill(t.subtitle, v)}</div>` : ''}
    <div class="tr-cert-body">${fill(t.body, v).split('\n').map((line) => html`<p>${line}</p>`)}</div>
    <div class="tr-cert-foot"><div>Số: ${v.so_chung_nhan}</div><div><i>${t.place ? `${t.place}, ` : ''}ngày ${day.slice(8, 10)} tháng ${day.slice(5, 7)} năm ${day.slice(0, 4)}</i><br><b>${fill(t.signer_title, v)}</b><div class="tr-sign"></div><b>${fill(t.signer_name, v)}</b></div></div>
  </div></div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

// =====================================================================================================
// QUẢN LÝ KHÓA HỌC
// =====================================================================================================
function courseForm(m, c = null) {
  return formModal({
    title: c ? 'Sửa khóa học' : 'Tạo khóa học, tài liệu', size: 'lg', values: c ? { ...c, self_enroll: !!c.self_enroll, certificate: !!c.certificate } : { kind: 'course', certificate: true },
    fields: [
      { name: 'title', label: 'Tên', required: true, full: true },
      { name: 'kind', label: 'Loại', type: 'select', required: true, options: Object.entries(m.course_kinds).map(([value, label]) => ({ value, label })) },
      { name: 'code', label: 'Mã', placeholder: 'Để trống: hệ thống tự đặt' },
      { name: 'category', label: 'Lĩnh vực', placeholder: 'VD: Quản lý dự án, Văn thư, An toàn lao động' },
      { name: 'hours', label: 'Số giờ', type: 'number', min: 0, step: 'any' },
      { name: 'default_due_days', label: 'Hạn hoàn thành (ngày kể từ ghi danh)', type: 'number', min: 1, help: `Để trống: ${m.cfg.default_due_days} ngày theo cấu hình` },
      { name: 'self_enroll', label: 'Tự ghi danh', type: 'checkbox', checkLabel: 'Cho phép nhân sự tự ghi danh' },
      { name: 'certificate', label: 'Chứng nhận', type: 'checkbox', checkLabel: 'Cấp chứng nhận khi hoàn thành' },
      { name: 'description', label: 'Giới thiệu, mục tiêu, đối tượng', type: 'textarea', rows: 4 },
      { name: 'ack_text', label: 'Nội dung xác nhận đã đọc', type: 'textarea', rows: 2, placeholder: 'Tôi xác nhận đã đọc, hiểu và cam kết thực hiện…' },
    ],
    onChange: (v, f) => f.show('ack_text', v.kind === 'policy'),
    onSubmit: (v) => (c ? api.put(`/training/courses/${c.id}`, v) : api.post('/training/courses', v)),
  });
}
async function coursesPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Quản lý khóa học');
  const q = ctx.query;
  const rows = await api.get('/training/courses', { status: q.status, kind: q.kind, q: q.q });
  const page = Number(q.page) || 1; const size = 30;
  el.innerHTML = String(html`${shell(m, 'courses', counts)}
    <div class="filters">
      <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(m.course_status).map(([k, l]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <select data-f="kind"><option value="">Mọi loại</option>${Object.entries(m.course_kinds).map(([k, l]) => html`<option value="${k}" ${q.kind === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <input type="search" data-q placeholder="Tìm tên, mã, lĩnh vực…" value="${q.q || ''}">
      <button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Tạo khóa học</button></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Tên</th><th>Loại</th><th class="num">Bài học</th><th class="num">Kiểm tra</th><th class="num">Học viên</th><th class="num">Hoàn thành</th><th class="num">Quá hạn</th><th>Trạng thái</th></tr></thead><tbody>
      ${rows.slice((page - 1) * size, page * size).map((c) => html`<tr class="clickable" data-href="/training/courses/${c.id}"><td>${c.code || ''}</td><td><b>${c.title}</b>${c.category ? html`<div class="small muted">${c.category}</div>` : ''}</td>
        <td class="small">${m.course_kinds[c.kind]}</td><td class="num">${c.lesson_count}</td><td class="num">${c.quiz_count}</td><td class="num">${c.enrolled}</td><td class="num">${c.completed}</td><td class="num">${c.overdue ? html`<span class="text-danger">${c.overdue}</span>` : 0}</td>
        <td>${statusBadge(map(m.course_status, COURSE_COLOR), c.status)}</td></tr>`)}</tbody></table></div>${rows.length > size ? pager({ page, size, total: rows.length }) : ''}`
    : html`<div class="card">${empty('Chưa có khóa học', 'layers')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value, page: '' }, { replace: true })));
  $('[data-q]', el).addEventListener('input', debounce((e) => ctx.setQuery({ q: e.target.value, page: '' }, { replace: true }), 400));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }, { replace: true }));
  on(el, 'click', 'tr[data-href]', (e, t) => ctx.navigate(t.dataset.href));
  on(el, 'click', '[data-act=new]', async () => { const r = await courseForm(m); if (r && r.id) ctx.navigate(`/training/courses/${r.id}`); });
}

function lessonForm(m, c, l = null) {
  return formModal({
    title: l ? 'Sửa bài học' : 'Thêm bài học', size: 'lg', values: l ? { ...l, required: !!l.required } : { kind: 'text', required: true },
    fields: [
      { name: 'title', label: 'Tên bài học', required: true, full: true },
      { name: 'kind', label: 'Loại', type: 'select', required: true, options: Object.entries(m.lesson_kinds).map(([value, label]) => ({ value, label })) },
      { name: 'duration_min', label: 'Thời lượng (phút)', type: 'number', min: 0 },
      { name: 'body', label: 'Nội dung bài học', type: 'textarea', rows: 10 },
      { name: 'url', label: 'Liên kết (http, https)', full: true, placeholder: 'https://…' },
      { name: 'file_ids', label: l && l.file ? `Thay tệp (hiện có: ${l.file.original_name})` : 'Tệp PDF, tài liệu hoặc video mp4', type: 'files' },
      { name: 'required', label: 'Bắt buộc', type: 'checkbox', checkLabel: 'Bài học bắt buộc để hoàn thành khóa' },
    ],
    onChange: (v, f) => { f.show('body', v.kind === 'text'); f.show('url', v.kind === 'link' || v.kind === 'video' || v.kind === 'file'); f.show('file_ids', v.kind === 'file' || v.kind === 'video'); },
    onSubmit: (v) => (l ? api.put(`/training/lessons/${l.id}`, v) : api.post(`/training/courses/${c.id}/lessons`, v)),
  });
}
function quizForm(m, c, q = null) {
  return formModal({
    title: q ? 'Sửa bài kiểm tra' : 'Thêm bài kiểm tra', size: 'lg',
    values: q ? { ...q, shuffle_questions: !!q.shuffle_questions, shuffle_options: !!q.shuffle_options, required: !!q.required, show_answers: !!q.show_answers } : { pass_percent: m.cfg.default_pass_percent, shuffle_questions: true, shuffle_options: true, required: true, show_answers: true, max_attempts: 3 },
    fields: [
      { name: 'title', label: 'Tên bài kiểm tra', required: true, full: true },
      { name: 'time_limit_min', label: 'Thời gian làm bài (phút, 0 = không giới hạn)', type: 'number', min: 0 },
      { name: 'max_attempts', label: 'Số lần làm tối đa (0 = không giới hạn)', type: 'number', min: 0 },
      { name: 'pass_percent', label: 'Điểm đạt (%)', type: 'number', min: 0, max: 100, step: 'any', required: true },
      { name: 'draw_count', label: 'Số câu rút ngẫu nhiên từ ngân hàng (để trống: tất cả)', type: 'number', min: 0 },
      { name: 'shuffle_questions', label: 'Trộn câu', type: 'checkbox', checkLabel: 'Trộn thứ tự câu hỏi' },
      { name: 'shuffle_options', label: 'Trộn đáp án', type: 'checkbox', checkLabel: 'Trộn thứ tự phương án' },
      { name: 'required', label: 'Bắt buộc', type: 'checkbox', checkLabel: 'Phải đạt để hoàn thành khóa' },
      { name: 'show_answers', label: 'Đáp án', type: 'checkbox', checkLabel: 'Cho học viên xem đáp án và giải thích sau khi nộp' },
      { name: 'description', label: 'Hướng dẫn làm bài', type: 'textarea', rows: 2 },
    ],
    onSubmit: (v) => (q ? api.put(`/training/quizzes/${q.id}`, v) : api.post(`/training/courses/${c.id}/quizzes`, v)),
  });
}
function questionForm(m, quiz, x = null) {
  const optText = x && x.options ? x.options.map((o) => `${(x.correct || []).includes(o.id) ? '* ' : ''}${o.text}`).join('\n') : '';
  return formModal({
    title: x ? 'Sửa câu hỏi' : 'Thêm câu hỏi', size: 'lg',
    values: x ? { ...x, options_text: optText, correct_tf: (x.correct || [])[0], active: !!x.active } : { type: 'single', points: 1, active: true },
    fields: [
      { name: 'type', label: 'Loại câu hỏi', type: 'select', required: true, options: Object.entries(m.q_types).map(([value, label]) => ({ value, label })) },
      { name: 'points', label: 'Điểm', type: 'number', min: 0.25, step: 'any' },
      { name: 'text', label: 'Nội dung câu hỏi', type: 'textarea', rows: 3, required: true },
      { name: 'options_text', label: 'Phương án (mỗi dòng một phương án, thêm dấu * ở đầu dòng phương án đúng)', type: 'textarea', rows: 5, placeholder: '* Phương án đúng\nPhương án sai' },
      { name: 'correct_tf', label: 'Đáp án đúng', type: 'radio', options: [{ value: 'true', label: 'Đúng' }, { value: 'false', label: 'Sai' }] },
      { name: 'answer_hint', label: 'Gợi ý chấm (chỉ người chấm thấy)', type: 'textarea', rows: 2 },
      { name: 'explanation', label: 'Giải thích (hiện sau khi nộp nếu bài cho phép)', type: 'textarea', rows: 2 },
      { name: 'active', label: 'Sử dụng', type: 'checkbox', checkLabel: 'Câu hỏi đang dùng trong ngân hàng' },
    ],
    onChange: (v, f) => { f.show('options_text', ['single', 'multi'].includes(v.type)); f.show('correct_tf', v.type === 'truefalse'); f.show('answer_hint', v.type === 'short'); },
    onSubmit: (v) => {
      const body = { type: v.type, text: v.text, points: v.points || 1, explanation: v.explanation, answer_hint: v.answer_hint, active: v.active };
      if (v.type === 'truefalse') body.correct_tf = v.correct_tf;
      if (['single', 'multi'].includes(v.type)) {
        const old = (x && x.options) || [];
        body.options = String(v.options_text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const correct = l.startsWith('*'); const text = l.replace(/^\*\s*/, '');
          const same = old.find((o) => o.text === text);
          return { id: same ? same.id : undefined, text, correct };
        });
      }
      return x ? api.put(`/training/questions/${x.id}`, body) : api.post(`/training/quizzes/${quiz.id}/questions`, body);
    },
  });
}
async function questionBank(m, quiz) {
  const md = modal({ title: `Ngân hàng câu hỏi: ${quiz.title}`, size: 'xl', body: html`<div data-host></div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
  const host = $('[data-host]', md.el);
  let items = [];
  const load = async () => {
    try { items = (await api.get(`/training/quizzes/${quiz.id}/questions`)).items; } catch (err) { toastError(err); return; }
    host.innerHTML = String(html`<div class="row mb"><span class="small muted">${items.filter((x) => x.active).length} câu đang dùng${quiz.draw_count ? `, mỗi lượt rút ${quiz.draw_count} câu` : ''}</span><button class="btn sm primary ml-auto" data-add>${icon('plus', 'sm')} Thêm câu hỏi</button></div>
      ${items.length ? html`<table class="table"><thead><tr><th>#</th><th>Câu hỏi</th><th>Loại</th><th class="num">Điểm</th><th>Đáp án</th><th></th></tr></thead><tbody>${items.map((x, i) => html`<tr><td>${i + 1}</td>
        <td class="pre">${x.text}${x.active ? '' : html` ${badge('Ngừng dùng', 'gray')}`}</td><td class="small">${m.q_types[x.type]}</td><td class="num">${num(x.points, 2)}</td>
        <td class="small">${x.type === 'truefalse' ? (x.correct[0] === 'true' ? 'Đúng' : 'Sai') : x.type === 'short' ? 'Chấm tay' : x.options.filter((o) => x.correct.includes(o.id)).map((o) => o.text).join('; ')}</td>
        <td class="nowrap"><button class="btn xs ghost" data-e="${x.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-d="${x.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table>` : empty('Chưa có câu hỏi', 'help')}`);
  };
  on(host, 'click', '[data-add]', async () => { if (await questionForm(m, quiz)) load(); });
  on(host, 'click', '[data-e]', async (e, t) => { if (await questionForm(m, quiz, items.find((x) => x.id === Number(t.dataset.e)))) load(); });
  on(host, 'click', '[data-d]', async (e, t) => {
    if (!(await confirmDialog('Xóa câu hỏi này khỏi ngân hàng?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/training/questions/${t.dataset.d}`); load(); } catch (err) { toastError(err); }
  });
  await load();
}
async function enrollDialog(m, c) {
  const positions = store.positions || [];
  return formModal({
    title: `Ghi danh: ${c.title}`, size: 'lg', values: { mode: 'department' },
    fields: [
      { name: 'mode', label: 'Ghi danh theo', type: 'radio', required: true, options: [{ value: 'department', label: 'Phòng' }, { value: 'position', label: 'Chức danh, vị trí' }, { value: 'users', label: 'Danh sách người' }, { value: 'all', label: 'Toàn cơ quan' }] },
      { name: 'dept_ids', label: 'Phòng (gồm tổ trực thuộc)', type: 'checks', options: store.depts.map((d) => ({ value: d.id, label: d.name })) },
      { name: 'pos_ids', label: 'Chức danh', type: 'checks', options: positions.map((p) => ({ value: p.id, label: p.name })) },
      { name: 'user_ids', label: 'Nhân sự', type: 'users' },
      { name: 'due_date', label: 'Hạn hoàn thành', type: 'date', help: `Để trống: ${c.default_due_days || m.cfg.default_due_days} ngày kể từ hôm nay` },
    ],
    intro: c.status !== 'published' ? html`<div class="notice">Khóa học chưa mở: học viên được ghi danh nhưng chưa nhận thông báo cho đến khi mở khóa.</div>` : '',
    onChange: (v, f) => { f.show('dept_ids', v.mode === 'department'); f.show('pos_ids', v.mode === 'position'); f.show('user_ids', v.mode === 'users'); },
    onSubmit: (v) => api.post(`/training/courses/${c.id}/enroll`, {
      mode: v.mode, due_date: v.due_date || null,
      ids: (v.mode === 'department' ? v.dept_ids : v.mode === 'position' ? v.pos_ids : v.mode === 'users' ? v.user_ids : []).map(Number),
    }),
  });
}
async function courseEditPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Khóa học');
  const c = await api.get(`/training/courses/${ctx.params.id}`);
  ctx.setTitle(c.title);
  const tab = ['content', 'learners'].includes(ctx.query.tab) ? ctx.query.tab : 'content';
  const reload = () => ctx.setQuery({}, { replace: true });
  const st = c.stats || {};
  el.innerHTML = String(html`${shell(m, 'courses', counts)}
    <div class="row wrap mb"><a class="btn sm ghost" href="#/training/courses">${icon('arrow-left', 'sm')} Danh sách khóa học</a><h2 style="margin:0">${c.title}</h2>${statusBadge(map(m.course_status, COURSE_COLOR), c.status)}
      <span class="small muted">${c.code || ''}, ${m.course_kinds[c.kind]}</span>
      <div class="ml-auto row wrap"><a class="btn sm" href="#/training/learn/${c.id}">${icon('eye', 'sm')} Xem như học viên</a>
        ${c.can_manage ? html`<button class="btn sm" data-act="edit">${icon('edit', 'sm')} Sửa</button>
          ${c.status !== 'published' ? html`<button class="btn sm primary" data-status="published">Mở khóa học</button>` : html`<button class="btn sm" data-status="archived">Lưu trữ</button>`}
          ${c.status === 'published' ? html`<button class="btn sm" data-status="draft">Chuyển về soạn</button>` : ''}
          <button class="btn sm ghost" data-act="del" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</div></div>
    <div class="grid c4 mb"><div class="card stat"><div class="val">${st.enrolled || 0}</div><div class="lbl">Học viên</div></div><div class="card stat tone-green"><div class="val">${st.completed || 0}</div><div class="lbl">Hoàn thành</div></div>
      <div class="card stat tone-red"><div class="val">${st.overdue || 0}</div><div class="lbl">Quá hạn</div></div><div class="card stat"><div class="val">${c.hours ? num(c.hours) : ''}</div><div class="lbl">Số giờ</div></div></div>
    <div class="tabs"><a href="#/training/courses/${c.id}?tab=content" class="${tab === 'content' ? 'active' : ''}">${icon('book', 'sm')}Nội dung</a><a href="#/training/courses/${c.id}?tab=learners" class="${tab === 'learners' ? 'active' : ''}">${icon('users', 'sm')}Học viên, tiến độ</a></div>
    <div data-body></div>`);
  on(el, 'click', '[data-act=edit]', async () => { if (await courseForm(m, c)) reload(); });
  on(el, 'click', '[data-status]', async (e, t) => {
    if (!(await confirmDialog(`Chuyển khóa học sang “${m.course_status[t.dataset.status]}”?`))) return;
    try { await api.put(`/training/courses/${c.id}`, { status: t.dataset.status }); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=del]', async () => {
    if (!(await confirmDialog('Xóa khóa học này? Chỉ xóa được khi chưa có học viên.', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/training/courses/${c.id}`); ctx.navigate('/training/courses'); } catch (err) { toastError(err); }
  });
  const body = $('[data-body]', el);
  if (tab === 'content') {
    body.innerHTML = String(html`<div class="grid side"><div class="stack">
      ${c.description ? html`<div class="card card-body pre">${c.description}</div>` : ''}
      <section class="card"><div class="card-head">${icon('list')}<h3>Bài học</h3>${c.can_manage ? html`<div class="actions"><button class="btn sm" data-act="add-lesson">${icon('plus', 'sm')} Thêm bài học</button></div>` : ''}</div>
        ${c.lessons.length ? html`<table class="table"><thead><tr><th>#</th><th>Bài học</th><th>Loại</th><th>Bắt buộc</th><th></th></tr></thead><tbody>${c.lessons.map((l, i) => html`<tr><td>${i + 1}</td>
          <td><b>${l.title}</b>${l.file ? html`<div class="small muted">${l.file.original_name}</div>` : ''}${l.url ? html`<div class="small muted">${l.url}</div>` : ''}</td><td class="small">${m.lesson_kinds[l.kind]}</td><td>${l.required ? 'Có' : 'Tùy chọn'}</td>
          <td class="nowrap">${c.can_manage ? html`<button class="btn xs ghost" data-up="${i}" title="Lên" ${i === 0 ? raw('disabled') : ''}>${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-down="${i}" title="Xuống" ${i === c.lessons.length - 1 ? raw('disabled') : ''}>${icon('arrow-down', 'sm')}</button>
            <button class="btn xs ghost" data-el="${l.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-dl="${l.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table>` : empty('Chưa có bài học', 'list')}</section>
      <section class="card"><div class="card-head">${icon('check-square')}<h3>Bài kiểm tra</h3>${c.can_manage ? html`<div class="actions"><button class="btn sm" data-act="add-quiz">${icon('plus', 'sm')} Thêm bài kiểm tra</button></div>` : ''}</div>
        ${c.quizzes.length ? html`<table class="table"><thead><tr><th>Bài kiểm tra</th><th class="num">Câu hỏi</th><th>Thiết lập</th><th></th></tr></thead><tbody>${c.quizzes.map((q) => html`<tr><td><b>${q.title}</b>${q.required ? '' : html` ${badge('Tùy chọn', 'gray')}`}</td><td class="num">${q.question_count}</td>
          <td class="small">${q.time_limit_min ? `${q.time_limit_min} phút` : 'Không giới hạn thời gian'}, ${q.max_attempts ? `${q.max_attempts} lượt` : 'không giới hạn lượt'}, đạt từ ${num(q.pass_percent)}%${q.draw_count ? `, rút ${q.draw_count} câu` : ''}${q.shuffle_questions ? ', trộn câu' : ''}</td>
          <td class="nowrap"><button class="btn xs" data-bank="${q.id}">Ngân hàng câu hỏi</button>${c.can_manage ? html`<button class="btn xs ghost" data-eq="${q.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-dq="${q.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table>` : empty('Chưa có bài kiểm tra', 'check-square')}</section>
    </div><div class="stack">
      <section class="card"><div class="card-head">${icon('user-check')}<h3>Người chấm tự luận</h3>${c.can_manage ? html`<div class="actions"><button class="btn sm" data-act="graders">${icon('edit', 'sm')}</button></div>` : ''}</div>
        <div class="card-body">${c.graders.length ? c.graders.map((g) => html`<div>${g.full_name}</div>`) : html`<span class="muted small">Chưa chỉ định; người quản lý đào tạo chấm</span>`}</div></section>
      <div class="card card-body"><div class="detail-grid"><div class="k">Tự ghi danh</div><div>${c.self_enroll ? 'Có' : 'Không'}</div><div class="k">Chứng nhận</div><div>${c.certificate ? 'Có' : 'Không'}</div>
        <div class="k">Hạn mặc định</div><div>${c.default_due_days || m.cfg.default_due_days} ngày</div>${c.plan_item ? html`<div class="k">Kế hoạch</div><div><a href="#/training/plans/${c.plan_item.plan_id}">${c.plan_item.plan_title}</a></div>` : ''}</div></div>
    </div></div>`);
    const find = (id) => c.lessons.find((l) => l.id === Number(id));
    on(body, 'click', '[data-act=add-lesson]', async () => { if (await lessonForm(m, c)) reload(); });
    on(body, 'click', '[data-el]', async (e, t) => { if (await lessonForm(m, c, find(t.dataset.el))) reload(); });
    on(body, 'click', '[data-dl]', async (e, t) => {
      if (!(await confirmDialog('Xóa bài học này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/training/lessons/${t.dataset.dl}`); reload(); } catch (err) { toastError(err); }
    });
    const move = async (i, d) => { const ids = c.lessons.map((l) => l.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; try { await api.post(`/training/courses/${c.id}/lessons/reorder`, { ids }); reload(); } catch (err) { toastError(err); } };
    on(body, 'click', '[data-up]', (e, t) => move(Number(t.dataset.up), -1));
    on(body, 'click', '[data-down]', (e, t) => move(Number(t.dataset.down), 1));
    on(body, 'click', '[data-act=add-quiz]', async () => { if (await quizForm(m, c)) reload(); });
    on(body, 'click', '[data-eq]', async (e, t) => { if (await quizForm(m, c, c.quizzes.find((q) => q.id === Number(t.dataset.eq)))) reload(); });
    on(body, 'click', '[data-dq]', async (e, t) => {
      if (!(await confirmDialog('Xóa bài kiểm tra này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/training/quizzes/${t.dataset.dq}`); reload(); } catch (err) { toastError(err); }
    });
    on(body, 'click', '[data-bank]', (e, t) => questionBank(m, c.quizzes.find((q) => q.id === Number(t.dataset.bank))));
    on(body, 'click', '[data-act=graders]', async () => {
      if (await formModal({ title: 'Người chấm tự luận', values: { user_ids: c.graders.map((g) => g.user_id) }, fields: [{ name: 'user_ids', label: 'Người chấm', type: 'users' }], onSubmit: (v) => api.put(`/training/courses/${c.id}/graders`, { user_ids: v.user_ids || [] }) })) reload();
    });
    return;
  }
  // Học viên, tiến độ
  const rows = await api.get(`/training/courses/${c.id}/enrollments`);
  const q = ctx.query.q || ''; const f = ctx.query.f || '';
  const list = rows.filter((e) => (!q || unaccent(`${e.full_name} ${e.department_name || ''}`).includes(unaccent(q))) && (!f || (f === 'overdue' ? e.overdue : e.status === f)));
  const page = Number(ctx.query.page) || 1; const size = 50;
  body.innerHTML = String(html`<div class="filters"><input type="search" data-q placeholder="Tìm học viên, phòng…" value="${q}">
      <select data-f><option value="">Tất cả</option><option value="active" ${f === 'active' ? raw('selected') : ''}>Đang học</option><option value="completed" ${f === 'completed' ? raw('selected') : ''}>Đã hoàn thành</option><option value="overdue" ${f === 'overdue' ? raw('selected') : ''}>Quá hạn</option></select>
      <div class="ml-auto row"><button class="btn sm" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>
        ${c.can_manage ? html`<button class="btn sm" data-act="remind" ${c.status === 'published' ? '' : raw('disabled')}>${icon('bell', 'sm')} Nhắc người chưa hoàn thành</button><button class="btn sm primary" data-act="enroll">${icon('plus', 'sm')} Ghi danh</button>` : ''}</div></div>
    ${list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Học viên</th><th>Phòng</th><th>Ghi danh</th><th>Hạn</th><th>Tiến độ</th><th class="num">Điểm</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${list.slice((page - 1) * size, page * size).map((e) => html`<tr><td><b>${e.full_name}</b></td><td class="small">${e.department_name || ''}</td><td class="small">${fmtDate(e.enrolled_at)}</td><td class="small">${fmtDate(e.due_date)}</td>
        <td style="min-width:140px">${progressBar(e.progress_pct)}<span class="small muted">${e.progress_pct}%</span></td><td class="num">${e.best_percent === null ? '' : `${num(e.best_percent)}%`}</td>
        <td>${dueBadge(e)}${e.ack_at ? html`<div class="small muted">Xác nhận ${fmtDate(e.ack_at)}</div>` : ''}${e.certificate_no ? html`<div class="small"><a href="#/training/certificate/${e.id}">${e.certificate_no}</a></div>` : ''}</td>
        <td class="nowrap">${c.can_manage && e.status === 'active' ? html`<button class="btn xs ghost" data-due="${e.id}" title="Đổi hạn">${icon('calendar', 'sm')}</button><button class="btn xs ghost" data-cancel="${e.id}" title="Hủy ghi danh">${icon('x', 'sm')}</button>` : ''}
          ${c.can_manage && e.status === 'completed' && !e.hrm_record_id && m.has_hrm ? html`<button class="btn xs" data-hrm="${e.id}" title="Ghi kết quả vào hồ sơ đào tạo">Ghi hồ sơ</button>` : ''}</td></tr>`)}</tbody></table></div>${list.length > size ? pager({ page, size, total: list.length }) : ''}`
    : html`<div class="card">${empty('Chưa có học viên', 'users')}</div>`}`);
  $('[data-q]', body).addEventListener('input', debounce((e) => ctx.setQuery({ q: e.target.value, page: '' }, { replace: true }), 400));
  $('[data-f]', body).addEventListener('change', (e) => ctx.setQuery({ f: e.target.value, page: '' }, { replace: true }));
  on(body, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }, { replace: true }));
  on(body, 'click', '[data-act=xlsx]', () => download(`/api/training/courses/${c.id}/enrollments?format=xlsx`));
  on(body, 'click', '[data-act=enroll]', async () => { const r = await enrollDialog(m, c); if (r) { toast(`Ghi danh mới ${r.added}, ghi danh lại ${r.reactivated}, đã có ${r.existing}`, 'success'); reload(); } });
  on(body, 'click', '[data-act=remind]', async () => { try { const r = await api.post(`/training/courses/${c.id}/remind`); toast(`Đã nhắc ${r.sent} học viên`, 'success'); } catch (err) { toastError(err); } });
  on(body, 'click', '[data-due]', async (e, t) => {
    const en = rows.find((x) => x.id === Number(t.dataset.due));
    if (await formModal({ title: `Đổi hạn: ${en.full_name}`, size: 'sm', values: en, fields: [{ name: 'due_date', label: 'Hạn hoàn thành', type: 'date' }], onSubmit: (v) => api.put(`/training/enrollments/${en.id}`, v) })) reload();
  });
  on(body, 'click', '[data-cancel]', async (e, t) => {
    if (!(await confirmDialog('Hủy ghi danh học viên này?', { danger: true, okText: 'Hủy ghi danh' }))) return;
    try { await api.del(`/training/enrollments/${t.dataset.cancel}`); reload(); } catch (err) { toastError(err); }
  });
  on(body, 'click', '[data-hrm]', async (e, t) => { try { await api.post(`/training/enrollments/${t.dataset.hrm}/hrm-sync`); toast('Đã ghi vào hồ sơ đào tạo', 'success'); reload(); } catch (err) { toastError(err); } });
}

// =====================================================================================================
// KẾ HOẠCH ĐÀO TẠO, BỒI DƯỠNG NĂM
// =====================================================================================================
async function plansPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Kế hoạch đào tạo');
  const year = ctx.query.year || '';
  const rows = await api.get('/training/plans', { year });
  el.innerHTML = String(html`${shell(m, 'plans', counts)}
    <div class="filters"><label class="small muted">Năm <input type="number" data-f="year" value="${year}" placeholder="Tất cả" style="min-width:110px"></label>
      ${m.perms.manage ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Lập kế hoạch năm</button>` : ''}</div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Năm</th><th>Kế hoạch</th><th class="num">Số khóa, lớp</th><th class="num">Kinh phí dự kiến</th><th>Trạng thái</th><th>Người lập</th></tr></thead><tbody>
      ${rows.map((p) => html`<tr class="clickable" data-href="/training/plans/${p.id}"><td>${p.year}</td><td><b>${p.title}</b></td><td class="num">${p.item_count}</td><td class="num">${money(p.total_budget)}</td><td>${statusBadge(map(m.plan_status, PLAN_COLOR), p.status)}</td><td>${p.created_by_name || ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có kế hoạch đào tạo, bồi dưỡng', 'calendar')}</div>`}`);
  $('[data-f=year]', el).addEventListener('change', (e) => ctx.setQuery({ year: e.target.value }, { replace: true }));
  on(el, 'click', 'tr[data-href]', (e, t) => ctx.navigate(t.dataset.href));
  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({ title: 'Lập kế hoạch đào tạo, bồi dưỡng năm', fields: [{ name: 'year', label: 'Năm', type: 'number', required: true, value: yearNow() + 1 }, { name: 'title', label: 'Tên kế hoạch', required: true, full: true, value: `Kế hoạch đào tạo, bồi dưỡng viên chức, người lao động năm ${yearNow() + 1}` }, { name: 'note', label: 'Căn cứ, mục tiêu', type: 'textarea', rows: 3 }], onSubmit: (v) => api.post('/training/plans', v) });
    if (r && r.id) ctx.navigate(`/training/plans/${r.id}`);
  });
}
function planItemForm(m, p, it = null, limited = false) {
  const all = [
    { name: 'name', label: 'Khóa, lớp', required: true, full: true }, { name: 'kind', label: 'Hình thức', type: 'select', required: true, options: Object.entries(m.item_kinds).map(([value, label]) => ({ value, label })) },
    { name: 'target', label: 'Đối tượng', placeholder: 'VD: Viên chức Phòng Quản lý công trình' }, { name: 'participants', label: 'Số người dự kiến', type: 'number', min: 0 },
    { name: 'start_date', label: 'Từ ngày', type: 'date' }, { name: 'end_date', label: 'Đến ngày', type: 'date' }, { name: 'time_text', label: 'Thời gian (nếu chưa có ngày cụ thể)', placeholder: 'VD: Quý III' },
    { name: 'organizer', label: 'Đơn vị tổ chức' }, { name: 'budget', label: 'Kinh phí dự kiến (đồng)', type: 'number', min: 0 }, { name: 'funding_source', label: 'Nguồn kinh phí' },
  ];
  const tail = [{ name: 'status', label: 'Trạng thái', type: 'select', options: Object.entries(m.item_status).map(([value, label]) => ({ value, label })) }, { name: 'actual_cost', label: 'Kinh phí thực hiện (đồng)', type: 'number', min: 0 }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }];
  return formModal({
    title: it ? (limited ? 'Cập nhật tình hình thực hiện' : 'Sửa khóa, lớp') : 'Thêm khóa, lớp', size: 'lg', values: it || { kind: 'internal', status: 'planned' },
    fields: limited ? tail : [...all, ...tail], onSubmit: (v) => (it ? api.put(`/training/plans/${p.id}/items/${it.id}`, v) : api.post(`/training/plans/${p.id}/items`, v)),
  });
}
async function planDetailPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Kế hoạch đào tạo');
  const p = await api.get(`/training/plans/${ctx.params.id}`);
  ctx.setTitle(p.title);
  const reload = () => ctx.setQuery({}, { replace: true });
  const total = p.items.filter((i) => i.status !== 'cancelled').reduce((s, i) => s + (Number(i.budget) || 0), 0);
  el.innerHTML = String(html`${shell(m, 'plans', counts)}
    <div class="row wrap mb"><a class="btn sm ghost" href="#/training/plans">${icon('arrow-left', 'sm')} Danh sách kế hoạch</a><h2 style="margin:0">${p.title}</h2>${statusBadge(map(m.plan_status, PLAN_COLOR), p.status)}
      <div class="ml-auto row wrap"><button class="btn sm" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>
        ${p.can_edit ? html`<button class="btn sm" data-act="add">${icon('plus', 'sm')} Thêm khóa, lớp</button><button class="btn sm primary" data-act="submit">${icon('send', 'sm')} Trình lãnh đạo duyệt</button><button class="btn sm ghost" data-act="del" title="Xóa">${icon('trash', 'sm')}</button>` : ''}
        ${p.can_decide ? html`<button class="btn sm success" data-act="approve">Duyệt</button><button class="btn sm danger" data-act="reject">Không duyệt</button>` : ''}</div></div>
    <div class="card card-body mb"><div class="detail-grid"><div class="k">Năm</div><div>${p.year}</div><div class="k">Người lập</div><div>${p.created_by_name || ''}</div>
      ${p.decided_at ? html`<div class="k">${p.status === 'approved' ? 'Duyệt' : 'Không duyệt'}</div><div>${p.decided_by_name || ''}, ${fmtDateTime(p.decided_at)}${p.decision_note ? `: ${p.decision_note}` : ''}</div>` : ''}
      ${p.note ? html`<div class="k">Căn cứ, mục tiêu</div><div class="pre">${p.note}</div>` : ''}<div class="k">Tổng kinh phí dự kiến</div><div><b>${money(total)}</b></div></div></div>
    ${p.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Khóa, lớp</th><th>Hình thức</th><th>Đối tượng</th><th>Thời gian</th><th class="num">Kinh phí dự kiến</th><th class="num">Thực hiện</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${p.items.map((i) => html`<tr><td><b>${i.name}</b>${i.organizer ? html`<div class="small muted">${i.organizer}</div>` : ''}${i.course_id ? html`<div class="small"><a href="#/training/courses/${i.course_id}">Khóa học nội bộ: ${i.course_title || ''}</a></div>` : ''}</td>
        <td class="small">${m.item_kinds[i.kind]}</td><td class="small">${i.target || ''}${i.participants ? html`<div class="muted">${i.participants} người</div>` : ''}</td>
        <td class="small">${i.start_date ? `${fmtDate(i.start_date)}${i.end_date ? ` đến ${fmtDate(i.end_date)}` : ''}` : (i.time_text || '')}</td><td class="num">${money(i.budget)}</td><td class="num">${money(i.actual_cost)}</td>
        <td>${statusBadge(map(m.item_status, ITEM_COLOR), i.status)}</td>
        <td class="nowrap">${p.can_update_items ? html`<button class="btn xs ghost" data-edit="${i.id}" title="${p.can_edit ? 'Sửa' : 'Cập nhật thực hiện'}">${icon('edit', 'sm')}</button>` : ''}${p.can_edit ? html`<button class="btn xs ghost" data-rm="${i.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}
          ${p.can_update_items && !i.course_id && i.kind !== 'external' ? html`<button class="btn xs" data-course="${i.id}">Tạo khóa học nội bộ</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Kế hoạch chưa có khóa, lớp nào', 'list')}</div>`}
    <div class="card card-body mt" data-files></div>`);
  mountAttachments($('[data-files]', el), { entity: 'tr_plan', entityId: p.id, canUpload: m.perms.manage, title: 'Văn bản kèm theo' });
  const find = (id) => p.items.find((i) => i.id === Number(id));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/training/plans/${p.id}/export?format=xlsx`));
  on(el, 'click', '[data-act=add]', async () => { if (await planItemForm(m, p)) reload(); });
  on(el, 'click', '[data-edit]', async (e, t) => { if (await planItemForm(m, p, find(t.dataset.edit), !p.can_edit)) reload(); });
  on(el, 'click', '[data-rm]', async (e, t) => { if (!(await confirmDialog('Bỏ khóa, lớp này khỏi kế hoạch?', { danger: true, okText: 'Bỏ' }))) return; try { await api.del(`/training/plans/${p.id}/items/${t.dataset.rm}`); reload(); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-course]', async (e, t) => { try { const r = await api.post(`/training/plans/${p.id}/items/${t.dataset.course}/course`); ctx.navigate(`/training/courses/${r.course_id}`); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-act=submit]', async () => { if (!(await confirmDialog('Trình lãnh đạo Ban duyệt kế hoạch này?', { okText: 'Trình duyệt' }))) return; try { await api.post(`/training/plans/${p.id}/submit`); reload(); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-act=del]', async () => { if (!(await confirmDialog('Xóa kế hoạch này?', { danger: true, okText: 'Xóa' }))) return; try { await api.del(`/training/plans/${p.id}`); ctx.navigate('/training/plans'); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-act=approve]', async () => { if (!(await confirmDialog('Duyệt kế hoạch đào tạo, bồi dưỡng này?', { okText: 'Duyệt' }))) return; try { await api.post(`/training/plans/${p.id}/approve`, {}); reload(); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-act=reject]', async () => { const note = await promptDialog({ title: 'Không duyệt kế hoạch', label: 'Lý do', multiline: true, required: true, okText: 'Không duyệt' }); if (note === null) return; try { await api.post(`/training/plans/${p.id}/reject`, { note }); reload(); } catch (err) { toastError(err); } });
}

// =====================================================================================================
// BÁO CÁO
// =====================================================================================================
async function reportsPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Báo cáo đào tạo');
  const q = ctx.query;
  const by = ['person', 'department', 'course', 'detail'].includes(q.by) ? q.by : 'course';
  const params = { by, year: q.year, department_id: q.department_id };
  const d = await api.get('/training/reports', params);
  const deptOpts = m.perms.manage ? store.depts : store.depts.filter((x) => (store.me.managedDeptIds || []).includes(x.id));
  const agg = (r) => html`<td class="num">${r.enrolled}</td><td class="num">${r.completed}</td><td class="num">${r.in_progress}</td><td class="num">${r.overdue ? html`<span class="text-danger">${r.overdue}</span>` : 0}</td><td class="num">${r.rate === null ? '' : `${num(r.rate)}%`}</td><td class="num">${r.avg_score === null ? '' : `${num(r.avg_score)}%`}</td><td class="num">${num(r.hours)}</td>`;
  const aggHead = html`<th class="num">Ghi danh</th><th class="num">Hoàn thành</th><th class="num">Đang học</th><th class="num">Quá hạn</th><th class="num">Tỷ lệ hoàn thành</th><th class="num">Điểm TB</th><th class="num">Giờ đã học</th>`;
  const head = { course: html`<th>Khóa học</th><th>Loại</th>`, department: html`<th>Phòng</th><th class="num">Số người</th>`, person: html`<th>Họ và tên</th><th>Phòng</th>` }[by];
  const cells = (r) => ({ course: html`<td><b>${r.title}</b><div class="small muted">${r.code || ''}</div></td><td class="small">${m.course_kinds[r.kind]}</td>`, department: html`<td>${r.name}</td><td class="num">${r.people}</td>`, person: html`<td>${r.full_name}</td><td class="small">${r.department_name || ''}</td>` }[by]);
  el.innerHTML = String(html`${shell(m, 'reports', counts)}
    <div class="filters"><div class="row">${[['course', 'Theo khóa'], ['department', 'Theo phòng'], ['person', 'Theo người'], ['detail', 'Chi tiết']].map(([k, l]) => html`<button class="btn sm ${by === k ? 'primary' : ''}" data-by="${k}">${l}</button>`)}</div>
      <label class="small muted">Năm ghi danh <input type="number" data-f="year" value="${q.year || ''}" placeholder="Tất cả" style="min-width:110px"></label>
      ${deptOpts.length ? html`<select data-f="department_id"><option value="">${m.perms.manage ? 'Toàn cơ quan' : 'Các phòng tôi phụ trách'}</option>${deptOpts.map((x) => html`<option value="${x.id}" ${String(q.department_id) === String(x.id) ? raw('selected') : ''}>${x.name}</option>`)}</select>` : ''}
      <button class="btn sm ml-auto" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button></div>
    ${d.scope === 'self' ? html`<div class="notice mb">Báo cáo của chính bạn. Người quản lý đào tạo xem toàn cơ quan; trưởng phòng xem phòng mình phụ trách.</div>` : ''}
    ${!d.rows.length ? html`<div class="card">${empty('Chưa có số liệu', 'bar-chart')}</div>` : by === 'detail'
    ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Khóa học</th><th>Ghi danh</th><th>Hạn</th><th class="num">Tiến độ</th><th class="num">Điểm</th><th>Trạng thái</th><th>Hoàn thành</th></tr></thead><tbody>
      ${d.rows.slice(0, 500).map((r) => html`<tr><td>${r.full_name}</td><td class="small">${r.department_name || ''}</td><td>${r.title}</td><td class="small">${fmtDate(r.enrolled_at)}</td><td class="small">${fmtDate(r.due_date)}</td><td class="num">${r.progress_pct}%</td><td class="num">${r.best_percent === null ? '' : `${num(r.best_percent)}%`}</td>
        <td>${r.overdue ? badge('Quá hạn', 'red') : badge(m.enr_status[r.status], r.status === 'completed' ? 'green' : 'blue')}</td><td class="small">${fmtDate(r.completed_at)}${r.certificate_no ? html`<div>${r.certificate_no}</div>` : ''}</td></tr>`)}</tbody></table></div>${d.rows.length > 500 ? html`<div class="small muted mt">Hiển thị 500 dòng đầu; xuất Excel để xem đủ ${d.rows.length} dòng.</div>` : ''}`
      : html`<div class="table-wrap"><table class="table"><thead><tr>${head}${aggHead}</tr></thead><tbody>${d.rows.map((r) => html`<tr>${cells(r)}${agg(r)}</tr>`)}</tbody></table></div>`}`);
  on(el, 'click', '[data-by]', (e, t) => ctx.setQuery({ by: t.dataset.by }, { replace: true }));
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/training/reports${qs({ ...params, format: 'xlsx' })}`));
}

// =====================================================================================================
// CẤU HÌNH
// =====================================================================================================
async function settingsPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Cấu hình đào tạo');
  const s = await api.get('/training/settings');
  const c = s.cfg; const t = s.certificate;
  el.innerHTML = String(html`${shell(m, 'settings', counts)}
    <div class="grid c2">
      <section class="card"><div class="card-head">${icon('settings')}<h3>Thiết lập chung</h3><div class="actions"><button class="btn sm" data-act="cfg">${icon('edit', 'sm')} Sửa</button></div></div><div class="card-body"><div class="detail-grid">
        <div class="k">Nhắc trước hạn</div><div>${c.remind_days} ngày</div><div class="k">Hạn hoàn thành mặc định</div><div>${c.default_due_days} ngày kể từ ghi danh</div>
        <div class="k">Điểm đạt mặc định</div><div>${num(c.default_pass_percent)}%</div><div class="k">Báo trưởng phòng khi quá hạn</div><div>${c.notify_manager_overdue ? 'Có' : 'Không'}</div>
        <div class="k">Ghi kết quả vào hồ sơ đào tạo</div><div>${c.hrm_sync ? 'Có' : 'Không'}${m.has_hrm ? '' : ' (module Hồ sơ chưa sẵn sàng)'}</div><div class="k">Tiền tố số chứng nhận</div><div>${c.cert_prefix}-năm-số thứ tự</div></div>
        <div class="small muted mt">${s.legal_basis}</div></div></section>
      <section class="card"><div class="card-head">${icon('award')}<h3>Mẫu chứng nhận hoàn thành</h3><div class="actions"><button class="btn sm" data-act="cert">${icon('edit', 'sm')} Sửa</button></div></div><div class="card-body">
        <div class="center"><b>${t.title}</b><div>${t.subtitle || ''}</div></div><div class="pre small mt">${t.body}</div>
        <div class="small mt">Người ký: ${t.signer_title || ''} ${t.signer_name || '(lấy tên Giám đốc trong hệ thống)'}, địa danh: ${t.place || ''}</div>
        <div class="small muted mt">Biến: ${Object.entries(s.vars).map(([k, v]) => `{{${k}}} ${v.toLowerCase()}`).join('; ')}</div></div></section></div>`);
  const save = (b) => api.put('/training/settings', b).then(async () => { await meta(true); toast('Đã lưu cấu hình', 'success'); ctx.setQuery({}, { replace: true }); });
  on(el, 'click', '[data-act=cfg]', () => formModal({
    title: 'Thiết lập chung', values: { ...c, notify_manager_overdue: !!c.notify_manager_overdue, hrm_sync: !!c.hrm_sync },
    fields: [
      { name: 'remind_days', label: 'Nhắc trước hạn (ngày)', type: 'number', min: 0, required: true }, { name: 'default_due_days', label: 'Hạn hoàn thành mặc định (ngày)', type: 'number', min: 1, required: true },
      { name: 'default_pass_percent', label: 'Điểm đạt mặc định (%)', type: 'number', min: 0, max: 100, required: true }, { name: 'cert_prefix', label: 'Tiền tố số chứng nhận', required: true },
      { name: 'notify_manager_overdue', label: 'Quá hạn', type: 'checkbox', checkLabel: 'Báo cho trưởng phòng khi học viên quá hạn' },
      { name: 'hrm_sync', label: 'Hồ sơ nhân sự', type: 'checkbox', checkLabel: 'Ghi kết quả hoàn thành vào hồ sơ đào tạo – bồi dưỡng' },
    ],
    onSubmit: (v) => save({ cfg: v }),
  }));
  on(el, 'click', '[data-act=cert]', () => formModal({
    title: 'Mẫu chứng nhận', size: 'lg', values: t,
    fields: [{ name: 'title', label: 'Tiêu đề', required: true }, { name: 'subtitle', label: 'Dòng phụ' }, { name: 'body', label: 'Nội dung (mỗi dòng một đoạn)', type: 'textarea', rows: 6, required: true },
      { name: 'signer_title', label: 'Chức vụ người ký' }, { name: 'signer_name', label: 'Họ tên người ký (để trống: Giám đốc)' }, { name: 'place', label: 'Địa danh' }],
    intro: html`<div class="small muted">Biến: ${Object.keys(s.vars).map((k) => `{{${k}}}`).join(', ')}</div>`,
    onSubmit: (v) => save({ certificate: v }),
  }));
}

export default {
  routes: [
    { path: '/training', render: myPage },
    { path: '/training/learn/:id', render: learnPage },
    { path: '/training/attempts/:id', render: attemptPage },
    { path: '/training/grading', render: gradingPage },
    { path: '/training/grading/:id', render: gradeOnePage },
    { path: '/training/certificate/:id', render: certificatePage },
    { path: '/training/courses', render: coursesPage },
    { path: '/training/courses/:id', render: courseEditPage },
    { path: '/training/plans', render: plansPage },
    { path: '/training/plans/:id', render: planDetailPage },
    { path: '/training/reports', render: reportsPage },
    { path: '/training/settings', render: settingsPage },
  ],
};
