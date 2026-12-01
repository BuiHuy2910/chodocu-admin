/* =============================================================================
   Module: Đơn hàng — phân trang server-side + tìm kiếm debounce + huỷ request cũ
   Người mua trả tiền hàng TRỰC TIẾP cho người bán (tiền mặt / chuyển khoản giữa hai bên),
   sàn không giữ hộ. Sàn chỉ thu phí sàn từ ví trả trước của người bán (người bán chịu 100% phí):
     chấp nhận đơn → giữ phí (FEE_HELD) · hoàn tất → trừ hẳn, cộng vào ví doanh thu sàn (COMPLETED)
     huỷ / từ chối sau khi đã giữ → trả lại phí (FEE_RELEASED) · phí 0 → miễn phí sàn (WAIVED)
   Can thiệp trạng thái theo luồng của backend (OrderService.ADMIN_TRANSITIONS):
     PENDING  → ACCEPTED | REJECTED | CANCELLED   (chấp nhận / từ chối thay người bán, huỷ)
     ACCEPTED → COMPLETED | DISPUTED | CANCELLED
     DISPUTED → ACCEPTED | COMPLETED | CANCELLED
   Backend còn cho ACCEPTED / DISPUTED → REJECTED, tác động y hệt huỷ (trả lại phí đã giữ) nên ở hai
   trạng thái đó giao diện chỉ có nút Huỷ.
   Mỗi thao tác hiện trước tác động lên phí sàn; thao tác có di chuyển tiền phải xác nhận 2 bước.
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.orders = (function () {
  const http = PU.http;
  const ui = PU.ui;
  const cfg = PU.config;
  const esc = ui.esc;
  const $ = id => document.getElementById(id);

  const COLUMNS = 7;
  const NOTE_MAX = 500;   // OrderService.MAX_NOTE_LENGTH
  // Nút thao tác theo trạng thái đơn (xem ghi chú đầu file)
  const NEXT = {
    PENDING:  ['ACCEPTED', 'REJECTED', 'CANCELLED'],
    ACCEPTED: ['COMPLETED', 'DISPUTED', 'CANCELLED'],
    DISPUTED: ['ACCEPTED', 'COMPLETED', 'CANCELLED']
  };

  let page = 0;
  let size = cfg.DEFAULT_PAGE_SIZE || 15;
  let items = [];
  let aborter = null;

  const debouncedSearch = ui.debounce(() => {
    page = 0;
    load();
  }, 300);

  function onSearch() {
    debouncedSearch();
  }

  function onFilterChange() {
    page = 0;
    load();
  }

  /* ---------------------------------- BẢNG ---------------------------------- */
  function paintTable(data) {
    const body = $('ordersBody');
    items = (data && data.content) || [];
    body.innerHTML = items.length
      ? items.map(row).join('')
      : ui.emptyRow(COLUMNS, 'Không có đơn hàng', 'Chưa có đơn nào khớp bộ lọc hiện tại.');

    ui.renderPager('ordersPager', data, {
      unit: 'đơn hàng',
      onPage: next => { page = next; load(); },
      onSize: nextSize => { size = nextSize; page = 0; load(); }
    });
  }

  async function load() {
    if (aborter) aborter.abort();
    aborter = new AbortController();

    const body = $('ordersBody');
    const status = $('orderStatusFilter').value;
    const keyword = ($('orderSearch') && $('orderSearch').value.trim()) || '';
    const path = '/admin/orders' + http.query({ status, keyword, page, size });

    const cached = http.peek(path);
    if (cached) paintTable(cached);
    else body.innerHTML = ui.skeletonRows(COLUMNS, 5);

    try {
      paintTable(await http.get(path, { signal: aborter.signal }));
    } catch (e) {
      if (e && e.aborted) return;
      if (!cached) {
        body.innerHTML = ui.emptyRow(COLUMNS, 'Không tải được đơn hàng', e.message);
        ui.renderPager('ordersPager', null);
      }
    }
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function code(o) {
    return o.orderCode || `#${o.id}`;
  }

  function person(u) {
    if (!u) return '<span class="t-caption">—</span>';
    const name = esc(u.fullName || u.email || '—');
    return u.id
      ? `<button type="button" class="pu-namelink" title="Xem ví" onclick="PU.wallets.open(${Number(u.id)})">${name}</button>`
      : `<span class="t-body">${name}</span>`;
  }

  function row(o) {
    const title = (o.product && o.product.title) || '—';
    const fee = num(o.platformFeeAmount);
    return `
      <tr>
        <td>
          <div class="mono t-body strong">${esc(code(o))}</div>
          <span class="pu-sub">${esc(o.createdAt || '')}</span>
        </td>
        <td>
          <div class="pu-clip">
            <div class="t-body" title="${esc(title)}">${esc(title)}</div>
            <div class="pu-party"><span>Mua</span>${person(o.buyer)}</div>
            <div class="pu-party"><span>Bán</span>${person(o.seller)}</div>
          </div>
        </td>
        <td class="is-right"><div class="strong">${ui.fmt(o.offeredPrice)}</div></td>
        <td class="is-right"><div class="text-warn strong">${fee ? ui.fmt(fee) : '—'}</div></td>
        <td>${ui.paymentBadge(o.paymentStatus, o.paymentStatusLabel)}</td>
        <td>${ui.statusBadge(o.status)}</td>
        <td class="is-center">${rowActions(o)}</td>
      </tr>`;
  }

  function rowActions(o) {
    const id = Number(o.id);
    const btn = (action, icon, tone, title) => `
      <button class="pu-btn pu-btn--icon pu-btn--${tone}" title="${esc(title)}" aria-label="${esc(title)}" onclick="PU.orders.act(${id}, '${action}')">
        <span class="material-symbols-outlined">${icon}</span>
      </button>`;
    const next = NEXT[o.status] || [];
    const out = [];
    if (next.includes('ACCEPTED')) {
      out.push(o.status === 'DISPUTED'
        ? btn('ACCEPTED', 'handshake', 'ghost', 'Đóng tranh chấp, tiếp tục giao dịch')
        : btn('ACCEPTED', 'check_circle', 'ghost', 'Chấp nhận đơn thay người bán'));
    }
    if (next.includes('REJECTED')) out.push(btn('REJECTED', 'block', 'danger', 'Từ chối đơn thay người bán'));
    if (next.includes('COMPLETED')) out.push(btn('COMPLETED', 'done_all', 'success', 'Hoàn tất đơn (thu phí sàn)'));
    if (next.includes('DISPUTED')) out.push(btn('DISPUTED', 'gavel', 'warn', 'Đánh dấu tranh chấp'));
    if (next.includes('CANCELLED')) out.push(btn('CANCELLED', 'cancel', 'danger', 'Huỷ đơn'));
    return out.length ? `<div class="pu-row-actions">${out.join('')}</div>` : '<span class="t-caption">—</span>';
  }

  /* ---------------------------- TÁC ĐỘNG TIỀN -------------------------------- */
  // Mô tả đúng những gì backend sẽ làm với phí sàn ở ví người bán khi chuyển trạng thái.
  // Tiền hàng không đi qua sàn nên không bao giờ bị giữ / hoàn ở đây.
  function effect(o, action, waive) {
    const fee = num(o.platformFeeAmount);
    const held = o.paymentStatus === 'FEE_HELD';
    let tone = 'info';
    let icon = 'account_balance_wallet';
    let text = '';

    switch (action) {
      case 'ACCEPTED':
        if (o.status === 'DISPUTED') {
          text = 'Đóng tranh chấp, hai bên tiếp tục giao dịch. Phí sàn đang giữ (nếu có) giữ nguyên.';
        } else if (fee > 0) {
          tone = 'warn';
          text = `Giữ trước phí sàn <b>${ui.fmt(fee)}</b> từ ví người bán (người bán cần đủ số dư khả dụng). Phí bị trừ hẳn khi đơn hoàn tất, trả lại nếu đơn bị huỷ.`;
        } else {
          text = 'Đơn không có phí sàn, không phát sinh tiền qua ví.';
        }
        break;
      case 'COMPLETED':
        tone = 'ok';
        icon = 'done_all';
        if (fee <= 0) {
          text = 'Đơn không có phí sàn, không phát sinh tiền qua ví.';
        } else if (waive) {
          text = 'Miễn phí sàn: không thu phí'
            + (held ? `, trả lại <b>${ui.fmt(fee)}</b> phí đã giữ cho người bán.` : '.');
        } else if (held) {
          text = `Thu phí sàn <b>${ui.fmt(fee)}</b> từ khoản đã giữ trong ví người bán → cộng vào ví doanh thu sàn.`;
        } else {
          tone = 'warn';
          text = `Thu phí sàn <b>${ui.fmt(fee)}</b> trừ thẳng từ số dư khả dụng của người bán (đơn chưa giữ phí) → cộng vào ví doanh thu sàn. Không đủ số dư thì chọn miễn phí sàn.`;
        }
        break;
      case 'CANCELLED':
      case 'REJECTED':
        tone = 'warn';
        icon = 'undo';
        text = held
          ? `Trả lại phí sàn <b>${ui.fmt(fee)}</b> đã giữ về ví người bán.`
          : 'Không có phí sàn nào đang giữ, chỉ đổi trạng thái đơn.';
        break;
      case 'DISPUTED':
        tone = 'warn';
        icon = 'gavel';
        text = 'Đơn chuyển sang tranh chấp. Phí sàn đang giữ (nếu có) tiếp tục được giữ cho tới khi admin hoàn tất hoặc huỷ đơn.';
        break;
      default:
        text = '';
    }
    return `<div class="pu-info pu-info--${tone}" data-effect><span class="material-symbols-outlined">${icon}</span><span>${text}</span></div>`;
  }

  // Thao tác có di chuyển phí sàn trong ví người bán → thêm bước xác nhận lại
  function movesMoney(o, action) {
    const fee = num(o.platformFeeAmount);
    switch (action) {
      case 'COMPLETED': return fee > 0;
      case 'ACCEPTED': return o.status === 'PENDING' && fee > 0;
      case 'CANCELLED':
      case 'REJECTED': return o.paymentStatus === 'FEE_HELD';
      default: return false;
    }
  }

  /* -------------------------------- HỘP THOẠI -------------------------------- */
  const TITLES = {
    ACCEPTED: 'Chấp nhận đơn',
    COMPLETED: 'Hoàn tất đơn',
    DISPUTED: 'Đánh dấu tranh chấp',
    CANCELLED: 'Huỷ đơn',
    REJECTED: 'Từ chối đơn'
  };
  const OK = {
    ACCEPTED: ['Chấp nhận đơn', 'primary'],
    COMPLETED: ['Hoàn tất đơn', 'primary'],
    DISPUTED: ['Đánh dấu tranh chấp', 'warn'],
    CANCELLED: ['Huỷ đơn', 'danger'],
    REJECTED: ['Từ chối đơn', 'danger']
  };

  function summary(o) {
    const title = (o.product && o.product.title) || '—';
    const buyer = o.buyer ? (o.buyer.fullName || o.buyer.email) : '—';
    const seller = o.seller ? (o.seller.fullName || o.seller.email) : '—';
    const fee = num(o.platformFeeAmount);
    return `
      <div class="pu-box">
        <dl class="pu-kv">
          <dt>Sản phẩm</dt><dd>${esc(title)}</dd>
          <dt>Người mua → bán</dt><dd>${esc(buyer)} → ${esc(seller)}</dd>
          <dt>Giá giao dịch</dt><dd class="mono is-strong">${ui.fmt(o.offeredPrice)} <span class="t-caption">(người mua trả trực tiếp cho người bán)</span></dd>
          <dt>Phí sàn</dt><dd class="mono">${fee ? `${ui.fmt(fee)} <span class="t-caption">(người bán trả, trừ vào ví)</span>` : '—'}</dd>
          <dt>Thu phí sàn</dt><dd>${ui.paymentBadge(o.paymentStatus, o.paymentStatusLabel)}</dd>
          <dt>Trạng thái</dt><dd>${ui.statusBadge(o.status)}</dd>
          ${o.disputeReason ? `<dt>Lý do tranh chấp</dt><dd>${esc(o.disputeReason)}</dd>` : ''}
        </dl>
      </div>`;
  }

  function act(id, action) {
    const o = items.find(x => Number(x.id) === Number(id));
    if (!o) return ui.toast('Không tìm thấy đơn, hãy tải lại danh sách.', 'error');
    if (!TITLES[action]) return;

    const needReason = ['CANCELLED', 'REJECTED', 'DISPUTED'].includes(action);
    const canWaive = action === 'COMPLETED' && num(o.platformFeeAmount) > 0;
    const [okLabel, tone] = OK[action];
    const reasonLabel = needReason
      ? 'Lý do (bắt buộc, gửi kèm thông báo cho hai bên)'
      : 'Ghi chú (không bắt buộc, gửi kèm thông báo cho hai bên)';

    ui.formDialog({
      title: `${TITLES[action]} ${code(o)}`,
      sub: `Chuyển trạng thái: ${ui.statusLabel(o.status)} → ${ui.statusLabel(action)}`,
      body: `
        ${summary(o)}
        ${effect(o, action, false)}
        ${canWaive ? `
        <label class="pu-check pu-check--wrap">
          <input type="checkbox" class="pu-checkbox" id="ordWaive" />
          Miễn phí sàn cho đơn này (VD: xử lý tranh chấp, lỗi hệ thống)
        </label>` : ''}
        <div>
          <div class="pu-label-row">
            <label class="t-label" for="ordNote">${reasonLabel}</label>
            <span id="ordNoteCount" class="pu-counter">0/${NOTE_MAX}</span>
          </div>
          <textarea id="ordNote" class="pu-textarea" rows="3" maxlength="${NOTE_MAX}" data-autofocus
                    placeholder="Nhập lý do / ghi chú…"></textarea>
        </div>`,
      tone,
      okLabel,
      init: box => {
        ui.bindCounter(box.querySelector('#ordNote'), box.querySelector('#ordNoteCount'), NOTE_MAX);
        const waive = box.querySelector('#ordWaive');
        if (waive) {
          waive.addEventListener('change', () => {
            const current = box.querySelector('#formFields [data-effect]');
            if (current) current.outerHTML = effect(o, action, waive.checked);
          });
        }
      },
      validate: box => {
        const field = box.querySelector('#ordNote');
        const note = ui.cleanText(field.value);
        if (needReason && note.length < 5) {
          return { error: 'Vui lòng nhập lý do (ít nhất 5 ký tự).', field };
        }
        if (note.length > NOTE_MAX) return { error: `Ghi chú / lý do tối đa ${NOTE_MAX} ký tự.`, field };
        const waive = box.querySelector('#ordWaive');
        return { values: { note, waiveFee: !!(waive && waive.checked) } };
      },
      review: movesMoney(o, action)
        ? v => `
          ${effect(o, action, v.waiveFee)}
          <div class="pu-box">
            <dl class="pu-kv">
              <dt>Đơn</dt><dd class="mono">${esc(code(o))}</dd>
              <dt>Thao tác</dt><dd>${esc(TITLES[action])}${v.waiveFee ? ' · <b>miễn phí sàn</b>' : ''}</dd>
              ${v.note ? `<dt>${needReason ? 'Lý do' : 'Ghi chú'}</dt><dd>${esc(v.note)}</dd>` : ''}
            </dl>
          </div>
          <p class="pu-hint">Phí sàn được ghi vào lịch sử ví người bán ngay khi xác nhận. Người mua và người bán đều nhận thông báo.</p>`
        : null,
      submit: async v => {
        await http.put(`/admin/orders/${Number(o.id)}/status`, {
          status: action,
          note: v.note || null,
          waiveFee: v.waiveFee ? 'true' : 'false'
        });
        ui.toast(`Đơn ${code(o)}: ${ui.statusLabel(action)}${v.waiveFee ? ' (miễn phí sàn)' : ''}.`, 'ok');
        PU.router.invalidate('dashboard', 'products', 'financial', 'wallets');
        if (PU.wallets) PU.wallets.refreshBadges();
        load();
      }
    });
  }

  return { load, onSearch, onFilterChange, act };
})();

PU.orders = PU.modules.orders;
