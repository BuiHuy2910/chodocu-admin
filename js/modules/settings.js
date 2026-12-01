/* =============================================================================
   Module: Cài đặt hệ thống + thông tin kết nối (1 request duy nhất tới /admin/settings)
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.settings = (function () {
  const http = PU.http;
  const ui = PU.ui;
  const cfg = PU.config;
  const esc = ui.esc;
  const $ = id => document.getElementById(id);

  const inputIdOf = key => `setting-${key}`;

  // Tên dễ đọc của các khoá hay dùng (khoá gốc vẫn hiện bên dưới để đối chiếu với DB)
  const LABELS = {
    platform_fee_rate: 'Tỷ lệ phí sàn cơ bản (0.05 = 5%)',
    min_platform_fee: 'Phí sàn tối thiểu (VNĐ)',
    max_platform_fee: 'Phí sàn tối đa (VNĐ, 0 = không giới hạn)',
    fee_round_step: 'Bước làm tròn phí sàn (VNĐ, 0 = không làm tròn)',
    fee_enabled: 'Thu phí sàn (true = bật, false = miễn phí)',
    min_wallet_balance_to_post: 'Số dư tối thiểu để đăng bài bán (VNĐ, 0 = tắt)',
    order_auto_cancel_hours: 'Tự huỷ đơn chờ người bán sau (giờ, 0 = tắt)',
    post_require_approval: 'Bài đăng phải chờ duyệt (true / false)'
  };

  const labelOf = key => (Object.prototype.hasOwnProperty.call(LABELS, key) ? LABELS[key] : '');

  // Khoá đã bỏ khỏi backend khi chuyển sang mô hình người bán chịu 100% phí và ví không rút ra được.
  // Ẩn đi nếu DB chưa chạy migration xoá dòng, để admin không sửa nhầm cấu hình không còn tác dụng.
  const RETIRED_KEYS = ['fee_payer', 'min_withdraw_amount'];

  function renderList(box, settings) {
    const visible = (settings || []).filter(s => s && !RETIRED_KEYS.includes(s.key));
    box.innerHTML = visible.length
      ? visible.map(settingRow).join('')
      : ui.emptyState('Chưa có cấu hình', '', 'tune');
  }

  async function load() {
    $('connApi').textContent = cfg.API_BASE.startsWith('/') && typeof location !== 'undefined'
      ? location.origin + cfg.API_BASE
      : cfg.API_BASE;
    $('connSupabase').textContent = cfg.SUPABASE_URL;

    const box = $('settingsList');
    const cached = http.peek('/admin/settings');
    if (cached) {
      setConnectionStatus('ok');
      renderList(box, cached);
    } else {
      setConnectionStatus('pending');
      box.innerHTML = ui.skeleton(3);
    }

    try {
      const settings = (await http.get('/admin/settings')) || [];
      setConnectionStatus('ok');
      renderList(box, settings);
    } catch (e) {
      setConnectionStatus('err');
      if (!cached) box.innerHTML = ui.emptyState('Không tải được cài đặt', e.message, 'error');
    }
  }

  function setConnectionStatus(mode) {
    const status = $('connStatus');
    if (!status) return;
    if (mode === 'pending') {
      status.textContent = 'Đang kiểm tra…';
      status.className = 't-body';
    } else if (mode === 'ok') {
      status.textContent = 'Kết nối OK';
      status.className = 't-body strong text-ok';
    } else {
      status.textContent = 'Không kết nối được';
      status.className = 't-body strong text-danger';
    }
  }

  function settingRow(s) {
    const label = labelOf(s.key);
    return `
      <div class="pu-setting">
        <div class="pu-setting__main">
          ${label ? `<div class="pu-setting__name">${esc(label)}</div>` : ''}
          <div class="pu-setting__key">${esc(s.key)}</div>
          <div class="pu-setting__desc">${esc(s.description || '')}</div>
          <div class="pu-setting__meta">Cập nhật: ${esc(ui.fmtDate(s.updatedAt))} · bởi ${esc(s.updatedBy || 'Hệ thống')}</div>
        </div>
        <div class="pu-setting__ctrl">
          <input id="${esc(inputIdOf(s.key))}" class="pu-input" value="${esc(s.value)}" />
          <button class="pu-btn pu-btn--primary pu-btn--sm" data-key="${esc(s.key)}" onclick="PU.settings.save(this.dataset.key)">Lưu</button>
        </div>
      </div>`;
  }

  async function save(key) {
    const field = $(inputIdOf(key));
    let value = field.value.trim();
    if (value === '') return ui.toast('Giá trị không được để trống.', 'warn');
    // Cài đặt tiền (phí tối thiểu / tối đa, bước làm tròn, số dư đăng bài): "50.000" / "50k" → "50000"
    const money = PU.financial.moneySetting(key, value);
    if (money && money.error) {
      field.focus();
      return ui.toast(money.error, 'warn');
    }
    if (money) value = money.value;
    try {
      await http.put(`/admin/settings/${encodeURIComponent(key)}`, { value });
      ui.toast(`Đã lưu cấu hình "${labelOf(key) || key}".`, 'ok');
      PU.router.invalidate('financial', 'wallets');
      load();
    } catch (e) {
      ui.toast(e.message, 'error');
    }
  }

  return { load, save };
})();

PU.settings = PU.modules.settings;
