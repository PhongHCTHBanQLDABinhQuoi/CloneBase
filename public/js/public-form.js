// Trang BIỂU MẪU CÔNG KHAI (/form.html?f=<mã>): độc lập với ứng dụng chính (không dùng app.js), tuân CSP script-src 'self'.
// Mọi dữ liệu hiển thị đều gán bằng textContent (không dùng innerHTML với dữ liệu) để chống chèn mã.
(function () {
  'use strict';
  var root = document.getElementById('pf-root');
  var token = new URLSearchParams(location.search).get('f') || '';
  var API = '/api/public/tables/forms/' + encodeURIComponent(token);

  function h(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') e.textContent = v;
      else if (k === 'className') e.className = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function state(msg, kind) {
    clear(root);
    root.appendChild(h('div', { className: 'pf-state' + (kind ? ' ' + kind : '') }, [h('div', { className: 'pf-state-title', text: msg.title }), msg.body ? h('p', { text: msg.body }) : null]));
  }
  function paragraphs(text) {
    return String(text || '').split(/\n{2,}/).filter(Boolean).map(function (p) {
      var el = h('p');
      p.split('\n').forEach(function (line, i) { if (i) el.appendChild(document.createElement('br')); el.appendChild(document.createTextNode(line)); });
      return el;
    });
  }
  function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }

  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
    state({ title: 'Đường dẫn biểu mẫu không hợp lệ', body: 'Vui lòng kiểm tra lại đường dẫn được cung cấp.' }, 'error');
    return;
  }

  fetch(API, { headers: { Accept: 'application/json' }, credentials: 'omit' }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) { return { res: res, data: data }; });
  }).then(function (x) {
    if (!x.res.ok) {
      state({ title: x.res.status === 429 ? 'Bạn truy cập quá nhiều lần' : 'Biểu mẫu không tồn tại hoặc đã ngừng nhận phản hồi', body: x.data.error || '' }, 'error');
      return;
    }
    render(x.data);
  }).catch(function () {
    state({ title: 'Không kết nối được máy chủ', body: 'Vui lòng kiểm tra kết nối mạng rồi tải lại trang.' }, 'error');
  });

  function render(cfg) {
    document.title = cfg.name + ' – Biểu mẫu trực tuyến';
    if (cfg.org_name) document.getElementById('pf-org').textContent = cfg.org_name;
    clear(root);
    var form = h('form', { className: 'pf-form', novalidate: true, autocomplete: 'on' });
    root.appendChild(h('h1', { className: 'pf-title', text: cfg.name }));
    if (cfg.intro) root.appendChild(h('div', { className: 'pf-intro' }, paragraphs(cfg.intro)));
    root.appendChild(h('p', { className: 'pf-req-note' }, ['Các mục có dấu ', h('span', { className: 'req', text: '*' }), ' là bắt buộc.']));
    var alertBox = h('div', { className: 'pf-alert', role: 'alert', hidden: true });
    root.appendChild(alertBox);
    var fileInputs = [];

    cfg.fields.forEach(function (f, idx) {
      var id = 'pf_' + idx;
      var input;
      var wrap = h('div', { className: 'field pf-field', 'data-name': f.name });
      var label = h('label', { className: 'lbl', for: id }, [f.label, f.required ? h('span', { className: 'req', text: ' *' }) : null]);
      switch (f.type) {
        case 'longtext':
          input = h('textarea', { id: id, name: f.name, rows: 5, maxlength: f.maxlength || 5000, required: f.required });
          break;
        case 'number': case 'currency':
          input = h('input', { id: id, name: f.name, type: 'text', inputmode: f.decimals ? 'decimal' : 'numeric', required: f.required, maxlength: 30, placeholder: f.type === 'currency' ? 'Số tiền (đồng)' : '' });
          break;
        case 'date':
          input = h('input', { id: id, name: f.name, type: f.with_time ? 'datetime-local' : 'date', required: f.required });
          break;
        case 'select':
          input = h('select', { id: id, name: f.name, required: f.required }, [h('option', { value: '', text: '— Chọn —' })].concat((f.choices || []).map(function (c) { return h('option', { value: c, text: c }); })));
          break;
        case 'multiselect':
          label = h('div', { className: 'lbl', id: id + '_l' }, [f.label, f.required ? h('span', { className: 'req', text: ' *' }) : null]);
          input = h('div', { className: 'checks', role: 'group', 'aria-labelledby': id + '_l' }, (f.choices || []).map(function (c) {
            return h('label', { className: 'check' }, [h('input', { type: 'checkbox', name: f.name, value: c }), ' ' + c]);
          }));
          break;
        case 'checkbox':
          label = null;
          input = h('label', { className: 'check' }, [h('input', { id: id, type: 'checkbox', name: f.name, value: '1', required: f.required }), ' ', f.label, f.required ? h('span', { className: 'req', text: ' *' }) : null]);
          break;
        case 'file': {
          var fin = h('input', { id: id, name: f.name, type: 'file', multiple: (f.max_files || 1) > 1, accept: cfg.accept || '' });
          var list = h('div', { className: 'pf-files small muted' });
          fin.addEventListener('change', function () {
            clear(list);
            Array.prototype.forEach.call(fin.files, function (fl) { list.appendChild(h('div', { text: fl.name + ' (' + fmtSize(fl.size) + ')' })); });
          });
          fileInputs.push({ f: f, el: fin });
          input = h('div', {}, [fin, list]);
          break;
        }
        default:
          input = h('input', { id: id, name: f.name, type: 'text', maxlength: f.maxlength || 1000, required: f.required, autocomplete: /thư điện tử|email/i.test(f.label) ? 'email' : (/họ và tên|họ tên/i.test(f.label) ? 'name' : (/điện thoại/i.test(f.label) ? 'tel' : 'off')) });
      }
      if (label) wrap.appendChild(label);
      wrap.appendChild(input);
      var help = f.help || (f.type === 'file' ? 'Tối đa ' + (f.max_files || 1) + ' tệp, mỗi tệp không quá ' + cfg.max_file_mb + ' MB (PDF, ảnh, Word, Excel, nén).' : '');
      if (help) wrap.appendChild(h('div', { className: 'help', text: help }));
      wrap.appendChild(h('div', { className: 'err' }));
      form.appendChild(wrap);
    });

    // Trường có điều kiện: ẩn thì khóa luôn ô nhập (không gửi đi, không kiểm bắt buộc).
    var shown = {};
    function applyRules() {
      cfg.fields.forEach(function (f) {
        var ok = true;
        if (f.show_if) {
          ok = !!shown[f.show_if.name] && Array.prototype.some.call(form.querySelectorAll('[name="' + f.show_if.name + '"]'), function (x) {
            return (x.type === 'checkbox' ? x.checked : true) && x.value === f.show_if.value;
          });
        }
        shown[f.name] = ok;
        var w = form.querySelector('[data-name="' + f.name + '"]');
        w.hidden = !ok;
        Array.prototype.forEach.call(w.querySelectorAll('input, select, textarea'), function (x) { x.disabled = !ok; });
      });
    }
    form.addEventListener('change', applyRules);

    // Ô bẫy chống bot: ẩn khỏi người dùng và trình đọc màn hình
    form.appendChild(h('div', { className: 'pf-hp', 'aria-hidden': 'true' }, [
      h('label', { for: 'pf_website', text: 'Trang web (để trống)' }), h('input', { id: 'pf_website', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' }),
    ]));
    form.appendChild(h('input', { type: 'hidden', name: '_ts', value: cfg.ts }));
    form.appendChild(h('input', { type: 'hidden', name: '_sig', value: cfg.sig }));
    var btn = h('button', { className: 'btn primary pf-submit', type: 'submit', text: 'Gửi' });
    form.appendChild(h('div', { className: 'pf-actions' }, [btn]));
    root.appendChild(form);
    applyRules();

    function setErr(name, msg) {
      var w = form.querySelector('[data-name="' + name + '"]');
      if (!w) return;
      w.classList.toggle('invalid', !!msg);
      w.querySelector('.err').textContent = msg || '';
    }
    function validate() {
      var first = null;
      cfg.fields.forEach(function (f) {
        if (!shown[f.name]) { setErr(f.name, ''); return; }
        var msg = '';
        var els = form.querySelectorAll('[name="' + f.name + '"]');
        if (f.type === 'file') {
          var fl = els[0].files;
          if (f.required && !fl.length) msg = 'Vui lòng đính kèm tệp';
          else if (fl.length > (f.max_files || 1)) msg = 'Tối đa ' + (f.max_files || 1) + ' tệp';
          else Array.prototype.forEach.call(fl, function (x) { if (x.size > cfg.max_file_mb * 1048576) msg = 'Tệp "' + x.name + '" vượt quá ' + cfg.max_file_mb + ' MB'; });
        } else if (f.type === 'multiselect') {
          if (f.required && !Array.prototype.some.call(els, function (x) { return x.checked; })) msg = 'Vui lòng chọn ít nhất một mục';
        } else if (f.type === 'checkbox') {
          if (f.required && !els[0].checked) msg = 'Vui lòng đánh dấu mục này';
        } else {
          var v = String(els[0].value || '').trim();
          if (f.required && !v) msg = 'Vui lòng nhập ' + f.label.toLowerCase();
          else if (v && (f.type === 'number' || f.type === 'currency') && !/^-?[\d.,\s]+$/.test(v)) msg = 'Vui lòng nhập số';
          else if (v && /thư điện tử|email/i.test(f.label) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) msg = 'Thư điện tử không hợp lệ';
        }
        setErr(f.name, msg);
        if (msg && !first) first = form.querySelector('[data-name="' + f.name + '"] input, [data-name="' + f.name + '"] textarea, [data-name="' + f.name + '"] select');
      });
      if (first) first.focus();
      return !first;
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      alertBox.hidden = true;
      if (!validate()) return;
      btn.disabled = true; btn.textContent = 'Đang gửi…';
      var fd = new FormData(form);
      fetch(API, { method: 'POST', body: fd, credentials: 'omit', headers: { 'X-Requested-With': 'qtdh', Accept: 'application/json' } })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { res: res, data: data }; }); })
        .then(function (x) {
          if (!x.res.ok || !x.data.ok) {
            alertBox.textContent = x.data.error || ('Không gửi được (mã lỗi ' + x.res.status + '). Vui lòng thử lại.');
            alertBox.hidden = false; alertBox.scrollIntoView({ block: 'center' });
            btn.disabled = false; btn.textContent = 'Gửi';
            return;
          }
          clear(root);
          root.appendChild(h('div', { className: 'pf-done' }, [
            h('h1', { className: 'pf-title', text: 'Đã gửi thành công' }),
            h('div', { className: 'pf-intro' }, paragraphs(x.data.thanks)),
            x.data.code ? h('p', { className: 'pf-code' }, ['Mã tiếp nhận: ', h('b', { text: x.data.code })]) : null,
            h('p', { className: 'small muted', text: 'Ông/bà nên ghi lại mã tiếp nhận để tiện liên hệ khi cần.' }),
          ]));
          window.scrollTo(0, 0);
        })
        .catch(function () {
          alertBox.textContent = 'Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi gửi lại.';
          alertBox.hidden = false; btn.disabled = false; btn.textContent = 'Gửi';
        });
    });
  }
}());
