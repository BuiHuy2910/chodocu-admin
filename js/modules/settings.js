/* =============================================================================
   Module: Cài đặt hệ thống + thông tin kết nối (1 request duy nhất tới /admin/settings)
   - Gom cấu hình thành nhóm theo chức năng (Phí sàn, Đăng bài & ví, Đơn hàng…)
   - Mỗi loại giá trị có ô nhập riêng: công tắc (true/false), tiền (50.000đ), phần trăm, số nguyên + đơn vị
   - Nút Lưu chỉ sáng khi giá trị đổi; Enter = lưu, Esc = hoàn tác; công tắc lưu ngay khi gạt
   - Tải lại danh sách không làm mất giá trị admin đang gõ dở ở các dòng khác
   ============================================================================= */
window.PU = window.PU || {};
PU.modules = PU.modules || {};

PU.modules.settings = (function () {
  const http = PU.http;
  const ui = PU.ui;
  const cfg = PU.config;
  const esc = ui.esc;
  const $ = id => document.getElementById(id);
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  const inputIdOf = key => `setting-${key}`;
  const rowIdOf = key => `setting-row-${key}`;

  // Tỷ lệ phí cơ bản backend lưu dạng 0.05 (= 5%); trang Tài chính cũng giới hạn 0–30%
  const MAX_FEE_PERCENT = 30;
  const tidy = n => Number(n.toPrecision(12));

  // Thứ tự hiển thị của các nhóm
  const GROUPS = [
    { id: 'fee',     icon: 'payments',     title: 'Phí sàn',        sub: 'Phí người bán trả cho sàn khi đơn hoàn tất',
      link: { section: 'financial', text: 'Mô phỏng ở trang Tài chính' } },
    { id: 'post',    icon: 'edit_note',    title: 'Đăng bài & ví',  sub: 'Điều kiện để người bán đăng tin' },
    { id: 'order',   icon: 'receipt_long', title: 'Đơn hàng',       sub: 'Quy tắc xử lý đơn tự động' },
    { id: 'general', icon: 'tune',         title: 'Chung',          sub: 'Thông tin ứng dụng' },
    { id: 'other',   icon: 'more_horiz',   title: 'Khác',           sub: 'Cấu hình chưa được phân loại' }
  ];

  // type: bool (công tắc) · money (VNĐ) · percent (nhập % → lưu 0.05) · int (số nguyên + đơn vị) · text.
  // Thứ tự khai báo = thứ tự hiển thị trong nhóm. Khoá gốc vẫn hiện nhỏ bên dưới để đối chiếu với DB.
  const META = {
    fee_enabled:                { group: 'fee',     type: 'bool',    label: 'Thu phí sàn',
                                  hint: 'Tắt = miễn phí sàn cho đơn tạo mới (đơn đã tạo giữ phí đã chốt).' },
    platform_fee_rate:          { group: 'fee',     type: 'percent', label: 'Tỷ lệ phí cơ bản',
                                  hint: `Dùng khi đơn không khớp bậc phí nào. Tối đa ${MAX_FEE_PERCENT}%.` },
    min_platform_fee:           { group: 'fee',     type: 'money',   label: 'Phí tối thiểu' },
    max_platform_fee:           { group: 'fee',     type: 'money',   label: 'Phí tối đa', hint: '0 = không giới hạn.' },
    fee_round_step:             { group: 'fee',     type: 'money',   label: 'Bước làm tròn phí', hint: '0 = không làm tròn.' },
    min_wallet_balance_to_post: { group: 'post',    type: 'money',   label: 'Số dư tối thiểu để đăng bài bán',
                                  hint: '0 = tắt. Tin tặng miễn phí và nhân sự được miễn.' },
    post_require_approval:      { group: 'post',    type: 'bool',    label: 'Bài đăng phải chờ duyệt' },
    max_images_per_post:        { group: 'post',    type: 'int',     unit: 'ảnh', label: 'Số ảnh tối đa mỗi bài đăng' },
    order_auto_cancel_hours:    { group: 'order',   type: 'int',     unit: 'giờ', label: 'Tự huỷ đơn chờ người bán sau',
                                  hint: '0 = tắt. Đơn ở trạng thái chờ quá số giờ này sẽ tự huỷ.' },
    app_name:                   { group: 'general', type: 'text',    label: 'Tên ứng dụng', hint: 'Tên hiển thị của ứng dụng.' }
  };
  const META_ORDER = Object.keys(META);
  const UNITS = { money: 'đ', percent: '%' };

  // Khoá đã bỏ khỏi backend khi chuyển sang mô hình người bán chịu 100% phí và ví không rút ra được.
  // Ẩn đi nếu DB chưa chạy migration xoá dòng, để admin không sửa nhầm cấu hình không còn tác dụng.
  const RETIRED_KEYS = ['fee_payer', 'min_withdraw_amount'];

  let rendered = false;

  // Khoá lạ (backend thêm sau): đoán kiểu từ giá trị hiện có, xếp vào nhóm "Khác"
  function metaOf(s) {
    if (has(META, s.key)) return META[s.key];
    const isBool = /^(true|false)$/i.test(String(s.value).trim());
    return { group: 'other', type: isBool ? 'bool' : 'text', label: '' };
  }

  /* ------------------------------ GIÁ TRỊ ↔ Ô NHẬP ----------------------------- */
  // Giá trị server → chữ trong ô nhập (50000 → "50.000", 0.2 → "20")
  function displayValue(type, value) {
    if (value === null || value === undefined || String(value).trim() === '') return '';
    const n = Number(value);
    if (type === 'money') return Number.isFinite(n) ? ui.fmtNum(n) : String(value);
    if (type === 'percent') return Number.isFinite(n) ? String(tidy(n * 100)) : String(value);
    return String(value);
  }

  // Chữ admin gõ → giá trị gửi server, hoặc { error }
  function parseInput(key, type, raw) {
    if (raw === '') return { error: 'Giá trị không được để trống.' };
    if (type === 'money') {
      // "50.000" / "50k" → "50000" (BigDecimal đọc "50.000" thành 50đ nên không được gửi nguyên chữ gõ)
      const known = PU.financial.moneySetting(key, raw);
      if (known) return known;
      const m = ui.readMoney(raw);
      return m.error ? m : { value: String(m.value) };
    }
    if (type === 'percent') {
      if (!/^\d+([.,]\d+)?%?$/.test(raw)) return { error: `Tỷ lệ phải trong khoảng 0–${MAX_FEE_PERCENT}%, VD: 5 hoặc 1.25.` };
      const percent = Number(raw.replace('%', '').replace(',', '.'));
      if (percent > MAX_FEE_PERCENT) return { error: `Tỷ lệ phải trong khoảng 0–${MAX_FEE_PERCENT}%, VD: 5 hoặc 1.25.` };
      return { value: String(tidy(percent / 100)) };
    }
    if (type === 'int') {
      return /^\d+$/.test(raw) ? { value: String(Number(raw)) } : { error: 'Nhập số nguyên không âm, VD: 5.' };
    }
    return { value: raw };
  }

  /* ---------------------------------- DỰNG HTML ------------------------------- */
  function controlHtml(s, meta) {
    const id = esc(inputIdOf(s.key));
    if (meta.type === 'bool') {
      const on = String(s.value).trim().toLowerCase() === 'true';
      return `
        <button id="${id}" type="button" class="pu-switch${on ? ' is-on' : ''}" role="switch" aria-checked="${on}"
                aria-labelledby="${id}-label" onclick="PU.settings.toggle(this)"><span class="pu-switch__knob"></span></button>
        <span class="pu-switch__text">${on ? 'Bật' : 'Tắt'}</span>`;
    }
    const unit = meta.unit || UNITS[meta.type] || '';
    const mode = meta.type === 'percent' ? 'decimal' : (meta.type === 'text' ? 'text' : 'numeric');
    return `
      <div class="pu-affix${meta.type === 'text' ? ' pu-affix--text' : ''}">
        <input id="${id}" class="pu-input" inputmode="${mode}" autocomplete="off" value="${esc(displayValue(meta.type, s.value))}"
               oninput="PU.settings.onEdit(this)" onkeydown="PU.settings.onKey(event, this)" />
        ${unit ? `<span class="pu-affix__unit">${esc(unit)}</span>` : ''}
      </div>
      <button type="button" class="pu-btn pu-btn--primary pu-btn--sm" data-act="save" disabled
              onclick="PU.settings.save(this.closest('.pu-setting').dataset.key)">Lưu</button>`;
  }

  function settingRow(s, groupTitle) {
    const meta = metaOf(s);
    const name = meta.label || s.key;
    const hint = meta.hint || s.description || '';
    const initial = meta.type === 'bool' ? '' : displayValue(meta.type, s.value);
    const id = esc(inputIdOf(s.key));

    const nameHtml = meta.type === 'bool'
      ? `<span id="${id}-label" class="pu-setting__name">${esc(name)}</span>`
      : `<label class="pu-setting__name" for="${id}">${esc(name)}</label>`;

    // Dòng phụ: khoá DB (nếu đã có tên dễ đọc) + lần sửa gần nhất (chỉ hiện khi đã từng sửa)
    const metaParts = [];
    if (meta.label) metaParts.push(`<span class="pu-setting__key">${esc(s.key)}</span>`);
    if (s.updatedAt) metaParts.push(`Cập nhật ${esc(ui.fmtDate(s.updatedAt))} · ${esc(s.updatedBy || 'Hệ thống')}`);

    return `
      <div id="${esc(rowIdOf(s.key))}" class="pu-setting" data-key="${esc(s.key)}" data-type="${meta.type}"
           data-label="${esc(name)}" data-initial="${esc(initial)}" data-search="${esc(ui.normalize(`${name} ${s.key} ${hint} ${groupTitle}`))}">
        <div class="pu-setting__main">
          ${nameHtml}
          ${hint ? `<div class="pu-setting__desc">${esc(hint)}</div>` : ''}
          ${metaParts.length ? `<div class="pu-setting__meta">${metaParts.join(' · ')}</div>` : ''}
        </div>
        <div class="pu-setting__ctrl">${controlHtml(s, meta)}</div>
      </div>`;
  }

  function groupHtml(group, items) {
    const link = group.link
      ? `<button type="button" class="pu-btn pu-btn--ghost pu-btn--sm pu-sgroup__link" onclick="PU.router.go('${group.link.section}')">
           ${esc(group.link.text)} <span class="material-symbols-outlined">arrow_forward</span></button>`
      : '';
    return `
      <section class="pu-sgroup">
        <div class="pu-sgroup__head">
          <span class="material-symbols-outlined pu-sgroup__icon">${group.icon}</span>
          <div>
            <div class="pu-sgroup__title">${esc(group.title)}</div>
            <div class="pu-sgroup__sub">${esc(group.sub)}</div>
          </div>
          ${link}
        </div>
        <div class="pu-sgrid">${items.map(s => settingRow(s, group.title)).join('')}</div>
      </section>`;
  }

  /* ---------------------------------- HIỂN THỊ -------------------------------- */
  // Giữ lại những ô admin đang gõ dở: tải lại (sau khi lưu dòng khác, quay lại tab…) không được xoá chúng
  function collectDrafts(box) {
    const drafts = {};
    box.querySelectorAll('.pu-setting.is-dirty .pu-input').forEach(field => {
      drafts[field.closest('.pu-setting').dataset.key] = field.value;
    });
    return drafts;
  }

  function restoreDrafts(drafts) {
    Object.keys(drafts).forEach(key => {
      const field = $(inputIdOf(key));
      if (!field) return;
      field.value = drafts[key];
      onEdit(field);
    });
  }

  function renderList(settings) {
    const box = $('settingsList');
    const drafts = collectDrafts(box);
    const active = document.activeElement;
    const activeId = active && box.contains(active) ? active.id : '';

    const visible = (settings || []).filter(s => s && !RETIRED_KEYS.includes(s.key));
    if (!visible.length) {
      box.innerHTML = ui.emptyState('Chưa có cấu hình', '', 'tune');
      return;
    }

    const rank = key => (has(META, key) ? META_ORDER.indexOf(key) : META_ORDER.length);
    const groups = new Map(GROUPS.map(g => [g.id, []]));
    visible.forEach(s => groups.get(metaOf(s).group).push(s));

    box.innerHTML = GROUPS
      .filter(g => groups.get(g.id).length)
      .map(g => groupHtml(g, groups.get(g.id).sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key))))
      .join('');
    rendered = true;

    restoreDrafts(drafts);
    applyFilter();
    if (activeId && $(activeId)) $(activeId).focus();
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
      renderList(cached);
    } else if (!rendered) {
      // Đã có danh sách trên màn hình thì giữ nguyên trong lúc tải lại, tránh nháy và mất ô đang gõ
      setConnectionStatus('pending');
      box.innerHTML = ui.skeleton(3);
    }

    try {
      const settings = (await http.get('/admin/settings')) || [];
      setConnectionStatus('ok');
      renderList(settings);
    } catch (e) {
      setConnectionStatus('err');
      if (!cached && !rendered) box.innerHTML = ui.emptyState('Không tải được cài đặt', e.message, 'error');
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

  /* ----------------------------------- TÌM KIẾM ------------------------------- */
  function applyFilter() {
    const input = $('settingsSearch');
    const raw = input ? input.value.trim() : '';
    const q = ui.normalize(raw);
    const words = q ? q.split(' ') : [];   // khớp đủ mọi từ, không cần liền nhau, không phân biệt dấu

    let shown = 0;
    document.querySelectorAll('#settingsList .pu-setting').forEach(row => {
      const match = words.every(w => row.dataset.search.includes(w));
      row.classList.toggle('is-filtered', !match);
      if (match) shown++;
    });
    document.querySelectorAll('#settingsList .pu-sgroup').forEach(group => {
      group.classList.toggle('is-filtered', !group.querySelector('.pu-setting:not(.is-filtered)'));
    });

    const none = $('settingsNoMatch');
    if (!none) return;
    const empty = !!q && shown === 0 && rendered;
    none.classList.toggle('hidden', !empty);
    none.innerHTML = empty ? ui.emptyState('Không có cấu hình khớp', `Không tìm thấy "${raw}".`, 'search_off') : '';
  }

  const onSearch = ui.debounce(applyFilter, 120);

  /* ------------------------------------ SỬA / LƯU ----------------------------- */
  // Bật / tắt nút Lưu và viền nổi bật theo việc giá trị có khác bản đã lưu hay không
  function onEdit(field) {
    const row = field.closest('.pu-setting');
    if (!row) return;
    const dirty = field.value.trim() !== row.dataset.initial;
    row.classList.toggle('is-dirty', dirty);
    const btn = row.querySelector('[data-act="save"]');
    if (btn) btn.disabled = !dirty;
  }

  function onKey(event, field) {
    if (event.isComposing) return;   // đang gõ dấu tiếng Việt (IME), Enter chỉ chốt chữ
    const row = field.closest('.pu-setting');
    if (event.key === 'Enter') {
      event.preventDefault();
      save(row.dataset.key);
    } else if (event.key === 'Escape') {
      field.value = row.dataset.initial;
      onEdit(field);
    }
  }

  async function put(key, value, label, afterSaved) {
    try {
      await http.put(`/admin/settings/${encodeURIComponent(key)}`, { value });
    } catch (e) {
      ui.toast(e.message, 'error');
      return false;
    }
    ui.toast(`Đã lưu "${label}".`, 'ok');
    if (afterSaved) afterSaved();
    PU.router.invalidate('financial', 'wallets');
    await load();
    return true;
  }

  async function save(key) {
    const row = $(rowIdOf(key));
    const field = $(inputIdOf(key));
    if (!row || !field || !row.classList.contains('is-dirty')) return;

    const parsed = parseInput(key, row.dataset.type, field.value.trim());
    if (parsed.error) {
      field.focus();
      return ui.toast(parsed.error, 'warn');
    }

    const btn = row.querySelector('[data-act="save"]');
    btn.disabled = true;
    const ok = await put(key, parsed.value, row.dataset.label, () => {
      // Coi như đã lưu ngay: bỏ trạng thái "chưa lưu" để lần tải lại sau không khôi phục chữ cũ
      row.dataset.initial = field.value.trim();
      onEdit(field);
    });
    if (!ok) onEdit(field);   // lưu lỗi → cho bấm lưu lại
  }

  function paintSwitch(sw, on) {
    sw.classList.toggle('is-on', on);
    sw.setAttribute('aria-checked', String(on));
    const text = sw.nextElementSibling;
    if (text) text.textContent = on ? 'Bật' : 'Tắt';
  }

  // Công tắc true / false lưu ngay khi gạt; khoá trong lúc đang lưu để khỏi bấm đúp
  async function toggle(sw) {
    if (sw.disabled) return;
    const row = sw.closest('.pu-setting');
    const next = sw.getAttribute('aria-checked') !== 'true';
    sw.disabled = true;
    await put(row.dataset.key, String(next), row.dataset.label, () => paintSwitch(sw, next));
    sw.disabled = false;
  }

  return { load, save, toggle, onEdit, onKey, onSearch };
})();

PU.settings = PU.modules.settings;
