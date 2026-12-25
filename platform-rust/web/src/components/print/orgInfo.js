import { reactive } from 'vue';
import { api } from '@/api/client';

const DEFAULT_PARENT = 'ỦY BAN NHÂN DÂN PHƯỜNG BÌNH QUỚI';
const DEFAULT_ORG = 'BAN QUẢN LÝ DỰ ÁN ĐẦU TƯ XÂY DỰNG PHƯỜNG BÌNH QUỚI';

const orgState = reactive({
  loaded: false,
  parentOrg: DEFAULT_PARENT,
  orgName: DEFAULT_ORG,
  place: 'Bình Quới'
});

let inflight = null;

/** Đọc tên cơ quan chủ quản và tên Ban từ `/api/meetings/meta` (dùng chung mọi bản in). */
export async function loadOrgInfo(force = false) {
  if (orgState.loaded && !force) return orgState;
  if (inflight && !force) return inflight;
  inflight = (async () => {
    try {
      const m = await api.get('/api/meetings/meta');
      if (m?.parentOrg) orgState.parentOrg = String(m.parentOrg);
      if (m?.orgName) orgState.orgName = String(m.orgName);
      orgState.loaded = true;
    } catch {
      // Giữ giá trị mặc định hành chính khi không nạp được cấu hình đơn vị
    } finally {
      inflight = null;
    }
    return orgState;
  })();
  return inflight;
}

export function useOrgInfo() {
  if (!orgState.loaded && !inflight) loadOrgInfo();
  return orgState;
}

export function fmtPrintDate(v) {
  if (!v) return '';
  const s = String(v).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtPrintDateTime(v) {
  if (!v) return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s)) {
    return `${s.slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return s;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtLongDate(v, blank = false) {
  if (!v) {
    return blank ? 'ngày …… tháng …… năm ……' : fmtLongDate(new Date());
  }
  if (v instanceof Date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `ngày ${pad(v.getDate())} tháng ${pad(v.getMonth() + 1)} năm ${v.getFullYear()}`;
  }
  const s = String(v).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return `ngày ${s.slice(8, 10)} tháng ${s.slice(5, 7)} năm ${s.slice(0, 4)}`;
  }
  return fmtLongDate(new Date());
}

export function fmtPrintNum(v, decimals = 2) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals
  });
}

let pageStyleEl = null;

/** Kích hoạt chế độ in đúng khổ A4 dọc/ngang và ẩn toàn bộ khung ứng dụng. */
export function triggerPrint({ landscape = false, margin = '', fileTitle = '' } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const pageMargin = margin || (landscape ? '10mm 10mm 12mm 14mm' : '15mm 15mm 15mm 25mm');
  const size = landscape ? 'A4 landscape' : 'A4 portrait';

  if (pageStyleEl) pageStyleEl.remove();
  pageStyleEl = document.createElement('style');
  pageStyleEl.setAttribute('data-ps-page', '1');
  pageStyleEl.textContent = `@media print { @page { size: ${size}; margin: ${pageMargin}; } }`;
  document.head.appendChild(pageStyleEl);

  const prevTitle = document.title;
  if (fileTitle) document.title = fileTitle;
  document.body.classList.add('ps-printing');

  const cleanup = () => {
    document.body.classList.remove('ps-printing');
    if (fileTitle) document.title = prevTitle;
    if (pageStyleEl) {
      pageStyleEl.remove();
      pageStyleEl = null;
    }
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);
  requestAnimationFrame(() => {
    window.print();
    // Dự phòng nếu trình duyệt không phát sự kiện afterprint
    setTimeout(cleanup, 1500);
  });
}
