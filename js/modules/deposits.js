/* =============================================================================
   Module: Duyệt nạp tiền ví VietQR (MB 8603042005 HOANG LONG NGU)
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.deposits = (function () {
  const http = PU.http;
  const ui = PU.ui;
  const cfg = PU.config;
  const esc = ui.esc;
  const $ = id => document.getElementById(id);

  const COLUMNS = 8;

  let page = 0;
  let size = cfg.DEFAULT_PAGE_SIZE || 15;
  let aborter = null;

  function onFilterChange() {
    page = 0;
    load();
  }

  function depositBadge(status) {
    const map = {
      PENDING:  ['Chờ duyệt', 'warn'],
      APPROVED: ['Đã cộng ví', 'success'],
      REJECTED: ['Từ chối', 'danger'],
      EXPIRED:  ['Hết hạn', 'neutral']
    };
    const [label, tone] = map[status] || [status || '—', 'neutral'];
    return `<span class="pu-badge pu-badge--${tone}">${esc(label)}</span>`;
  }

  function paintTable(data) {
    const body = $('depositsBody');
    const list = (data && data.content) || [];
    body.innerHTML = list.length
      ? list.map(row).join('')
      : ui.emptyRow(COLUMNS, 'Không có yêu cầu nạp tiền', 'Chưa có lệnh nạp VietQR nào khớp bộ lọc.');

    ui.renderPager('depositsPager', data, {
      unit: 'lệnh nạp',
      onPage: next => { page = next; load(); },
      onSize: nextSize => { size = nextSize; page = 0; load(); }
    });
  }

  async function load() {
    if (aborter) aborter.abort();
    aborter = new AbortController();

    const body = $('depositsBody');
    const status = $('depositStatusFilter').value || '';
    const path = '/admin/deposits' + http.query({ status: status || null, page, size });

    const cached = http.peek(path);
    if (cached) paintTable(cached);
    else body.innerHTML = ui.skeletonRows(COLUMNS, 4);

    try {
      const data = await http.get(path, { signal: aborter.signal });
      paintTable(data);
    } catch (e) {
      if (e && e.aborted) return;
      if (!cached) {
        body.innerHTML = ui.emptyRow(COLUMNS, 'Không tải được yêu cầu nạp tiền', e.message);
        ui.renderPager('depositsPager', null);
      }
    }
  }

  function row(d) {
    const proof = d.proofImageUrl
      ? `<a href="${esc(d.proofImageUrl)}" target="_blank" rel="noopener" class="pu-btn pu-btn--ghost pu-btn--sm">Xem biên lai</a>`
      : (d.userConfirmedAt ? '<span class="t-caption">Đã báo CK</span>' : '<span class="t-caption">Chưa báo</span>');

    const actions = d.status === 'PENDING'
      ? `<div class="pu-actions">
           <button class="pu-btn pu-btn--primary pu-btn--sm" onclick="PU.deposits.approve(${Number(d.id)}, '${esc(d.depositCode)}', ${Number(d.amount)})">
             <span class="material-symbols-outlined">check</span> Duyệt
           </button>
           <button class="pu-btn pu-btn--danger pu-btn--sm" onclick="PU.deposits.reject(${Number(d.id)}, '${esc(d.depositCode)}')">
             <span class="material-symbols-outlined">close</span> Từ chối
           </button>
         </div>`
      : `<span class="t-caption">${esc(d.adminNote || '—')}</span>`;

    return `
      <tr>
        <td class="mono t-body"><strong>${esc(d.depositCode)}</strong></td>
        <td>
          <div class="t-body">${esc(d.userName || '—')}</div>
          <div class="t-caption">${esc(d.userEmail || '')}</div>
        </td>
        <td class="is-right mono t-body"><strong>${ui.fmtMoney(d.amount)}</strong></td>
        <td class="mono t-caption">${esc(d.bankCode || 'MB')} · ${esc(d.accountNo || '8603042005')}</td>
        <td class="is-center">${proof}</td>
        <td>${depositBadge(d.status)}</td>
        <td class="t-caption">${ui.fmtDate(d.createdAt)}</td>
        <td class="is-center">${actions}</td>
      </tr>`;
  }

  async function approve(id, code, amount) {
    if (!confirm(`Xác nhận đã nhận đủ ${ui.fmtMoney(amount)} cho mã ${code} và cộng vào ví người dùng?`)) return;
    try {
      await http.put(`/admin/deposits/${id}/approve`, { note: 'Admin đã đối chiếu sao kê MB Bank' });
      http.clearCache();
      ui.toast(`Đã duyệt ${code} và cộng ${ui.fmtMoney(amount)} vào ví!`, 'success');
      load();
    } catch (e) {
      ui.toast((e && e.message) || 'Không duyệt được yêu cầu nạp tiền.', 'error');
    }
  }

  async function reject(id, code) {
    const note = prompt(`Nhập lý do từ chối lệnh nạp ${code}:`, 'Chưa nhận được tiền chuyển khoản khớp nội dung');
    if (note === null) return;
    try {
      await http.put(`/admin/deposits/${id}/reject`, { note: note.trim() });
      http.clearCache();
      ui.toast(`Đã từ chối lệnh nạp ${code}.`, 'warn');
      load();
    } catch (e) {
      ui.toast((e && e.message) || 'Không từ chối được yêu cầu nạp tiền.', 'error');
    }
  }

  PU.deposits = { load, onFilterChange, approve, reject };
  return { load };
})();
