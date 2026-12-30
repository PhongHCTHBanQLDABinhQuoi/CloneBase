'use strict';
/** Địa danh ghi trên văn bản: giá trị riêng của phân hệ → settings `org.place` → mặc định.
 *  Khớp `platform_core::cau_hinh::dia_danh` (Rust). */
const MAC_DINH = 'Bình Quới';
module.exports = (settings, rieng) => String(rieng || '').trim() || String(settings.get('org.place', '') || '').trim() || MAC_DINH;
