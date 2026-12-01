/* =============================================================================
   Module: Duyệt nạp tiền ví VietQR
   - Tab trạng thái (mặc định Chờ duyệt) + tìm theo mã nạp / tên / email
   - Duyệt: nhập SỐ TIỀN THỰC NHẬN theo sao kê (mặc định = số yêu cầu), xác nhận 2 bước
   - Từ chối: bắt buộc lý do (gửi kèm thông báo cho người dùng)
   - Biên lai chỉ mở bằng lightbox khi URL an toàn (https:// hoặc /uploads/)
   - Tài khoản nhận lấy từ dữ liệu lệnh nạp (backend), không viết cứng trong giao diện
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.deposits = (function () {
  const http = PU.http;
  const ui = PU.ui;
  const cfg = PU.config;
  const esc = ui.esc;
  const $ = id => document.getElementById(id);

  const COLUMNS = 7;
  const MAX_AMOUNT = 50000000;   // WalletService.MAX_SINGLE_AMOUNT
  const NOTE_MAX = 500;
  const REJECT_REASONS = [
    'Chưa nhận được tiền chuyển khoản khớp nội dung',
    'Số tiền chuyển không khớp, vui lòng liên hệ hỗ trợ để đối soát',
    'Biên lai không hợp lệ hoặc không đọc được',
    'Chuyển sai nội dung chuyển khoản, vui lòng liên hệ hỗ trợ'
  ];

  let status = 'PENDING';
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

  function setStatus(next) {
    status = next || '';
    page = 0;
    paintTabs();
    load();
  }

  function paintTabs() {
    document.querySelectorAll('#depositTabs .pu-tab').forEach(tab => {
      const active = (tab.getAttribute('data-status') || '') === status;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  // Mở toàn bộ lệnh nạp của một người (gọi từ hộp chi tiết ví)
  function showFor(keyword) {
    const input = $('depositSearch');
    if (input) input.value = keyword || '';
    status = '';
    page = 0;
    paintTabs();
    PU.router.go('deposits', { force: true });
  }

  /* ---------------------------------- BẢNG ---------------------------------- */
  function paintTable(data) {
    const body = $('depositsBody');
    items = (data && data.content) || [];
    body.innerHTML = items.length
      ? items.map(row).join('')
      : ui.emptyRow(COLUMNS,
        status === 'PENDING' ? 'Không có lệnh nạp nào chờ duyệt' : 'Không có lệnh nạp khớp bộ lọc',
        'Lệnh nạp mới hiện ở đây khi người dùng tạo mã VietQR trong ứng dụng.');

    ui.renderPager('depositsPager', data, {
      unit: 'lệnh nạp',
      onPage: next => { page = next; load(); },
      onSize: nextSize => { size = nextSize; page = 0; load(); }
    });
  }

  async function load() {
    if (aborter) aborter.abort();
    aborter = new AbortController();
    paintTabs();

    const body = $('depositsBody');
    const keyword = ($('depositSearch') && $('depositSearch').value.trim()) || '';
    const path = '/admin/deposits' + http.query({ status, keyword, page, size });

    const cached = http.peek(path);
    if (cached) paintTable(cached);
    else body.innerHTML = ui.skeletonRows(COLUMNS, 4);

    try {
      paintTable(await http.get(path, { signal: aborter.signal }));
    } catch (e) {
      if (e && e.aborted) return;
      if (!cached) {
        body.innerHTML = ui.emptyRow(COLUMNS, 'Không tải được yêu cầu nạp tiền', e.message);
        ui.renderPager('depositsPager', null);
      }
    }
  }

  function find(id) {
    return items.find(d => Number(d.id) === Number(id)) || null;
  }

  function isOverdue(d) {
    if (d.status !== 'PENDING') return false;
    const expires = ui.parseDate(d.expiresAtIso || d.expiresAt);
    return !!expires && expires.getTime() < Date.now();
  }

  function bankLine(d) {
    return [d.bankName || d.bankCode, d.accountNo, d.accountName].filter(Boolean).join(' · ');
  }

  function row(d) {
    const overdue = isOverdue(d);
    const credited = d.creditedAmount != null && Number(d.creditedAmount) !== Number(d.amount);
    return `
      <tr class="${overdue ? 'is-warn' : ''}">
        <td>
          <div class="mono t-body strong">${esc(d.depositCode || `#${d.id}`)}</div>
          <span class="pu-sub">${esc(d.createdAt || '')}</span>
        </td>
        <td>${userCell(d)}</td>
        <td class="is-right">
          <div class="mono strong">${ui.fmt(d.amount)}</div>
          ${credited ? `<span class="pu-sub is-warn">Thực nhận ${ui.fmt(d.creditedAmount)}</span>` : ''}
        </td>
        <td>
          <div class="mono t-body">${esc(d.transferContent || d.depositCode || '—')}</div>
          <span class="pu-sub">${esc(bankLine(d))}</span>
        </td>
        <td class="is-center">${proofCell(d)}</td>
        <td><div class="pu-stack-xs">${ui.depositBadge(d.status)}${statusNote(d, overdue)}${handling(d)}</div></td>
        <td class="is-center">${actions(d)}</td>
      </tr>`;
  }

  function userCell(d) {
    const name = esc(d.userName || d.userEmail || '—');
    const link = d.userId
      ? `<button type="button" class="pu-namelink" title="Xem ví người dùng" onclick="PU.wallets.open(${Number(d.userId)})">${name}</button>`
      : `<span class="t-body strong">${name}</span>`;
    return `${link}<span class="pu-sub">${esc(d.userEmail || '')}</span>`;
  }

  // Ghi chú xử lý của admin + mã giao dịch ngân hàng (gộp vào cột trạng thái cho bảng gọn)
  function handling(d) {
    const note = d.adminNote ? `<span class="pu-note">${esc(d.adminNote)}</span>` : '';
    const ref = d.providerRef ? `<span class="pu-sub mono">Mã GD: ${esc(d.providerRef)}</span>` : '';
    return note + ref;
  }

  function proofCell(d) {
    if (ui.safeMediaUrl(d.proofImageUrl)) {
      return `
        <button type="button" class="pu-btn pu-btn--ghost pu-btn--sm" onclick="PU.deposits.viewProof(${Number(d.id)})">
          <span class="material-symbols-outlined">receipt</span> Xem
        </button>`;
    }
    if (d.proofImageUrl) return '<span class="pu-sub is-danger" title="Đường dẫn biên lai không an toàn nên không mở">Link không hợp lệ</span>';
    if (d.userConfirmedAt) return `<span class="pu-sub">Đã báo CK<br>${esc(d.userConfirmedAt)}</span>`;
    return '<span class="pu-sub">Chưa báo CK</span>';
  }

  function statusNote(d, overdue) {
    switch (d.status) {
      case 'PENDING':
        if (overdue) return `<span class="pu-sub is-warn">Quá hạn ${esc(d.expiresAt || '')}</span>`;
        return d.expiresAt ? `<span class="pu-sub">Hết hạn ${esc(d.expiresAt)}</span>` : '';
      case 'APPROVED':
      case 'REJECTED': {
        const who = d.approvedByName || (d.providerRef ? 'Tự động (ngân hàng)' : '');
        const line = [who, d.approvedAt].filter(Boolean).join(' · ');
        return line ? `<span class="pu-sub">${esc(line)}</span>` : '';
      }
      case 'EXPIRED':
        return d.expiresAt ? `<span class="pu-sub">${esc(d.expiresAt)}</span>` : '';
      default:
        return '';
    }
  }

  function actions(d) {
    const id = Number(d.id);
    if (d.status === 'PENDING' || d.status === 'EXPIRED') {
      return `
        <div class="pu-row-actions">
          <button class="pu-btn pu-btn--primary pu-btn--sm" onclick="PU.deposits.approve(${id})">
            <span class="material-symbols-outlined">check</span> Duyệt
          </button>
          <button class="pu-btn pu-btn--danger pu-btn--icon pu-btn--sm" title="Từ chối" aria-label="Từ chối" onclick="PU.deposits.reject(${id})">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>`;
    }
    if (d.status === 'REJECTED') {
      return `
        <button class="pu-btn pu-btn--ghost pu-btn--sm" title="Đã nhận được tiền sau khi từ chối" onclick="PU.deposits.approve(${id})">
          <span class="material-symbols-outlined">undo</span> Duyệt lại
        </button>`;
    }
    return '<span class="t-caption">—</span>';
  }

  function viewProof(id) {
    const d = find(id);
    const url = d && ui.safeMediaUrl(d.proofImageUrl);
    if (url) PU.lightbox.open([url]);
    else ui.toast('Không có biên lai hợp lệ để xem.', 'warn');
  }

  /* -------------------------------- HỘP THOẠI -------------------------------- */
  function summary(d) {
    const content = d.transferContent || d.depositCode || '';
    const proof = ui.safeMediaUrl(d.proofImageUrl)
      ? ` · <button type="button" class="pu-link" onclick="PU.deposits.viewProof(${Number(d.id)})">Xem biên lai</button>`
      : '';
    return `
      <div class="pu-box">
        <dl class="pu-kv">
          <dt>Người dùng</dt><dd>${esc(d.userName || '—')}<span class="pu-sub">${esc(d.userEmail || '')}</span></dd>
          <dt>Số tiền yêu cầu</dt><dd class="mono is-strong">${ui.fmt(d.amount)}${ui.copyBtn(String(Math.round(Number(d.amount) || 0)), 'số tiền')}</dd>
          <dt>Nội dung CK</dt><dd class="mono">${esc(content || '—')}${ui.copyBtn(content, 'nội dung CK')}</dd>
          <dt>Tài khoản nhận</dt><dd>${esc(bankLine(d) || '—')}</dd>
          <dt>Tạo lúc</dt><dd>${esc(d.createdAt || '—')}${d.expiresAt ? ` · hết hạn ${esc(d.expiresAt)}` : ''}</dd>
          <dt>Người dùng báo CK</dt><dd>${d.userConfirmedAt ? esc(d.userConfirmedAt) : 'Chưa báo'}${proof}</dd>
        </dl>
      </div>`;
  }

  function approve(id) {
    const d = find(id);
    if (!d) return ui.toast('Không tìm thấy lệnh nạp, hãy tải lại danh sách.', 'error');
    const requested = Math.round(Number(d.amount) || 0);
    let warn = '';
    if (d.status === 'EXPIRED') {
      warn = ui.infoBox('warn', 'schedule', 'Lệnh này đã <b>hết hạn</b>. Chỉ duyệt khi sao kê có giao dịch đến khớp nội dung chuyển khoản.');
    } else if (d.status === 'REJECTED') {
      warn = ui.infoBox('danger', 'warning', `Lệnh này đã bị <b>từ chối</b> trước đó${d.adminNote ? ` (lý do: ${esc(d.adminNote)})` : ''}. Chỉ duyệt lại khi chắc chắn đã nhận được tiền.`);
    }

    ui.formDialog({
      title: `Duyệt lệnh nạp ${d.depositCode || `#${d.id}`}`,
      sub: 'Đối chiếu sao kê ngân hàng trước khi cộng tiền vào ví',
      body: `
        ${warn}
        ${summary(d)}
        <div>
          <label class="t-label pu-label" for="depAmount">Số tiền thực nhận theo sao kê (VNĐ)</label>
          <input id="depAmount" class="pu-input mono" inputmode="numeric" autocomplete="off" value="${esc(ui.fmtNum(requested))}" data-autofocus />
          <p id="depAmountHint" class="pu-hint">Mặc định bằng số tiền yêu cầu.</p>
        </div>
        <div>
          <div class="pu-label-row">
            <label class="t-label" for="depNote">Ghi chú đối soát (không bắt buộc)</label>
            <span id="depNoteCount" class="pu-counter">0/${NOTE_MAX}</span>
          </div>
          <textarea id="depNote" class="pu-textarea" rows="2" maxlength="${NOTE_MAX}" placeholder="VD: Đã đối chiếu sao kê lúc 14:05, mã GD FT24336…"></textarea>
        </div>`,
      tone: 'primary',
      okLabel: v => `Cộng ${ui.fmt(v.amount)} vào ví`,
      init: box => {
        const input = box.querySelector('#depAmount');
        const hint = box.querySelector('#depAmountHint');
        const sync = () => {
          const amount = ui.parseMoney(input.value);
          if (amount === null || amount <= 0) {
            hint.className = 'pu-hint text-danger';
            hint.textContent = 'Nhập số nguyên VNĐ, VD: 100.000 hoặc 100k.';
            return;
          }
          const diff = amount - requested;
          hint.className = diff ? 'pu-hint text-warn' : 'pu-hint';
          hint.textContent = diff
            ? `Sẽ cộng ${ui.fmt(amount)} — ${diff > 0 ? 'dư' : 'thiếu'} ${ui.fmt(Math.abs(diff))} so với số yêu cầu.`
            : `Sẽ cộng đúng ${ui.fmt(amount)} như yêu cầu. Người dùng chuyển thiếu / dư thì sửa thành số tiền thực nhận.`;
        };
        input.addEventListener('input', sync);
        sync();
        ui.bindCounter(box.querySelector('#depNote'), box.querySelector('#depNoteCount'), NOTE_MAX);
      },
      validate: box => {
        const input = box.querySelector('#depAmount');
        const amount = ui.parseMoney(input.value);
        if (amount === null || amount <= 0) {
          return { error: 'Số tiền không hợp lệ. Nhập số nguyên VNĐ, VD: 100.000', field: input };
        }
        if (amount > MAX_AMOUNT) return { error: `Mỗi lần cộng tối đa ${ui.fmt(MAX_AMOUNT)}.`, field: input };
        const noteField = box.querySelector('#depNote');
        const note = ui.cleanText(noteField.value);
        if (note.length > NOTE_MAX) return { error: `Ghi chú tối đa ${NOTE_MAX} ký tự.`, field: noteField };
        return { values: { amount, note } };
      },
      review: v => {
        const diff = v.amount - requested;
        const mismatch = diff
          ? ui.infoBox('warn', 'warning', `Số tiền cộng <b>${ui.fmt(v.amount)}</b> ${diff > 0 ? 'nhiều hơn' : 'ít hơn'} số yêu cầu <b>${ui.fmt(requested)}</b> (${ui.fmtSigned(diff)}). Kiểm tra lại sao kê trước khi xác nhận.`)
          : '';
        return `
          ${mismatch}
          <div class="pu-box">
            <dl class="pu-kv">
              <dt>Mã nạp</dt><dd class="mono">${esc(d.depositCode || `#${d.id}`)}</dd>
              <dt>Cộng vào ví</dt><dd>${esc(d.userName || '—')}<span class="pu-sub">${esc(d.userEmail || '')}</span></dd>
              <dt>Số tiền cộng</dt><dd class="mono is-strong text-ok">${ui.fmtSigned(v.amount)}</dd>
              ${v.note ? `<dt>Ghi chú</dt><dd>${esc(v.note)}</dd>` : ''}
            </dl>
          </div>
          <p class="pu-hint">Tiền vào số dư khả dụng ngay và người dùng nhận thông báo. Lệnh đã duyệt không thể cộng lần 2.</p>`;
      },
      submit: async v => {
        await http.put(`/admin/deposits/${Number(d.id)}/approve`, { amount: String(v.amount), note: v.note || null });
        ui.toast(`Đã cộng ${ui.fmt(v.amount)} vào ví ${d.userName || d.userEmail || ''} (${d.depositCode || `#${d.id}`}).`, 'ok');
        afterChange(d.userId);
      }
    });
  }

  function reject(id) {
    const d = find(id);
    if (!d) return ui.toast('Không tìm thấy lệnh nạp, hãy tải lại danh sách.', 'error');
    const chips = REJECT_REASONS
      .map(r => `<button type="button" class="pu-chip" data-reason="${esc(r)}">${esc(r)}</button>`)
      .join('');

    ui.formDialog({
      title: `Từ chối lệnh nạp ${d.depositCode || `#${d.id}`}`,
      sub: 'Lý do được gửi kèm thông báo cho người dùng',
      body: `
        ${summary(d)}
        <div>
          <div class="t-label pu-label">Lý do thường gặp (bấm để chọn)</div>
          <div class="pu-chips pu-chips--tight">${chips}</div>
        </div>
        <div>
          <div class="pu-label-row">
            <label class="t-label" for="depReason">Lý do từ chối (bắt buộc)</label>
            <span id="depReasonCount" class="pu-counter">0/${NOTE_MAX}</span>
          </div>
          <textarea id="depReason" class="pu-textarea" rows="3" maxlength="${NOTE_MAX}" placeholder="Chọn lý do ở trên hoặc tự nhập…" data-autofocus></textarea>
        </div>`,
      tone: 'danger',
      okLabel: 'Từ chối lệnh nạp',
      init: box => {
        const area = box.querySelector('#depReason');
        const update = ui.bindCounter(area, box.querySelector('#depReasonCount'), NOTE_MAX);
        box.querySelectorAll('.pu-chip[data-reason]').forEach(chip => chip.addEventListener('click', () => {
          area.value = chip.getAttribute('data-reason');
          update();
          area.focus();
        }));
      },
      validate: box => {
        const area = box.querySelector('#depReason');
        const note = ui.cleanText(area.value);
        if (note.length < 5) return { error: 'Vui lòng nhập lý do từ chối (ít nhất 5 ký tự).', field: area };
        if (note.length > NOTE_MAX) return { error: `Lý do tối đa ${NOTE_MAX} ký tự.`, field: area };
        return { values: { note } };
      },
      submit: async v => {
        await http.put(`/admin/deposits/${Number(d.id)}/reject`, { note: v.note });
        ui.toast(`Đã từ chối lệnh nạp ${d.depositCode || `#${d.id}`}.`, 'warn');
        afterChange(d.userId);
      }
    });
  }

  // Sau mỗi thao tác tiền: làm mới danh sách, số chờ duyệt trên menu và hộp chi tiết ví đang mở
  function afterChange(userId) {
    PU.router.invalidate('wallets', 'dashboard', 'financial');
    if (PU.wallets) {
      PU.wallets.refreshBadges();
      PU.wallets.refreshOpen(userId);
    }
    load();
  }

  return { load, onSearch, setStatus, showFor, approve, reject, viewProof };
})();

PU.deposits = PU.modules.deposits;
