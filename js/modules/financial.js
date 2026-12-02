/* =============================================================================
   Module: Tài chính & phí sàn — 1 request gộp (summary + bậc phí + mô phỏng + trang GD)
   Phí sàn = giá đơn × tỷ lệ (bậc phí khớp giá, không khớp thì tỷ lệ cơ bản) → làm tròn theo bước
   → áp phí tối thiểu / tối đa; tắt thu phí = 0đ. Phí chốt lúc tạo đơn.
   Người bán luôn chịu 100% phí, trả bằng ví trả trước (giữ khi chấp nhận đơn, trừ hẳn khi hoàn tất,
   trả lại nếu huỷ). Người mua trả đúng giá cho người bán, không trả thêm gì cho sàn.
   Ô tiền nhận cách gõ 50.000 / 50,000 / 50k và luôn gửi số nguyên (50000) lên backend.
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.financial = (function () {
  const http = PU.http;
  const ui = PU.ui;
  const esc = ui.esc;
  const $ = id => document.getElementById(id);

  // Cài đặt kiểu tiền (VNĐ) → mức tối đa backend nhận (null = không chặn trên)
  const MONEY_SETTINGS = {
    min_platform_fee: null,
    max_platform_fee: null,
    fee_round_step: null,
    min_wallet_balance_to_post: 100000000   // PlatformSettingService.MAX_MONEY_SETTING
  };
  // Ô mô phỏng ↔ giá đơn mẫu mà backend tính sẵn trong feePreviews
  const PREVIEWS = [['50k', 50000], ['500k', 500000], ['2m', 2000000]];
  const CALC_HINT = 'Nhập giá bất kỳ để xem người mua trả bao nhiêu và ví người bán bị trừ bao nhiêu.';

  let financial = null;
  let tiers = [];
  let txPage = 0;
  let txSize = 10;
  let calcSeq = 0;

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value;
  }

  // Số tiền từ server → ô nhập, cùng cách viết với phần hiển thị (50000 → "50.000")
  function moneyInput(value) {
    if (value === null || value === undefined || value === '') return '';
    const n = Number(value);
    return Number.isFinite(n) ? ui.fmtNum(n) : String(value);
  }

  // Bỏ sai số dấu phẩy động khi đổi % ↔ tỷ lệ: 1.3 / 100 = 0.013000000000000001 → 0.013
  const tidy = n => Number(n.toPrecision(12));

  // Tỷ lệ từ server → ô nhập % (0.0125 → "1.25")
  function percentInput(rate) {
    if (rate === null || rate === undefined || rate === '') return '';
    const n = Number(rate);
    return Number.isFinite(n) ? String(tidy(n * 100)) : '';
  }

  /* --------------------------------- TẢI DỮ LIỆU ------------------------------ */
  function applyFinancial(fin) {
    if (!fin) return;
    financial = fin;
    showSummary(fin);
    fillSettingInputs(fin);
    showFeeStatus(fin.feeEnabled !== false);
    renderPreviews(fin.feePreviews || {});
    renderTiers(fin.feeTiers || []);
    renderTransactionsPage(fin.transactionsPage || {
      content: fin.recentTransactions || [],
      pageNumber: txPage,
      pageSize: txSize,
      totalElements: (fin.recentTransactions || []).length,
      totalPages: 1
    });
  }

  async function load() {
    const path = '/admin/financial' + http.query({ page: txPage, size: txSize });
    const cached = http.peek(path);
    if (cached) applyFinancial(cached);
    loadPlatformWallet();
    loadPostingRule();

    try {
      applyFinancial(await http.get(path));
    } catch (e) {
      if (!cached) ui.toast(`Không tải được dữ liệu tài chính: ${e.message}`, 'error');
    }
    // Cấu hình vừa đổi → tính lại ô "Thử với giá khác" nếu admin đang nhập giá
    if (calcAmount() !== null) calcFee();
  }

  // Doanh thu sàn THỰC THU = số dư ví doanh thu sàn (phí đã trừ khỏi ví người bán).
  // Khác "Phí sàn theo sổ đơn": sổ đơn ghi cả phí của đơn cũ chưa từng thu qua ví.
  async function loadPlatformWallet() {
    const path = '/admin/platform-wallet';
    const cached = http.peek(path);
    if (cached) showPlatformWallet(cached);
    try {
      showPlatformWallet(await http.get(path));
    } catch (_) {
      if (!cached) setText('fin-platformBalance', '—');
    }
  }

  function showPlatformWallet(p) {
    if (!p) return;
    setText('fin-platformBalance', ui.fmt(p.balance));
    setText('fin-platformSub', `Đã thu ${ui.fmt(p.totalIncome)} · ${ui.fmtNum(p.incomeCount)} đơn`);
  }

  // Ngưỡng số dư để đăng bài bán đang áp dụng (kể cả giá trị mặc định khi DB chưa có dòng cài đặt)
  async function loadPostingRule() {
    const path = '/admin/wallets/overview';
    const cached = http.peek(path);
    if (cached) showPostingRule(cached);
    try {
      showPostingRule(await http.get(path));
    } catch (_) {
      if (!cached) setText('curMinPost', '—');
    }
  }

  function showPostingRule(overview) {
    if (!overview) return;
    const value = overview.minBalanceToPost;
    setText('curMinPost', ui.fmt(value));
    $('minPost').value = moneyInput(value);
  }

  async function loadTransactionsOnly() {
    $('transactionBody').innerHTML = ui.skeletonRows(9, 4);
    try {
      const pageData = await http.get('/admin/transactions' + http.query({ page: txPage, size: txSize }));
      renderTransactionsPage(pageData);
    } catch (e) {
      $('transactionBody').innerHTML = ui.emptyRow(9, 'Không tải được giao dịch', e.message);
      ui.renderPager('transactionsPager', null);
    }
  }

  function roundStepText(step) {
    if (step === null || step === undefined || step === '') return '—';
    return Number(step) > 0 ? ui.fmt(step) : 'không làm tròn';
  }

  // max_platform_fee = 0 nghĩa là không giới hạn phí tối đa (PlatformSettingService.calculate)
  function maxFeeText(value) {
    if (value === null || value === undefined || value === '') return '—';
    return Number(value) > 0 ? ui.fmt(value) : 'không giới hạn';
  }

  function showSummary(fin) {
    setText('fin-totalFee', ui.fmt(fin.totalPlatformFees));
    setText('fin-totalValue', ui.fmt(fin.totalTransactionValue));
    setText('fin-totalCompleted', `${ui.fmtNum(fin.totalCompletedOrders)} đơn`);
    setText('curFeeRate', ui.fmtPct(fin.currentFeeRate || 0));
    setText('curMinFee', ui.fmt(fin.minFee));
    setText('curMaxFee', maxFeeText(fin.maxFee));
    setText('curRoundStep', roundStepText(fin.roundStep));
  }

  function fillSettingInputs(fin) {
    $('feeRate').value = percentInput(fin.currentFeeRate);
    $('minFee').value = moneyInput(fin.minFee);
    $('maxFee').value = moneyInput(fin.maxFee);
    $('roundStep').value = moneyInput(fin.roundStep);
  }

  function showFeeStatus(enabled) {
    const badge = $('feeStatusBadge');
    badge.textContent = enabled ? 'Đang thu phí' : 'Miễn phí sàn';
    badge.className = `pu-badge ${enabled ? 'pu-badge--ok' : 'pu-badge--neutral'}`;

    const sw = $('feeSwitch');
    if (!sw) return;
    sw.classList.toggle('is-on', enabled);
    sw.setAttribute('aria-checked', String(enabled));
    setText('feeSwitchText', enabled ? 'Đang thu phí' : 'Đang miễn phí sàn');
    setText('feeSwitchHint', enabled
      ? 'Gạt tắt = miễn phí sàn cho đơn tạo mới (đơn đã tạo giữ phí đã chốt).'
      : 'Đơn tạo mới đang được miễn phí sàn. Gạt bật để thu phí trở lại (đơn đã tạo giữ phí đã chốt).');
  }

  // Cách tính đã áp cho một mức giá: tên bậc phí (hoặc tỷ lệ cơ bản) + tỷ lệ
  function ruleText(item) {
    if (!item) return '';
    if (item.feeEnabled === false) return 'Đang tắt thu phí';
    return `${item.appliedTierName || 'Tỷ lệ cơ bản'} · ${ui.fmtPct(item.feeRate)}`;
  }

  // Người mua trả đúng giá đơn cho người bán; ví người bán bị trừ đúng phí sàn
  function renderPreviews(previews) {
    for (const [key, amount] of PREVIEWS) {
      const item = previews[key];
      setText(`preview${key}Buyer`, ui.fmt(item && item.orderAmount != null ? item.orderAmount : amount));
      setText(`preview${key}`, item ? ui.fmt(item.platformFeeAmount) : '—');
      setText(`preview${key}Rule`, ruleText(item));
    }
  }

  /* ------------------------------ THỬ TÍNH PHÍ -------------------------------- */
  function calcAmount() {
    const input = $('feeCalcAmount');
    const amount = input ? ui.parseMoney(input.value) : null;
    return amount !== null && amount > 0 ? amount : null;
  }

  const onCalcInput = ui.debounce(() => calcFee(), 400);

  async function calcFee() {
    const box = $('feeCalcResult');
    const input = $('feeCalcAmount');
    if (!box || !input) return;
    const raw = input.value.trim();
    const amount = calcAmount();
    const seq = ++calcSeq;
    if (amount === null) {
      box.className = raw ? 'pu-hint text-danger' : 'pu-hint';
      box.textContent = raw ? 'Giá không hợp lệ. Nhập số nguyên VNĐ, VD: 350.000 hoặc 350k.' : CALC_HINT;
      return;
    }
    box.className = 'pu-hint';
    box.textContent = 'Đang tính…';
    try {
      const r = await http.get('/admin/fee/preview' + http.query({ amount }));
      if (seq !== calcSeq) return;   // admin đã gõ giá khác trong lúc chờ
      box.innerHTML = `Đơn <b>${esc(ui.fmt(amount))}</b> (${esc(ruleText(r))}): người mua trả <b>${esc(ui.fmt(amount))}</b>`
        + ` · ví người bán bị trừ <b>${esc(ui.fmt(r && r.platformFeeAmount))}</b>`;
    } catch (e) {
      if (seq !== calcSeq) return;
      box.className = 'pu-hint text-danger';
      box.textContent = `Không tính được phí: ${e.message}`;
    }
  }

  function renderTransactionsPage(pageData) {
    const list = (pageData && pageData.content) || [];
    $('transactionBody').innerHTML = list.length
      ? list.map(transactionRow).join('')
      : ui.emptyRow(9, 'Chưa có giao dịch', 'Giao dịch được tạo khi một đơn chuyển sang Hoàn thành.');

    ui.renderPager('transactionsPager', pageData, {
      unit: 'giao dịch',
      sizes: [10, 20, 50],
      onPage: next => { txPage = next; loadTransactionsOnly(); },
      onSize: nextSize => { txSize = nextSize; txPage = 0; loadTransactionsOnly(); }
    });
  }

  function transactionRow(t) {
    return `
      <tr>
        <td class="mono t-caption">#${esc(t.id)}</td>
        <td class="t-body pu-cell-wide truncate">${esc(t.productTitle || '—')}</td>
        <td class="t-body">${esc(t.buyerName || '—')}</td>
        <td class="t-body">${esc(t.sellerName || '—')}</td>
        <td class="is-right strong">${ui.fmt(t.transactionAmount)}</td>
        <td class="is-right t-caption">${ui.fmtPct(t.platformFeeRate)}</td>
        <td class="is-right text-warn strong">${ui.fmt(t.platformFeeAmount)}</td>
        <td class="is-right text-ok strong">${ui.fmt(t.sellerReceiveAmount)}</td>
        <td class="t-caption">${ui.fmtDate(t.createdAt)}</td>
      </tr>`;
  }

  /* ---------------------------------- BẬC PHÍ --------------------------------- */
  function renderTiers(list) {
    tiers = list || [];
    $('feeTiersBody').innerHTML = tiers.length
      ? tiers.map(tierRow).join('')
      : ui.emptyRow(7, 'Chưa có bậc phí', 'Hệ thống đang dùng tỷ lệ cơ bản cho mọi đơn.');
  }

  async function loadTiers() {
    const body = $('feeTiersBody');
    body.innerHTML = ui.skeletonRows(7, 3);
    try {
      renderTiers(await http.get('/admin/fee-tiers'));
    } catch (e) {
      body.innerHTML = ui.emptyRow(7, 'Không tải được bậc phí', e.message);
    }
  }

  function tierRow(t) {
    const id = Number(t.id);
    const status = t.active
      ? '<span class="pu-badge pu-badge--ok">Đang áp dụng</span>'
      : '<span class="pu-badge pu-badge--neutral">Đã tắt</span>';
    const disable = t.active
      ? `<button class="pu-btn pu-btn--danger pu-btn--icon" title="Tắt bậc" onclick="PU.financial.disableTier(${id})">
           <span class="material-symbols-outlined">block</span>
         </button>`
      : '';
    return `
      <tr>
        <td class="t-body strong">${esc(t.name)}</td>
        <td class="is-right t-body">${ui.fmt(t.minAmount)}</td>
        <td class="is-right t-body">${t.maxAmount != null ? ui.fmt(t.maxAmount) : '∞'}</td>
        <td class="is-right text-warn strong">${ui.fmtPct(t.feeRate)}</td>
        <td class="is-right t-body">${t.priority != null ? t.priority : 0}</td>
        <td>${status}</td>
        <td class="is-center">
          <div class="pu-row-actions">
            <button class="pu-btn pu-btn--ghost pu-btn--icon" title="Sửa" onclick="PU.financial.openTier(${id})">
              <span class="material-symbols-outlined">edit</span>
            </button>
            ${disable}
          </div>
        </td>
      </tr>`;
  }

  function openTier(id) {
    const t = id ? tiers.find(x => x.id === id) : null;
    $('tierId').value = t ? t.id : '';
    $('tierName').value = t ? t.name : '';
    $('tierMin').value = t ? moneyInput(t.minAmount) : '0';
    $('tierMax').value = t ? moneyInput(t.maxAmount) : '';
    $('tierRate').value = t ? percentInput(t.feeRate) : 3;
    $('tierPriority').value = t && t.priority != null ? t.priority : 10;
    ui.openModal('tierModal');
  }

  // Hộp bậc phí → { tier } hoặc { error }. Ô tiền nhận 500.000 / 500k như các ô tiền khác
  // ("Từ" trống = 0, "Đến" trống = không giới hạn).
  function readTierForm() {
    const name = $('tierName').value.trim();
    if (!name) return { error: 'Vui lòng nhập tên bậc phí.' };
    const minRaw = $('tierMin').value.trim();
    const maxRaw = $('tierMax').value.trim();
    const min = minRaw === '' ? { value: 0 } : ui.readMoney(minRaw);
    if (min.error) return { error: `Ô "Từ": ${min.error}` };
    const max = maxRaw === '' ? { value: null } : ui.readMoney(maxRaw);
    if (max.error) return { error: `Ô "Đến": ${max.error}` };
    if (max.value !== null && max.value < min.value) return { error: '"Đến" phải lớn hơn hoặc bằng "Từ".' };
    const percent = Number($('tierRate').value || 0);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) return { error: 'Tỷ lệ phí phải trong khoảng 0–100%.' };
    return {
      tier: {
        name,
        minAmount: min.value,
        maxAmount: max.value,
        feeRate: tidy(percent / 100),
        priority: parseInt($('tierPriority').value || '0', 10),
        active: true
      }
    };
  }

  async function saveTier() {
    const id = $('tierId').value;
    const form = readTierForm();
    if (form.error) return ui.toast(form.error, 'warn');
    try {
      if (id) await http.put(`/admin/fee-tiers/${id}`, form.tier);
      else await http.post('/admin/fee-tiers', form.tier);
      ui.closeModal('tierModal');
      ui.toast('Đã lưu bậc phí.', 'ok');
      PU.router.invalidate('settings');
      load();
    } catch (e) {
      ui.toast(e.message, 'error');
    }
  }

  function disableTier(id) {
    ui.confirmDialog('Tắt bậc phí?', 'Bậc phí không áp dụng cho đơn mới nhưng vẫn được giữ lại để đối chiếu lịch sử.', async () => {
      try {
        await http.del(`/admin/fee-tiers/${id}`);
        ui.toast('Đã tắt bậc phí.', 'ok');
        load();
      } catch (e) {
        ui.toast(e.message, 'error');
      }
    }, { okLabel: 'Tắt bậc phí' });
  }

  /* --------------------------------- CÀI ĐẶT PHÍ ------------------------------ */
  // Ô nhập của một cài đặt tiền: admin gõ 50.000 / 50,000 / 50000 / 50k → { value: "50000" }, sai → { error }.
  // Khoá không phải cài đặt tiền → null. Mục Cài đặt dùng chung hàm này.
  function moneySetting(key, raw) {
    if (!Object.prototype.hasOwnProperty.call(MONEY_SETTINGS, key)) return null;
    const result = ui.readMoney(raw, MONEY_SETTINGS[key]);
    return result.error ? result : { value: String(result.value) };
  }

  function saveSetting(key, inputId) {
    const field = $(inputId);
    const raw = field ? field.value.trim() : '';
    if (raw === '') return ui.toast('Giá trị không được để trống.', 'warn');
    const money = moneySetting(key, raw);
    if (money && money.error) {
      field.focus();
      return ui.toast(money.error, 'warn');
    }
    putSetting(key, money ? money.value : raw);
  }

  function saveRate() {
    const raw = $('feeRate').value.trim();
    const percent = Number(raw);
    if (raw === '' || !Number.isFinite(percent) || percent < 0 || percent > 30) {
      return ui.toast('Tỷ lệ phải trong khoảng 0–30%, VD: 5 hoặc 1.25.', 'warn');
    }
    putSetting('platform_fee_rate', String(tidy(percent / 100)));
  }

  // Công tắc đổi ngay khi lưu xong (không đợi tải lại cả trang tài chính); khoá trong lúc đang lưu để khỏi bấm đúp
  async function toggleFee() {
    const sw = $('feeSwitch');
    if (sw && sw.disabled) return;
    const enable = !(financial && financial.feeEnabled !== false);
    if (sw) sw.disabled = true;
    const ok = await putSetting('fee_enabled', String(enable), enable ? 'Đã bật thu phí sàn.' : 'Đã tắt thu phí — miễn phí sàn.');
    if (sw) sw.disabled = false;
    if (ok) {
      if (financial) financial.feeEnabled = enable;
      showFeeStatus(enable);
    }
  }

  async function putSetting(key, value, successMessage) {
    try {
      await http.put(`/admin/settings/${key}`, { value });
      ui.toast(successMessage || 'Đã cập nhật cài đặt.', 'ok');
      // Ngưỡng đăng bài hiện ở mục Ví (huy hiệu "Đủ điều kiện"), cài đặt hiện ở mục Cài đặt
      PU.router.invalidate('settings', 'wallets');
      load();
      return true;
    } catch (e) {
      ui.toast(e.message, 'error');
      return false;
    }
  }

  return {
    load, loadTiers, openTier, saveTier, disableTier, saveSetting, saveRate, toggleFee, calcFee, onCalcInput,
    moneySetting
  };
})();

PU.financial = PU.modules.financial;
