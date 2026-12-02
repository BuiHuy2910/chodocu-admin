/* =============================================================================
   Module: Ví người dùng + ví doanh thu sàn
   Ví là số dư TRẢ TRƯỚC: người dùng nạp qua VietQR (admin duyệt) hoặc được admin cộng tiền;
   tiền chỉ ra khỏi ví qua phí sàn (người bán trả khi đơn hoàn tất) và admin trừ tiền.
   Số dư không rút ra ngân hàng được; sàn không giữ tiền hàng giữa người mua và người bán.
   - Tổng quan: tổng số dư, phí sàn đang giữ, ví sàn, đối soát bảo toàn tiền, lệnh nạp đang chờ
   - Ví doanh thu sàn (thu nhập admin) + sổ cái thu phí sàn
   - Danh sách ví mọi tài khoản, chi tiết + lịch sử biến động
   - Nạp / trừ thủ công: bắt buộc lý do, xác nhận 2 bước, gửi kèm requestId để
     bấm lại / mạng chập chờn cũng không cộng trừ 2 lần (backend idempotent)
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.wallets = (function () {
  const http = PU.http;
  const ui = PU.ui;
  const cfg = PU.config;
  const product = PU.product;
  const esc = ui.esc;
  const $ = id => document.getElementById(id);

  const COLUMNS = 8;
  const TX_COLUMNS = 5;
  const PLATFORM_COLUMNS = 7;
  const STAFF_ROLES = ['ADMIN', 'MODERATOR'];
  const MIN_ADJUST = 1000;        // WalletAdjustRequest @DecimalMin
  const MAX_AMOUNT = 50000000;    // WalletService.MAX_SINGLE_AMOUNT
  const REASON_MIN = 5;
  const REASON_MAX = 300;
  const QUICK_AMOUNTS = [20000, 50000, 100000, 200000, 500000];

  let items = [];
  let minPost = null;   // ngưỡng số dư để đăng bài bán đang áp dụng (null = chưa tải được)
  let page = 0;
  let size = cfg.DEFAULT_PAGE_SIZE || 15;
  let aborter = null;

  let platformPage = 0;
  let platformSize = 10;

  // Hộp chi tiết ví đang mở
  let detailId = null;
  let detail = null;
  let txPage = 0;
  let txSize = 10;

  const debouncedSearch = ui.debounce(() => {
    page = 0;
    loadList();
  }, 300);

  function onSearch() {
    debouncedSearch();
  }

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value;
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  // Ngưỡng đăng bài lấy từ /admin/wallets/overview (hoặc meta của danh sách ví), không đoán mặc định
  function setMinPost(overview) {
    if (overview && overview.minBalanceToPost != null) minPost = num(overview.minBalanceToPost);
  }

  /* ------------------------------- TẢI DỮ LIỆU ------------------------------- */
  async function load() {
    await Promise.all([loadList(), loadPlatform()]);
  }

  async function loadList() {
    if (aborter) aborter.abort();
    aborter = new AbortController();

    const body = $('walletsBody');
    const keyword = ($('walletSearch') && $('walletSearch').value.trim()) || '';
    const path = '/admin/wallets' + http.query({ keyword, page, size });

    const cached = http.peek(path);
    if (cached) paintList(cached);
    else body.innerHTML = ui.skeletonRows(COLUMNS, 5);

    try {
      paintList(await http.get(path, { signal: aborter.signal }));
    } catch (e) {
      if (e && e.aborted) return;
      if (!cached) {
        body.innerHTML = ui.emptyRow(COLUMNS, 'Không tải được danh sách ví', e.message);
        ui.renderPager('walletsPager', null);
      }
    }
  }

  async function loadPlatform() {
    const summaryPath = '/admin/platform-wallet';
    const txPath = '/admin/platform-wallet/transactions' + http.query({ page: platformPage, size: platformSize });

    const cachedSummary = http.peek(summaryPath);
    if (cachedSummary) paintPlatform(cachedSummary);
    const cachedTx = http.peek(txPath);
    if (cachedTx) paintPlatformTx(cachedTx);
    else $('platformTxBody').innerHTML = ui.skeletonRows(PLATFORM_COLUMNS, 3);

    const [summary, txs] = await Promise.allSettled([http.get(summaryPath), http.get(txPath)]);
    if (summary.status === 'fulfilled') paintPlatform(summary.value);
    else if (!cachedSummary) setText('plat-balance', '—');
    if (txs.status === 'fulfilled') {
      paintPlatformTx(txs.value);
    } else if (!cachedTx) {
      $('platformTxBody').innerHTML = ui.emptyRow(PLATFORM_COLUMNS, 'Không tải được sổ doanh thu sàn', txs.reason && txs.reason.message);
      ui.renderPager('platformPager', null);
    }
  }

  async function loadPlatformTxOnly() {
    $('platformTxBody').innerHTML = ui.skeletonRows(PLATFORM_COLUMNS, 3);
    try {
      paintPlatformTx(await http.get('/admin/platform-wallet/transactions' + http.query({ page: platformPage, size: platformSize })));
    } catch (e) {
      $('platformTxBody').innerHTML = ui.emptyRow(PLATFORM_COLUMNS, 'Không tải được sổ doanh thu sàn', e.message);
      ui.renderPager('platformPager', null);
    }
  }

  // Số lệnh nạp VietQR đang chờ duyệt trên menu (gọi từ Tổng quan và sau mỗi thao tác tiền)
  async function refreshBadges() {
    if (!PU.auth.isAdmin()) return;
    try {
      applyBadges(await http.get('/admin/wallets/overview'));
    } catch (_) {
      // Không quan trọng: lần tải sau sẽ cập nhật lại
    }
  }

  function applyBadges(overview) {
    if (!overview) return;
    ui.setBadge('depositBadge', overview.pendingDeposits);
  }

  /* -------------------------------- TỔNG QUAN -------------------------------- */
  function paintOverview(m) {
    if (!m) return;
    setMinPost(m);
    applyBadges(m);
    setText('wal-totalBalance', ui.fmt(m.totalBalance));
    setText('wal-walletCount', `${ui.fmtNum(m.walletCount)} ví · trả trước, chỉ trừ dần qua phí sàn`);
    setText('wal-totalLocked', ui.fmt(m.totalLocked));
    setText('wal-platform', ui.fmt(m.platformBalance));
    setText('wal-pendingDeposits', ui.fmtNum(m.pendingDeposits));
    setText('wal-minPost', ui.fmt(m.minBalanceToPost));

    const ok = m.reconciled !== false;
    const kpi = $('wal-reconcileKpi');
    if (kpi) kpi.className = `pu-kpi ${ok ? 'pu-kpi--ok' : 'pu-kpi--danger'}`;
    setText('wal-reconcile', ok ? 'Khớp' : 'LỆCH');
    setText('wal-reconcileSub', `Vào ${ui.fmt(m.moneyIn)} · Ra ${ui.fmt(m.moneyOut)}`);

    const alert = $('walletReconcileAlert');
    if (alert) {
      const expected = num(m.moneyIn) - num(m.moneyOut);
      const actual = num(m.totalBalance) + num(m.totalLocked) + num(m.platformBalance);
      alert.classList.toggle('hidden', ok);
      alert.innerHTML = ok ? '' : `
        <span class="material-symbols-outlined">error</span>
        <span>Sổ cái <b>không khớp</b>: tiền vào − tiền ra = <b>${ui.fmt(expected)}</b> nhưng số dư người dùng + phí sàn đang giữ + ví sàn = <b>${ui.fmt(actual)}</b>
        (lệch ${ui.fmtSigned(actual - expected)}). Có thay đổi tiền ngoài sổ cái — kiểm tra lại trước khi duyệt thêm giao dịch.</span>`;
    }
  }

  /* --------------------------- VÍ DOANH THU SÀN ------------------------------ */
  function paintPlatform(p) {
    if (!p) return;
    setText('plat-balance', ui.fmt(p.balance));
    setText('plat-income', ui.fmt(p.totalIncome));
    setText('plat-incomeCount', `Đã thu · ${ui.fmtNum(p.incomeCount)} đơn`);
    setText('plat-updated', p.updatedAt ? `Cập nhật ${p.updatedAt}` : '');
  }

  function paintPlatformTx(data) {
    const list = (data && data.content) || [];
    $('platformTxBody').innerHTML = list.length
      ? list.map(platformRow).join('')
      : ui.emptyRow(PLATFORM_COLUMNS, 'Chưa có khoản thu nào',
        'Phí sàn được cộng vào đây mỗi khi một đơn có phí chuyển sang Hoàn thành.');

    ui.renderPager('platformPager', data, {
      unit: 'bút toán',
      sizes: [10, 20, 50],
      onPage: next => { platformPage = next; loadPlatformTxOnly(); },
      onSize: nextSize => { platformSize = nextSize; platformPage = 0; loadPlatformTxOnly(); }
    });
  }

  function platformRow(t) {
    // FEE_INCOME = thu phí sàn của đơn hoàn tất; loại khác (nếu backend có thêm) hiện nhãn server
    const label = t.typeLabel || (t.type === 'FEE_INCOME' ? 'Thu phí sàn' : (t.type || '—'));
    const tone = num(t.amount) < 0 ? 'danger' : 'ok';
    const who = t.userId
      ? `<button type="button" class="pu-namelink" onclick="PU.wallets.open(${Number(t.userId)})">${esc(t.userName || t.userEmail || `#${t.userId}`)}</button>`
      : '<span class="t-caption">—</span>';
    return `
      <tr>
        <td class="t-caption">${esc(t.createdAt || ui.fmtDate(t.createdAtIso))}</td>
        <td><span class="pu-badge pu-badge--${tone}">${esc(label)}</span></td>
        <td class="mono t-caption">${esc(t.orderCode || (t.orderId ? `#${t.orderId}` : '—'))}</td>
        <td>${who}<span class="pu-sub">${esc(t.userEmail || '')}</span></td>
        <td class="is-right mono strong ${ui.moneyTone(t.amount)}">${ui.fmtSigned(t.amount)}</td>
        <td class="is-right mono">${ui.fmt(t.balanceAfter)}</td>
        <td class="t-caption pu-cell-wide">${esc(t.description || '')}${t.actorName ? `<span class="pu-sub">Bởi ${esc(t.actorName)}</span>` : ''}</td>
      </tr>`;
  }

  /* ------------------------------ DANH SÁCH VÍ ------------------------------- */
  function paintList(data) {
    const body = $('walletsBody');
    items = (data && data.content) || [];
    paintOverview(data && data.meta);
    body.innerHTML = items.length
      ? items.map(row).join('')
      : ui.emptyRow(COLUMNS, 'Không tìm thấy tài khoản', 'Thử tìm theo tên, email, SĐT hoặc mã tài khoản (#id).');

    ui.renderPager('walletsPager', data, {
      unit: 'tài khoản',
      onPage: next => { page = next; loadList(); },
      onSize: nextSize => { size = nextSize; page = 0; loadList(); }
    });
  }

  // true / false; null khi chưa biết ngưỡng (danh sách ví không có canPostListing, chỉ chi tiết ví có)
  function canPost(w) {
    if (w.canPostListing != null) return !!w.canPostListing;
    if (STAFF_ROLES.includes(w.role)) return true;
    if (minPost === null) return null;
    return minPost <= 0 || num(w.balance) >= minPost;
  }

  function postBadge(w) {
    if (STAFF_ROLES.includes(w.role)) {
      return '<span class="pu-badge pu-badge--neutral" title="Nhân sự không cần số dư tối thiểu">Miễn</span>';
    }
    const ok = canPost(w);
    if (ok === null) return '<span class="t-caption">—</span>';
    if (ok) return '<span class="pu-badge pu-badge--ok">Đủ điều kiện</span>';
    const missing = minPost === null ? 0 : minPost - num(w.balance);
    if (missing <= 0) return '<span class="pu-badge pu-badge--warn">Chưa đủ</span>';
    return `<span class="pu-badge pu-badge--warn" title="Cần số dư khả dụng tối thiểu ${esc(ui.fmt(minPost))}">Thiếu ${esc(ui.fmt(missing))}</span>`;
  }

  function row(w) {
    const id = Number(w.userId);
    const locked = w.active === false ? ' <span class="pu-badge pu-badge--danger">Đã khoá</span>' : '';
    const contact = [w.email, w.phone].filter(Boolean).join(' · ');
    const where = product.location(w);
    return `
      <tr class="${w.active === false ? 'is-muted' : ''}">
        <td>
          <div class="pu-cell-user">
            ${ui.avatar(w.fullName || w.email, null, 'sm')}
            <div class="pu-cell-user__text">
              <div class="t-body truncate"><button type="button" class="pu-namelink" onclick="PU.wallets.open(${id})">${esc(w.fullName || w.email || `#${id}`)}</button>${locked}</div>
              <div class="t-caption truncate">${esc(contact)} · #${id}</div>
            </div>
          </div>
        </td>
        <td><div class="pu-stack-xs">${ui.roleBadge(w.role)}<div class="pu-clip"><span class="pu-sub" title="${esc(where)}">${esc(where)}</span></div></div></td>
        <td class="is-right mono strong">${ui.fmt(w.balance)}</td>
        <td class="is-right mono ${num(w.lockedBalance) > 0 ? 'text-warn' : 'muted'}">${ui.fmt(w.lockedBalance)}</td>
        <td class="is-right mono">${ui.fmt(w.totalBalance)}</td>
        <td class="is-center">${postBadge(w)}</td>
        <td class="t-caption">${esc(w.updatedAt || 'Chưa phát sinh')}</td>
        <td class="is-center">
          <div class="pu-row-actions">
            <button class="pu-btn pu-btn--ghost pu-btn--icon" title="Chi tiết & lịch sử ví" aria-label="Chi tiết ví" onclick="PU.wallets.open(${id})">
              <span class="material-symbols-outlined">receipt_long</span>
            </button>
            <button class="pu-btn pu-btn--success pu-btn--icon" title="Nạp / cộng tiền" aria-label="Nạp tiền" onclick="PU.wallets.adjust(${id}, 'CREDIT')">
              <span class="material-symbols-outlined">add_circle</span>
            </button>
            <button class="pu-btn pu-btn--danger pu-btn--icon" title="Trừ tiền" aria-label="Trừ tiền" onclick="PU.wallets.adjust(${id}, 'DEBIT')">
              <span class="material-symbols-outlined">remove_circle</span>
            </button>
          </div>
        </td>
      </tr>`;
  }

  /* ------------------------------- CHI TIẾT VÍ ------------------------------- */
  function findWallet(userId) {
    const id = Number(userId);
    if (detail && Number(detail.userId) === id) return detail;
    return items.find(w => Number(w.userId) === id) || null;
  }

  function open(userId) {
    const id = Number(userId);
    if (!id) return;
    detailId = id;
    detail = null;
    txPage = 0;
    paintDetail(items.find(w => Number(w.userId) === id) || null, true);
    $('walletTxBody').innerHTML = ui.skeletonRows(TX_COLUMNS, 4);
    ui.renderPager('walletTxPager', null);
    ui.openModal('walletModal');
    loadDetail();
    loadTx();
  }

  // Làm mới hộp chi tiết nếu đang mở đúng ví vừa có biến động
  function refreshOpen(userId) {
    if (!detailId || !ui.isModalOpen('walletModal')) return;
    if (userId != null && Number(userId) !== detailId) return;
    loadDetail();
    loadTx();
  }

  async function loadDetail() {
    const id = detailId;
    refreshPostingRule(id);
    try {
      const data = await http.get(`/admin/wallets/${id}`);
      if (id !== detailId) return;
      detail = data;
      paintDetail(data, false);
    } catch (e) {
      if (id !== detailId) return;
      $('walletSummary').innerHTML = ui.emptyState('Không tải được ví', e.message, 'error');
    }
  }

  // Ngưỡng đăng bài ghi trong chi tiết ví: lấy lại mỗi lần mở ví, vì ví có thể được mở từ Đơn hàng /
  // Nạp tiền / Người dùng khi mục Ví chưa tải lần nào, hoặc ngưỡng vừa đổi ở mục Tài chính.
  async function refreshPostingRule(id) {
    const before = minPost;
    try {
      setMinPost(await http.get('/admin/wallets/overview'));
    } catch (_) {
      return;   // giữ ngưỡng đã biết; chưa biết thì chi tiết ví không ghi số tiền
    }
    if (minPost !== before && id === detailId && detail && ui.isModalOpen('walletModal')) paintDetail(detail, false);
  }

  async function loadTx() {
    const id = detailId;
    const body = $('walletTxBody');
    try {
      const data = await http.get(`/admin/wallets/${id}/transactions` + http.query({ page: txPage, size: txSize }));
      if (id !== detailId) return;
      const list = (data && data.content) || [];
      body.innerHTML = list.length
        ? list.map(txRow).join('')
        : ui.emptyRow(TX_COLUMNS, 'Chưa có biến động', 'Ví chưa phát sinh giao dịch nào.');
      ui.renderPager('walletTxPager', data, {
        unit: 'giao dịch',
        compact: true,
        sizes: [10, 20, 50],
        onPage: next => { txPage = next; loadTx(); },
        onSize: nextSize => { txSize = nextSize; txPage = 0; loadTx(); }
      });
    } catch (e) {
      if (id !== detailId) return;
      body.innerHTML = ui.emptyRow(TX_COLUMNS, 'Không tải được lịch sử ví', e.message);
      ui.renderPager('walletTxPager', null);
    }
  }

  function paintDetail(w, partial) {
    $('walletModalTitle').textContent = w ? (w.fullName || w.email || `Tài khoản #${w.userId}`) : 'Chi tiết ví';
    $('walletModalSub').textContent = w
      ? [w.email, w.phone, product.location(w), `#${w.userId}`].filter(Boolean).join(' · ')
      : 'Đang tải…';
    const box = $('walletSummary');
    if (!w) {
      box.innerHTML = ui.skeleton(4);
      return;
    }
    const id = Number(w.userId);
    const keyword = w.email || '';
    box.innerHTML = `
      ${w.active === false ? ui.infoBox('danger', 'lock', 'Tài khoản đang bị <b>khoá</b>.') : ''}
      <div class="pu-wallet__stats">
        <div class="pu-stat pu-stat--ok"><b>${ui.fmt(w.balance)}</b><span>Khả dụng</span></div>
        <div class="pu-stat pu-stat--warn"><b>${ui.fmt(w.lockedBalance)}</b><span>Phí sàn đang giữ</span></div>
        <div class="pu-stat"><b>${ui.fmt(w.totalBalance)}</b><span>Tổng trong ví</span></div>
      </div>
      ${partial ? '' : breakdown(w)}
      <div class="pu-wallet__actions">
        <button class="pu-btn pu-btn--ghost pu-btn--danger-text" onclick="PU.wallets.adjust(${id}, 'DEBIT')">
          <span class="material-symbols-outlined">remove_circle</span> Trừ tiền
        </button>
        <button class="pu-btn pu-btn--ghost pu-btn--sm" data-keyword="${esc(keyword)}" onclick="PU.wallets.showDeposits(this.dataset.keyword)">
          <span class="material-symbols-outlined">qr_code_2</span> Lệnh nạp
        </button>
        <button class="pu-btn pu-btn--primary" onclick="PU.wallets.adjust(${id}, 'CREDIT')">
          <span class="material-symbols-outlined">add_circle</span> Cộng tiền
        </button>
      </div>`;
  }

  // Tiền tạm giữ của ví chỉ còn một loại: phí sàn giữ từ người bán cho các đơn đã chấp nhận
  function breakdown(w) {
    const consistent = w.lockedConsistent !== false;
    const check = consistent
      ? '<span class="text-ok strong">✓ Khớp với phí sàn của các đơn đang giữ</span>'
      : `<span class="text-danger strong">⚠ Lệch: tạm giữ ${esc(ui.fmt(w.lockedBalance))} ≠ phí sàn của các đơn đang giữ ${esc(ui.fmt(w.feeHeld))}</span>`;
    const ok = canPost(w);
    let post;
    if (STAFF_ROLES.includes(w.role)) post = 'Miễn (nhân sự)';
    else if (ok === null) post = '<span class="t-caption">Chưa rõ (không tải được ngưỡng đăng bài)</span>';
    else if (ok) post = '<span class="text-ok strong">Đủ điều kiện</span>';
    else if (minPost === null) post = '<span class="text-warn strong">Chưa đủ số dư khả dụng tối thiểu</span>';
    else post = `<span class="text-warn strong">Chưa đủ — cần tối thiểu ${esc(ui.fmt(minPost))} khả dụng</span>`;
    return `
      <div class="pu-box">
        <dl class="pu-kv">
          <dt>Phí sàn của đơn đang giữ</dt><dd class="mono">${ui.fmt(w.feeHeld)} <span class="t-caption">(đơn đã chấp nhận: trừ hẳn khi hoàn tất, trả lại nếu huỷ)</span></dd>
          <dt>Đối chiếu tạm giữ</dt><dd>${check}</dd>
          <dt>Đăng bài bán</dt><dd>${post}</dd>
          <dt>Cập nhật ví</dt><dd>${esc(w.updatedAt || 'Chưa phát sinh')}</dd>
        </dl>
      </div>`;
  }

  function diff(before, after) {
    if (num(before) === num(after)) return `<span class="mono muted">${ui.fmt(after)}</span>`;
    return `<span class="pu-diff">${ui.fmtNum(before)} → <b>${ui.fmt(after)}</b></span>`;
  }

  function txRow(t) {
    const lockedChange = num(t.lockedAfter) - num(t.lockedBefore);
    return `
      <tr>
        <td class="t-caption">${esc(t.createdAt || ui.fmtDate(t.createdAtIso))}</td>
        <td><div class="t-body strong">${esc(ui.txTypeLabel(t.type, t.typeLabel))}</div><span class="pu-sub mono">${esc(t.type || '')}</span></td>
        <td class="is-right">
          <div class="mono strong ${ui.moneyTone(t.amount)}">${ui.fmtSigned(t.amount)}</div>
          ${lockedChange ? `<span class="pu-sub">phí giữ ${ui.fmtSigned(lockedChange)}</span>` : ''}
        </td>
        <td class="is-right">
          ${diff(t.balanceBefore, t.balanceAfter)}
          ${lockedChange ? `<span class="pu-sub">giữ: ${ui.fmtNum(t.lockedBefore)} → ${ui.fmt(t.lockedAfter)}</span>` : ''}
        </td>
        <td class="t-caption pu-cell-wide">${esc(t.description || '')}${t.actorName ? `<span class="pu-sub">Bởi ${esc(t.actorName)}</span>` : ''}</td>
      </tr>`;
  }

  function showDeposits(keyword) {
    ui.closeModal('walletModal');
    if (PU.deposits) PU.deposits.showFor(keyword);
  }

  /* ----------------------------- NẠP / TRỪ THỦ CÔNG -------------------------- */
  function adjust(userId, direction) {
    const id = Number(userId);
    let w = findWallet(id);
    if (!w) return ui.toast('Không tìm thấy ví, hãy tải lại trang.', 'error');
    let dir = direction === 'DEBIT' ? 'DEBIT' : 'CREDIT';
    // Một requestId cho một ý định (loại + số tiền + lý do). Gửi lại đúng ý định đó
    // (VD: mạng lỗi, bấm lại) dùng lại mã cũ → backend trả bút toán đã ghi, không cộng / trừ lần 2.
    let attempt = null;
    const name = w.fullName || w.email || `#${id}`;
    const chips = QUICK_AMOUNTS
      .map(a => `<button type="button" class="pu-chip" data-amount="${a}">${esc(ui.fmt(a))}</button>`)
      .join('');

    ui.formDialog({
      title: 'Nạp / trừ tiền ví',
      sub: `${name} · #${id}`,
      body: `
        <div class="pu-box">
          <dl class="pu-kv">
            <dt>Tài khoản</dt><dd>${esc(name)}<span class="pu-sub">${esc([w.email, w.phone].filter(Boolean).join(' · '))}</span></dd>
            <dt>Số dư khả dụng</dt><dd class="mono is-strong" data-balance>${ui.fmt(w.balance)}</dd>
            <dt>Phí sàn đang giữ</dt><dd class="mono" data-locked>${ui.fmt(w.lockedBalance)}</dd>
          </dl>
        </div>
        <div>
          <span class="t-label pu-label">Loại điều chỉnh</span>
          <div class="pu-seg" role="radiogroup" aria-label="Loại điều chỉnh">
            <button type="button" class="pu-seg__btn" role="radio" data-dir="CREDIT">
              <span class="material-symbols-outlined">add_circle</span> Nạp / cộng tiền
            </button>
            <button type="button" class="pu-seg__btn" role="radio" data-dir="DEBIT">
              <span class="material-symbols-outlined">remove_circle</span> Trừ tiền
            </button>
          </div>
        </div>
        <div>
          <label class="t-label pu-label" for="adjAmount">Số tiền (VNĐ)</label>
          <input id="adjAmount" class="pu-input mono" inputmode="numeric" autocomplete="off" placeholder="VD: 50.000 hoặc 50k" data-autofocus />
          <div class="pu-chips pu-chips--tight">${chips}</div>
          <p id="adjPreview" class="pu-hint">Nhập số tiền để xem số dư sau điều chỉnh.</p>
        </div>
        <div>
          <div class="pu-label-row">
            <label class="t-label" for="adjReason">Lý do (bắt buộc, lưu vào lịch sử ví và gửi cho người dùng)</label>
            <span id="adjCount" class="pu-counter">0/${REASON_MAX}</span>
          </div>
          <textarea id="adjReason" class="pu-textarea" rows="3" maxlength="${REASON_MAX}" placeholder="VD: Nạp tiền mặt tại quầy hỗ trợ ngày 01/12, biên nhận số 015"></textarea>
        </div>
        <p class="pu-hint">Mọi lần nạp / trừ đều ghi vào sổ cái kèm tên admin thực hiện và tính vào đối soát toàn hệ thống.</p>`,
      tone: v => (v.direction === 'DEBIT' ? 'danger' : 'primary'),
      okLabel: v => `${v.direction === 'DEBIT' ? 'Trừ' : 'Nạp'} ${ui.fmt(v.amount)}`,
      init: box => {
        const amountField = box.querySelector('#adjAmount');
        const preview = box.querySelector('#adjPreview');
        const paintDir = () => {
          box.querySelectorAll('.pu-seg__btn').forEach(btn => {
            const active = btn.getAttribute('data-dir') === dir;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-checked', active ? 'true' : 'false');
          });
          sync();
        };
        const sync = () => {
          const amount = ui.parseMoney(amountField.value);
          if (amount === null || amount <= 0) {
            preview.className = 'pu-hint';
            preview.textContent = 'Nhập số tiền để xem số dư sau điều chỉnh.';
            return;
          }
          const after = num(w.balance) + (dir === 'DEBIT' ? -amount : amount);
          preview.className = after < 0 ? 'pu-hint text-danger' : 'pu-hint';
          preview.textContent = after < 0
            ? `Không đủ số dư: khả dụng ${ui.fmt(w.balance)}, không thể trừ ${ui.fmt(amount)}.`
            : `Số dư khả dụng: ${ui.fmt(w.balance)} → ${ui.fmt(after)}`;
        };
        box.querySelectorAll('.pu-seg__btn').forEach(btn => btn.addEventListener('click', () => {
          dir = btn.getAttribute('data-dir') === 'DEBIT' ? 'DEBIT' : 'CREDIT';
          paintDir();
        }));
        box.querySelectorAll('.pu-chip[data-amount]').forEach(chip => chip.addEventListener('click', () => {
          amountField.value = ui.fmtNum(chip.getAttribute('data-amount'));
          sync();
          amountField.focus();
        }));
        amountField.addEventListener('input', sync);
        ui.bindCounter(box.querySelector('#adjReason'), box.querySelector('#adjCount'), REASON_MAX);
        paintDir();

        // Số dư trong danh sách có thể đã cũ → lấy số dư mới nhất từ server
        http.get(`/admin/wallets/${id}`).then(fresh => {
          if (!fresh || !box.isConnected) return;
          w = fresh;
          const balance = box.querySelector('[data-balance]');
          const locked = box.querySelector('[data-locked]');
          if (balance) balance.textContent = ui.fmt(fresh.balance);
          if (locked) locked.textContent = ui.fmt(fresh.lockedBalance);
          sync();
        }).catch(() => {});
      },
      validate: box => {
        const amountField = box.querySelector('#adjAmount');
        const reasonField = box.querySelector('#adjReason');
        const amount = ui.parseMoney(amountField.value);
        if (amount === null || amount <= 0) {
          return { error: 'Số tiền không hợp lệ. Nhập số nguyên VNĐ, VD: 50.000 hoặc 50k.', field: amountField };
        }
        if (amount < MIN_ADJUST) return { error: `Số tiền tối thiểu ${ui.fmt(MIN_ADJUST)}.`, field: amountField };
        if (amount > MAX_AMOUNT) return { error: `Mỗi lần tối đa ${ui.fmt(MAX_AMOUNT)}.`, field: amountField };
        if (dir === 'DEBIT' && amount > num(w.balance)) {
          return { error: `Số dư khả dụng chỉ còn ${ui.fmt(w.balance)}, không thể trừ ${ui.fmt(amount)}.`, field: amountField };
        }
        const reason = ui.cleanText(reasonField.value);
        if (reason.length < REASON_MIN) {
          return { error: `Vui lòng nhập lý do (ít nhất ${REASON_MIN} ký tự) để đối soát.`, field: reasonField };
        }
        if (reason.length > REASON_MAX) return { error: `Lý do tối đa ${REASON_MAX} ký tự.`, field: reasonField };
        return { values: { direction: dir, amount, reason } };
      },
      review: v => {
        const debit = v.direction === 'DEBIT';
        const after = num(w.balance) + (debit ? -v.amount : v.amount);
        return `
          ${ui.infoBox(debit ? 'danger' : 'ok', debit ? 'remove_circle' : 'add_circle',
            `${debit ? 'Trừ' : 'Nạp'} <b>${ui.fmt(v.amount)}</b> ${debit ? 'khỏi' : 'vào'} ví của <b>${esc(name)}</b>. Người dùng nhận thông báo kèm lý do.`)}
          <div class="pu-box">
            <dl class="pu-kv">
              <dt>Số dư khả dụng</dt><dd class="mono">${ui.fmt(w.balance)} → <b class="${debit ? 'text-danger' : 'text-ok'}">${ui.fmt(after)}</b></dd>
              <dt>Lý do</dt><dd>${esc(v.reason)}</dd>
            </dl>
          </div>`;
      },
      submit: async v => {
        const signature = `${v.direction}|${v.amount}|${v.reason}`;
        if (!attempt || attempt.signature !== signature) attempt = { signature, requestId: ui.uuid() };
        const tx = await http.post(`/admin/wallets/${id}/adjust`, {
          direction: v.direction,
          amount: v.amount,
          reason: v.reason,
          requestId: attempt.requestId
        });
        const applied = Math.abs(num(tx && tx.amount));
        if (tx && applied !== v.amount) {
          ui.toast(`Yêu cầu này đã được ghi trước đó với số tiền ${ui.fmt(applied)}. Kiểm tra lịch sử ví.`, 'warn');
        } else {
          ui.toast(`${v.direction === 'DEBIT' ? 'Đã trừ' : 'Đã nạp'} ${ui.fmt(v.amount)} ${v.direction === 'DEBIT' ? 'khỏi' : 'vào'} ví ${name}. Số dư mới: ${ui.fmt(tx && tx.balanceAfter)}.`, 'ok');
        }
        PU.router.invalidate('dashboard', 'financial');
        refreshOpen(id);
        loadList();
      }
    });
  }

  return {
    load, onSearch, open, refreshOpen, refreshBadges, adjust, showDeposits
  };
})();

PU.wallets = PU.modules.wallets;
