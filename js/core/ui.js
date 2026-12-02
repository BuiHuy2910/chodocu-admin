/* =============================================================================
   UI helpers dùng chung: định dạng, badge, ảnh/avatar, phân trang, debounce, modal
   ============================================================================= */
window.PU = window.PU || {};

PU.ui = (function () {
  const $ = id => document.getElementById(id);

  /* ------------------------------- SỐ & TIỀN -------------------------------- */
  const numberFormat = new Intl.NumberFormat('vi-VN');

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }

  // 150000 → "150.000đ"
  function fmt(value) {
    const n = toNumber(value);
    return n === null ? '—' : numberFormat.format(n) + 'đ';
  }

  // 1234 → "1.234"
  function fmtNum(value) {
    const n = toNumber(value);
    return n === null ? '—' : numberFormat.format(n);
  }

  // 0.05 → "5%", 0.025 → "2.5%", 0.0125 → "1.25%" (2 chữ số lẻ, khớp cột tỷ lệ bậc phí numeric(5,4))
  function fmtPct(value) {
    const n = toNumber(value);
    if (n === null) return '—';
    const pct = Math.round(n * 10000) / 100;
    return pct + '%';
  }

  // Biến động ví: 150000 → "+150.000đ", -150000 → "−150.000đ", 0 → "0đ"
  function fmtSigned(value) {
    const n = toNumber(value);
    if (n === null) return '—';
    if (n === 0) return fmt(0);
    return (n > 0 ? '+' : '−') + numberFormat.format(Math.abs(n)) + 'đ';
  }

  // Lớp màu cho số tiền có dấu: dương xanh, âm đỏ, 0 không màu
  function moneyTone(value) {
    const n = toNumber(value);
    if (!n) return '';
    return n > 0 ? 'text-ok' : 'text-danger';
  }

  // Đọc số tiền admin gõ tay: "95.000", "95,000", "95000", "95k", "95.000đ" → 95000.
  // Không phải số nguyên VNĐ hợp lệ → null.
  function parseMoney(raw) {
    let text = String(raw === null || raw === undefined ? '' : raw).trim().toLowerCase().replace(/\s+/g, '');
    text = text.replace(/(vnđ|vnd|đ)$/, '');
    if (!text) return null;
    let factor = 1;
    if (text.endsWith('k')) {
      factor = 1000;
      text = text.slice(0, -1);
    }
    if (!/^\d+$/.test(text) && !/^\d{1,3}([.,]\d{3})+$/.test(text)) return null;
    const n = Number(text.replace(/[.,]/g, '')) * factor;
    return Number.isSafeInteger(n) ? n : null;
  }

  // Ô nhập số tiền cấu hình (phí sàn, ngưỡng, bậc phí) → { value } là số nguyên VNĐ ≥ 0, hoặc { error }.
  // Gửi lên backend phải là value (50000), không phải chữ admin gõ: BigDecimal đọc "50.000" thành 50đ.
  function readMoney(raw, max) {
    const text = String(raw === null || raw === undefined ? '' : raw).trim();
    if (!text) return { error: 'Giá trị không được để trống.' };
    if (/^[-−]/.test(text)) return { error: 'Số tiền không được âm.' };
    const value = parseMoney(text);
    if (value === null) return { error: 'Số tiền không hợp lệ. Nhập số nguyên VNĐ, VD: 50.000 hoặc 50k.' };
    if (max !== null && max !== undefined && value > max) return { error: `Số tiền tối đa ${fmt(max)}.` };
    return { value };
  }

  /* -------------------------------- NGÀY GIỜ -------------------------------- */
  const pad = n => String(n).padStart(2, '0');
  const validDate = d => (Number.isNaN(d.getTime()) ? null : d);

  function parseDate(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (raw instanceof Date) return validDate(raw);
    if (typeof raw === 'number') return validDate(new Date(raw));

    const text = String(raw).trim();

    const vn = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (vn) {
      const [, day, month, year, hour = 0, minute = 0, second = 0] = vn;
      return validDate(new Date(+year, month - 1, +day, +hour, +minute, +second));
    }

    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/);
    if (iso) {
      const [, year, month, day, hour = 0, minute = 0, second = 0, fraction = '0'] = iso;
      const ms = Number(fraction.slice(0, 3).padEnd(3, '0'));
      return validDate(new Date(+year, month - 1, +day, +hour, +minute, +second, ms));
    }

    return validDate(new Date(text));
  }

  function fmtDate(raw) {
    const d = parseDate(raw);
    if (!d) return raw ? String(raw) : '—';
    return `${fmtDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtDay(raw) {
    const d = parseDate(raw);
    if (!d) return raw ? String(raw) : '—';
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  }

  function duration(ms) {
    const minutes = Math.floor(Math.max(ms, 0) / 60000);
    if (minutes < 1) return 'dưới 1 phút';
    if (minutes < 60) return `${minutes} phút`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} giờ`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} ngày`;
    return days < 365 ? `${Math.floor(days / 30)} tháng` : `${Math.floor(days / 365)} năm`;
  }

  /* --------------------------------- CHUỖI ---------------------------------- */
  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Gọn khoảng trắng của ghi chú / lý do trước khi gửi lên server
  function cleanText(value) {
    return String(value === null || value === undefined ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function normalize(value) {
    return String(value || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function initials(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
    return esc(letters.toUpperCase());
  }

  // Trì hoãn gọi hàm khi gõ phím liên tục để không bắn nhiều request xuống server
  function debounce(fn, wait) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait || 300);
    };
  }

  /* --------------------------------- BADGE ---------------------------------- */
  const STATUS_MAP = {
    PENDING:        ['Chờ duyệt', 'warn'],
    APPROVED:       ['Đã duyệt', 'ok'],
    REJECTED:       ['Từ chối', 'danger'],
    IN_TRANSACTION: ['Đang giao dịch', 'info'],
    SOLD:           ['Đã bán', 'neutral'],
    HIDDEN:         ['Đang ẩn', 'neutral'],
    ACCEPTED:       ['Đã xác nhận', 'info'],
    COMPLETED:      ['Hoàn thành', 'ok'],
    CANCELLED:      ['Đã huỷ', 'danger'],
    DISPUTED:       ['Tranh chấp', 'warn'],
    RESOLVED:       ['Đã xử lý', 'ok'],
    DISMISSED:      ['Bác bỏ', 'neutral']
  };

  const ROLE_MAP = {
    ADMIN:     ['Admin', 'danger'],
    MODERATOR: ['Moderator', 'violet'],
    STUDENT:   ['Người dùng', 'ok']
  };

  const ACTION_MAP = {
    APPROVE: ['Duyệt', 'ok'],
    REJECT:  ['Từ chối', 'danger'],
    HIDE:    ['Ẩn tin', 'neutral'],
    UNHIDE:  ['Hiện lại', 'info'],
    DELETE:  ['Xoá', 'danger']
  };

  // Lệnh nạp VietQR
  const DEPOSIT_MAP = {
    PENDING:  ['Chờ duyệt', 'warn'],
    APPROVED: ['Đã cộng ví', 'ok'],
    REJECTED: ['Từ chối', 'danger'],
    EXPIRED:  ['Hết hạn', 'neutral']
  };

  // Trạng thái thu phí sàn của đơn (order_requests.payment_status). Người mua trả tiền hàng
  // trực tiếp cho người bán, sàn không giữ hộ: trạng thái này chỉ nói về phí sàn ở ví người bán.
  const PAYMENT_MAP = {
    PENDING_PAYMENT: ['Chưa thu phí', 'neutral'],
    PENDING:         ['Chưa thu phí', 'neutral'],   // đơn cũ
    FEE_HELD:        ['Đang giữ phí sàn', 'violet'],
    COMPLETED:       ['Đã thu phí sàn', 'ok'],
    WAIVED:          ['Miễn phí sàn', 'ok'],
    FEE_RELEASED:    ['Đã trả lại phí', 'neutral'],
    CANCELLED:       ['Đã hủy', 'neutral']
  };

  // Loại biến động ví người dùng (wallet_transactions.type)
  const TX_TYPE_MAP = {
    TOPUP:        'Nạp tiền VietQR',
    FEE_HOLD:     'Giữ phí sàn',
    FEE_RELEASE:  'Trả lại phí sàn',
    PLATFORM_FEE: 'Phí sàn',
    ADMIN_CREDIT: 'Admin cộng tiền',
    ADMIN_DEBIT:  'Admin trừ tiền'
  };

  // Chỉ đọc khoá riêng của bảng tra: mã lạ như "constructor" không được trả về hàm của Object
  function lookup(map, key) {
    return key !== null && key !== undefined && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
  }

  function badge(entry, fallbackLabel, title) {
    const [label, tone] = entry || [fallbackLabel || '—', 'neutral'];
    const tip = title ? ` title="${esc(title)}"` : '';
    return `<span class="pu-badge pu-badge--${tone}"${tip}>${esc(label)}</span>`;
  }

  function statusBadge(status) { return badge(lookup(STATUS_MAP, status), status); }
  function roleBadge(role) { return badge(lookup(ROLE_MAP, role), role); }
  function actionBadge(action) { return badge(lookup(ACTION_MAP, action), action); }
  function statusLabel(status) { return (lookup(STATUS_MAP, status) || [status || '—'])[0]; }
  function depositBadge(status) { return badge(lookup(DEPOSIT_MAP, status), status); }
  // Trạng thái đã biết chỉ dùng nhãn của admin: nhãn backend (paymentStatusLabel) có thể vẫn gọi theo kiểu
  // "thanh toán" (VD "Đã thanh toán") dù sàn chỉ thu phí sàn. Trạng thái lạ → nhãn backend hoặc mã gốc,
  // rê chuột xem mã gốc.
  function paymentBadge(status, label) {
    if (!status) return '<span class="t-caption">—</span>';
    const entry = lookup(PAYMENT_MAP, status);
    if (entry) return badge(entry);
    return badge(null, label || status, label && label !== status ? status : null);
  }
  // Loại giao dịch lạ (bản backend mới hơn) → nhãn backend (typeLabel) hoặc mã gốc, không báo lỗi
  function txTypeLabel(type, serverLabel) {
    return lookup(TX_TYPE_MAP, type) || serverLabel || type || '—';
  }

  /* ------------------------------ ẢNH & AVATAR ------------------------------ */
  const apiOrigin = (PU.config && PU.config.API_BASE || '').replace(/\/api\/?$/, '');

  // Chuẩn hoá URL ảnh (hỗ trợ cả đường dẫn tương đối /uploads/... từ VPS)
  // và tự thu nhỏ ảnh thumbnail để tiết kiệm băng thông hàng chục lần.
  function resolveMediaUrl(url, thumbWidth) {
    if (!url) return '';
    let clean = String(url).trim();
    if (clean.startsWith('/uploads/') && apiOrigin) {
      clean = apiOrigin + clean;
    }
    if (thumbWidth && clean.includes('images.unsplash.com/')) {
      clean = clean
        .replace(/([?&])w=\d+/, `$1w=${thumbWidth}`)
        .replace(/([?&])q=\d+/, '$1q=70');
      if (!/[?&]w=/.test(clean)) {
        clean += (clean.includes('?') ? '&' : '?') + `w=${thumbWidth}&q=70&auto=format&fit=crop`;
      }
    }
    return clean;
  }

  // Ảnh do người dùng gửi (biên lai CK…): chỉ nhận https:// hoặc /uploads/ của VPS,
  // chặn javascript:, data:, http:// … trước khi đưa vào href / src.
  function safeMediaUrl(url) {
    const text = String(url || '').trim();
    const ok = /^https:\/\/[^\s"'<>\\]+$/i.test(text) || /^\/uploads\/[^\s"'<>\\]+$/.test(text);
    return ok ? resolveMediaUrl(text) : '';
  }

  // Mã yêu cầu chống bấm 2 lần (idempotency key) cho thao tác tiền
  function uuid() {
    const c = window.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    const bytes = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
    else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function imgTag(url, alt, thumbWidth) {
    const resolved = resolveMediaUrl(url, thumbWidth);
    if (!resolved) return '';
    return `<img src="${esc(resolved)}" alt="${esc(alt || '')}" loading="lazy" decoding="async" fetchpriority="low" onerror="PU.ui.imgFail(this)" />`;
  }

  function imgFail(img) {
    if (img.parentElement) img.parentElement.classList.add('is-broken');
    img.remove();
  }

  function thumbInner(url, alt, thumbWidth) {
    return `<span class="material-symbols-outlined">image_not_supported</span>${imgTag(url, alt, thumbWidth)}`;
  }

  function thumb(url, className) {
    return `<span class="pu-thumb ${className || ''}">${thumbInner(url, '', 120)}</span>`;
  }

  function avatar(name, url, size) {
    const tone = hashText(name) % 4;
    const px = size === 'lg' ? 96 : 72;
    return `<span class="pu-avatar pu-avatar--${size || 'sm'} pu-avatar--tone${tone}" aria-hidden="true">${initials(name)}${imgTag(url, '', px)}</span>`;
  }

  function hashText(text) {
    let hash = 0;
    for (const ch of String(text || '')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return hash;
  }

  /* ------------------------------- PHÂN TRANG ------------------------------- */
  // Vẽ thanh phân trang vào containerId.
  // pageData: { pageNumber, pageSize, totalElements, totalPages }
  // opts: { onPage(p), onSize?(s), sizes?: [10,15,25,50], unit?: 'mục', compact?: false }
  function renderPager(containerId, pageData, opts) {
    const box = $(containerId);
    if (!box) return;

    const total = Number(pageData && pageData.totalElements) || 0;
    const totalPages = Math.max(Number(pageData && pageData.totalPages) || 0, 1);
    const page = Math.min(Math.max(Number(pageData && pageData.pageNumber) || 0, 0), totalPages - 1);
    const size = Number(pageData && pageData.pageSize) || 15;
    const options = opts || {};

    if (total <= 0) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }

    const from = page * size + 1;
    const to = Math.min(total, (page + 1) * size);
    const unit = options.unit || 'mục';
    const compact = !!options.compact;
    const sizes = options.sizes || [10, 15, 25, 50];

    const infoHtml = compact
      ? `<span class="pu-pager__info">Trang <b>${page + 1}</b>/${totalPages} · ${fmtNum(total)} ${esc(unit)}</span>`
      : `<span class="pu-pager__info">Hiển thị <b>${fmtNum(from)}–${fmtNum(to)}</b> trong <b>${fmtNum(total)}</b> ${esc(unit)}</span>`;

    const sizeHtml = typeof options.onSize === 'function'
      ? `<select class="pu-select pu-input--sm pu-pager__size" aria-label="Số dòng mỗi trang">
           ${sizes.map(s => `<option value="${s}" ${s === size ? 'selected' : ''}>${s} / trang</option>`).join('')}
         </select>`
      : '';

    const pages = pageWindow(page, totalPages, compact ? 1 : 2);
    const pageBtns = pages.map(item => item === '...'
      ? '<span class="pu-pager__dots">…</span>'
      : `<button type="button" class="pu-btn pu-btn--sm pu-pager__btn${item === page ? ' is-active' : ''}" data-page="${item}" ${item === page ? 'aria-current="page"' : ''}>${item + 1}</button>`
    ).join('');

    const navHtml = totalPages > 1 ? `
      <div class="pu-pager__pages">
        <button type="button" class="pu-btn pu-btn--ghost pu-btn--sm pu-pager__btn" data-page="${page - 1}" ${page <= 0 ? 'disabled' : ''} title="Trang trước" aria-label="Trang trước">
          <span class="material-symbols-outlined">chevron_left</span>
        </button>
        ${pageBtns}
        <button type="button" class="pu-btn pu-btn--ghost pu-btn--sm pu-pager__btn" data-page="${page + 1}" ${page >= totalPages - 1 ? 'disabled' : ''} title="Trang sau" aria-label="Trang sau">
          <span class="material-symbols-outlined">chevron_right</span>
        </button>
      </div>` : '';

    box.className = `pu-pager${compact ? ' pu-pager--compact' : ''}`;
    box.innerHTML = `${infoHtml}<div class="pu-pager__controls">${sizeHtml}${navHtml}</div>`;

    box.querySelectorAll('button[data-page]').forEach(btn => {
      btn.onclick = () => {
        const next = Number(btn.getAttribute('data-page'));
        if (!Number.isNaN(next) && next !== page && next >= 0 && next < totalPages && typeof options.onPage === 'function') {
          options.onPage(next);
        }
      };
    });

    const select = box.querySelector('.pu-pager__size');
    if (select && typeof options.onSize === 'function') {
      select.onchange = () => options.onSize(Number(select.value) || size);
    }
  }

  function pageWindow(current, total, radius) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i);
    const set = new Set([0, total - 1]);
    for (let i = current - radius; i <= current + radius; i++) {
      if (i >= 0 && i < total) set.add(i);
    }
    const sorted = Array.from(set).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push('...');
      out.push(sorted[i]);
    }
    return out;
  }

  /* -------------------------- LỊCH SỬ KIỂM DUYỆT ---------------------------- */
  function historyList(logs) {
    if (!logs || !logs.length) return '<div class="pu-history__empty">Chưa có lịch sử kiểm duyệt.</div>';
    const newestFirst = logs.slice().sort((a, b) =>
      timeValue(b.createdAt) - timeValue(a.createdAt) || (b.id || 0) - (a.id || 0));
    return `<ol class="pu-history">${newestFirst.map(historyItem).join('')}</ol>`;
  }

  function historyItem(log) {
    const who = log.moderatorName || log.adminName || 'Hệ thống';
    const reason = log.reason ? `<div class="pu-history__reason">${esc(log.reason)}</div>` : '';
    return `
      <li class="pu-history__item">
        ${actionBadge(log.action)}
        <div class="pu-history__body">
          <div class="pu-history__meta"><b>${esc(who)}</b> · ${esc(fmtDate(log.createdAt))}</div>
          ${reason}
        </div>
      </li>`;
  }

  function timeValue(raw) {
    const d = parseDate(raw);
    return d ? d.getTime() : 0;
  }

  /* --------------------------------- TOAST ---------------------------------- */
  const TOAST_ICONS = { ok: 'check_circle', err: 'error', warn: 'warning', info: 'info' };

  function toast(message, type) {
    const box = $('toasts');
    if (!box) return;
    const kind = { error: 'err', warn: 'warn', info: 'info' }[type] || 'ok';
    const el = document.createElement('div');
    el.className = `pu-toast pu-toast--${kind}`;
    el.innerHTML = `<span class="material-symbols-outlined">${TOAST_ICONS[kind]}</span><span>${esc(message)}</span>`;
    box.appendChild(el);
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  /* ------------------------------- SAO CHÉP --------------------------------- */
  // Sao chép nhanh số tài khoản / số tiền / nội dung CK rồi báo toast
  function copy(text, label) {
    const value = String(text === null || text === undefined ? '' : text);
    if (!value) return;
    const done = () => toast(`Đã sao chép${label ? ' ' + label : ''}: ${value}`, 'info');
    const fail = () => toast('Trình duyệt chặn sao chép, hãy bôi đen để chép tay.', 'warn');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(value).then(done, () => (legacyCopy(value) ? done() : fail()));
      return;
    }
    if (legacyCopy(value)) done();
    else fail();
  }

  function legacyCopy(value) {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    area.remove();
    return ok;
  }

  // Nút sao chép nhỏ đặt cạnh giá trị (giá trị đi qua data-*, không nhúng vào JS inline)
  function copyBtn(value, label) {
    if (value === null || value === undefined || value === '') return '';
    return `<button type="button" class="pu-copy" title="Sao chép ${esc(label || '')}" aria-label="Sao chép ${esc(label || '')}" data-copy="${esc(value)}" data-label="${esc(label || '')}" onclick="PU.ui.copy(this.dataset.copy, this.dataset.label)"><span class="material-symbols-outlined">content_copy</span></button>`;
  }

  /* --------------------------------- MODAL ---------------------------------- */
  function openModal(id) { const el = $(id); if (el) el.classList.add('is-open'); }
  function closeModal(id) { const el = $(id); if (el) el.classList.remove('is-open'); }
  function isModalOpen(id) { const el = $(id); return !!el && el.classList.contains('is-open'); }
  function anyModalOpen() { return !!document.querySelector('.pu-modal.is-open'); }

  function closeAllModals() {
    document.querySelectorAll('.pu-modal.is-open').forEach(m => m.classList.remove('is-open'));
  }

  // Esc chỉ đóng hộp thoại trên cùng (hộp mở sau nằm sau trong DOM),
  // VD: đang mở "Nạp / trừ tiền" trên "Chi tiết ví" thì chỉ đóng hộp nạp / trừ.
  function closeTopModal() {
    const open = document.querySelectorAll('.pu-modal.is-open');
    if (!open.length) return;
    const top = open[open.length - 1];
    if (top.id === 'formModal') return closeForm();
    top.classList.remove('is-open');
  }

  // Đang gửi thao tác tiền thì không cho đóng hộp (đóng không huỷ được request đã gửi,
  // chỉ khiến admin tưởng đã huỷ).
  function closeForm() {
    if (form && form.busy) return;
    closeModal('formModal');
  }

  function confirmDialog(title, desc, onOk, options) {
    const opts = Object.assign({ okLabel: 'Đồng ý', tone: 'danger' }, options);
    $('confirmTitle').textContent = title;
    $('confirmDesc').textContent = desc || '';
    const button = $('confirmOk');
    button.className = `pu-btn pu-btn--${opts.tone}`;
    button.textContent = opts.okLabel;
    button.onclick = () => {
      closeModal('confirmModal');
      if (typeof onOk === 'function') onOk();
    };
    openModal('confirmModal');
  }

  function askNote(title, onOk) {
    $('noteTitle').textContent = title || 'Ghi chú';
    const input = $('noteInput');
    input.value = '';
    $('noteConfirm').onclick = () => {
      closeModal('noteModal');
      if (typeof onOk === 'function') onOk(input.value.trim());
    };
    openModal('noteModal');
    setTimeout(() => input.focus(), 50);
  }

  /* ------------------------ HỘP THOẠI BIỂU MẪU (#formModal) ------------------------
     Dùng cho mọi thao tác tiền: duyệt / từ chối nạp, nạp / trừ ví, đổi trạng thái đơn
     (giữ / thu / trả lại phí sàn).
       formDialog({
         title, sub, body,            // body: HTML đã esc
         okLabel, tone, size,         // tone: primary | danger | warn | success; size: sm | lg
         init(box),                   // gắn sự kiện cho ô nhập sau khi vẽ
         validate(box) → { values } hoặc { error, field },
         review(values) → HTML,       // có thì thêm bước "Xác nhận lại" trước khi gửi
         submit(values) → Promise     // lỗi (throw) → hiện ngay trong hộp, không đóng hộp
       })
     Enter (ô một dòng) hoặc Ctrl+Enter (ô nhiều dòng) = bấm nút chính.
     Đang gửi thì khoá nút để không gửi 2 lần. */
  let form = null;

  function formDialog(options) {
    form = {
      opts: Object.assign({ okLabel: 'Xác nhận', tone: 'primary', size: '' }, options),
      step: 'edit',
      values: null,
      busy: false
    };
    const { opts } = form;
    $('formTitle').textContent = opts.title || '';
    $('formSub').textContent = opts.sub || '';
    $('formPanel').className = 'pu-modal__panel' + (opts.size ? ` pu-modal__panel--${opts.size}` : '');
    const box = $('formBody');
    box.innerHTML = `
      <div id="formFields" class="pu-stack">${opts.body || ''}</div>
      <div id="formReview" class="pu-stack hidden"></div>
      <p id="formError" class="pu-info pu-info--danger pu-form-error hidden" role="alert"></p>`;
    paintForm();
    openModal('formModal');
    if (typeof opts.init === 'function') opts.init(box);
    setTimeout(() => {
      const first = box.querySelector('[data-autofocus], input:not([type="hidden"]):not([disabled]), textarea:not([disabled])');
      if (first && isModalOpen('formModal')) first.focus();
    }, 60);
  }

  function paintForm() {
    if (!form) return;
    const { opts, step, busy } = form;
    const reviewing = step === 'review';
    const finalStep = reviewing || typeof opts.review !== 'function';
    // okLabel / tone có thể là hàm (values) → giá trị, VD nút "Trừ 50.000đ" màu đỏ
    const pick = v => (typeof v === 'function' ? v(form.values || {}) : v);
    $('formFields').classList.toggle('hidden', reviewing);
    $('formReview').classList.toggle('hidden', !reviewing);

    const ok = $('formOk');
    ok.disabled = busy;
    ok.className = `pu-btn pu-btn--${finalStep ? pick(opts.tone) : 'primary'}${busy ? ' is-loading' : ''}`;
    ok.innerHTML = busy
      ? '<span class="material-symbols-outlined">progress_activity</span> Đang xử lý…'
      : (finalStep ? esc(pick(opts.okLabel)) : 'Tiếp tục <span class="material-symbols-outlined">arrow_forward</span>');

    const back = $('formBack');
    back.disabled = busy;
    back.textContent = reviewing ? 'Quay lại sửa' : 'Huỷ';
  }

  function formError(message, field) {
    const box = $('formError');
    if (!box) return;
    box.textContent = message || '';
    box.classList.toggle('hidden', !message);
    $('formBody').querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
    if (field) {
      field.classList.add('is-invalid');
      field.focus();
    }
  }

  async function formSubmit() {
    if (!form || form.busy || !isModalOpen('formModal')) return;
    const current = form;
    const { opts } = current;

    if (current.step === 'edit') {
      const result = typeof opts.validate === 'function' ? opts.validate($('formBody')) : { values: {} };
      if (!result || result.error) {
        formError((result && result.error) || 'Dữ liệu chưa hợp lệ.', result && result.field);
        return;
      }
      formError('');
      current.values = result.values || {};
      if (typeof opts.review === 'function') {
        $('formReview').innerHTML = opts.review(current.values);
        current.step = 'review';
        paintForm();
        $('formOk').focus();
        return;
      }
    }

    current.busy = true;
    paintForm();
    try {
      await opts.submit(current.values);
      if (form === current) closeModal('formModal');
    } catch (e) {
      const message = (e && e.message) || 'Thao tác thất bại, vui lòng thử lại.';
      if (form === current && isModalOpen('formModal')) {
        current.busy = false;
        current.step = 'edit';   // quay về bước nhập, giữ nguyên dữ liệu đã gõ để sửa
        paintForm();
        formError(message);
      } else {
        toast(message, 'error');
      }
    }
  }

  function formBack() {
    if (!form || form.busy) return;
    if (form.step === 'review') {
      form.step = 'edit';
      paintForm();
      return;
    }
    closeForm();
  }

  function bindFormDialog() {
    const box = $('formBody');
    if (!box) return;
    $('formOk').addEventListener('click', formSubmit);
    $('formBack').addEventListener('click', formBack);
    box.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const tag = e.target && e.target.tagName;
      if (tag === 'TEXTAREA' ? (e.ctrlKey || e.metaKey) : tag === 'INPUT') {
        e.preventDefault();
        formSubmit();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindFormDialog);
  else bindFormDialog();

  // Khung thông báo trong hộp thoại. html phải đã esc phần dữ liệu người dùng.
  function infoBox(tone, icon, html) {
    const cls = tone && tone !== 'info' ? ` pu-info--${tone}` : '';
    return `<div class="pu-info${cls}"><span class="material-symbols-outlined">${icon || 'info'}</span><span>${html}</span></div>`;
  }

  // Bộ đếm "12/500" cho ô nhập nhiều dòng; trả về hàm cập nhật để gọi khi gán giá trị bằng code
  function bindCounter(field, counter, max) {
    const update = () => {
      if (!field || !counter) return;
      const n = field.value.length;
      counter.textContent = `${n}/${max}`;
      counter.classList.toggle('is-over', n > max);
    };
    if (field) field.addEventListener('input', update);
    update();
    return update;
  }

  /* ------------------------- ĐANG TẢI / DỮ LIỆU RỖNG ------------------------ */
  function skeleton(lines) {
    return `<div class="pu-skeleton">${'<span></span>'.repeat(lines || 3)}</div>`;
  }

  function skeletonRows(cols, rows) {
    const line = `<tr><td colspan="${cols}">${skeleton(2)}</td></tr>`;
    return line.repeat(rows || 4);
  }

  function emptyRow(cols, title, desc) {
    return `<tr><td colspan="${cols}">${emptyState(title, desc)}</td></tr>`;
  }

  function emptyState(title, desc, icon, actionHtml) {
    return `
      <div class="pu-state">
        <span class="material-symbols-outlined">${icon || 'inbox'}</span>
        <div class="pu-state__title">${esc(title || 'Không có dữ liệu')}</div>
        ${desc ? `<div class="pu-state__desc">${esc(desc)}</div>` : ''}
        ${actionHtml ? `<div class="pu-state__action">${actionHtml}</div>` : ''}
      </div>`;
  }

  /* ------------------------------- SIDEBAR ---------------------------------- */
  function toggleSidebar() { const sb = $('sidebar'); if (sb) sb.classList.toggle('is-open'); }
  function closeSidebar() { const sb = $('sidebar'); if (sb) sb.classList.remove('is-open'); }

  function setBadge(id, count) {
    const el = $(id);
    if (!el) return;
    const n = Number(count) || 0;
    el.textContent = n > 99 ? '99+' : n;
    el.classList.toggle('hidden', n <= 0);
  }

  return {
    fmt, fmtNum, fmtPct, fmtSigned, moneyTone, parseMoney, readMoney, parseDate, fmtDate, fmtDay, duration,
    esc, cleanText, normalize, initials, debounce, uuid, infoBox, bindCounter,
    statusBadge, statusLabel, roleBadge, actionBadge,
    depositBadge, paymentBadge, txTypeLabel,
    thumb, thumbInner, avatar, imgFail, resolveMediaUrl, safeMediaUrl, historyList, renderPager,
    toast, copy, copyBtn, openModal, closeModal, closeAllModals, closeTopModal, isModalOpen, anyModalOpen,
    confirmDialog, askNote, formDialog, formError, closeForm,
    skeleton, skeletonRows, emptyRow, emptyState,
    toggleSidebar, closeSidebar, setBadge
  };
})();
