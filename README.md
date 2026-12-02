# Chợ Đồ Cũ Admin — v3.1

Trang quản trị (static, không cần build) cho **Chợ Đồ Cũ** — chợ mua bán đồ cũ cho mọi người, "Cũ người mới ta".
Dùng **REST API của backend Spring Boot** (`/api/**`).

## Chạy

```powershell
# 1. Bật backend
cd ..\chodocu-backend
.\mvnw.cmd spring-boot:run

# 2. Mở trang admin (sau khi sửa code trong css/ hoặc js/, chạy lệnh gộp bundle):
node scripts/build.js
start index.html
# hoặc serve tĩnh (khuyến nghị khi dev):
python -m http.server 5500
# -> http://localhost:5500
```

Tài khoản mẫu (có sẵn sau khi chạy `seed_data.sql`). Màn đăng nhập không hiển thị
các tài khoản này, nhập tay email + mật khẩu:

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Admin | `admin@chodocu.edu.vn` | `admin123` |
| Moderator | `mod@passuni.vn` | `password123` |

Muốn có thêm Moderator: đăng nhập Admin → **Người dùng** → ô "Đổi vai trò".

## Cấu trúc thư mục

```
chodocu-admin/
├── index.html                 # Khung trang: đăng nhập, sidebar, các section, hộp thoại, lightbox
├── README.md
├── assets/brand/              # Logo, favicon (sinh từ chodocu-frontend/docs/brand/make_logo.py)
├── css/
│   └── admin.css              # Design system thuần CSS (tokens + components + responsive)
└── js/
    ├── config.js              # API_BASE, Supabase URL, khoá localStorage, chu kỳ làm mới
    ├── app.js                 # Khởi động: gắn sự kiện chung (form đăng nhập, Esc…), khôi phục phiên
    ├── core/
    │   ├── http.js            # fetch: gắn Bearer token, bóc ApiResponse{data}, chuẩn hoá lỗi, 401 → đăng xuất
    │   ├── ui.js              # định dạng / đọc số tiền, badge, ảnh/avatar, toast, modal, sao chép,
    │   │                      #   formDialog (hộp thoại nhập → xác nhận → gửi dùng cho mọi thao tác tiền)
    │   ├── product.js         # đọc thông tin tin đăng (ảnh, danh mục, khu vực: phường / xã + tỉnh / thành, người bán, thời gian chờ…)
    │   ├── lightbox.js        # xem ảnh cỡ lớn (← → Esc)
    │   ├── auth.js            # đăng nhập / đăng xuất / khôi phục phiên (GET /auth/me), ẩn mục theo vai trò
    │   └── router.js          # chuyển section + gọi hàm load() của module
    └── modules/
        ├── dashboard.js       # KPI + 2 biểu đồ Chart.js (theo danh mục, theo tỉnh / thành)
        ├── pending.js         # Duyệt bài: trạng thái, tải dữ liệu, duyệt / từ chối / hàng loạt, phím tắt
        ├── pending-view.js    # Duyệt bài: chỉ dựng HTML (hàng chờ, cột chi tiết, thẻ người bán…)
        ├── pending-checks.js  # Duyệt bài: kiểm tra tự động (thiếu ảnh, giá lạ, SĐT trong mô tả, tin trùng…)
        ├── products.js        # bảng sản phẩm, chi tiết + lịch sử, ẩn / hiện lại, nhật ký duyệt
        ├── orders.js          # đơn hàng: can thiệp trạng thái (giữ / thu / trả lại phí sàn), miễn phí sàn
        ├── wallets.js         # ví trả trước của người dùng, nạp / trừ tiền thủ công, ví doanh thu sàn, đối soát
        ├── deposits.js        # duyệt / từ chối lệnh nạp VietQR
        ├── financial.js       # phí sàn (người bán trả), bậc phí, thử tính phí, số dư tối thiểu để đăng bài, giao dịch
        ├── users.js           # danh sách người dùng (kèm khu vực), khoá / mở khoá tài khoản, đổi vai trò
        ├── reports.js         # xử lý báo cáo vi phạm
        └── settings.js        # platform_settings: gom nhóm, ô nhập theo kiểu (công tắc / tiền / % / số + đơn vị), tìm kiếm, Lưu chỉ sáng khi có thay đổi, ẩn khoá đã bỏ
```

## Quy ước code

- Không dùng bundler, không ES module → nạp bằng `<script>` cổ điển để mở được `file://`.
  Thứ tự nạp nằm cuối `index.html`: `config` → `core/*` → `modules/*` → `app.js`.
- Mọi thứ nằm trong namespace `window.PU`. Mỗi module tự đăng ký
  `PU.modules.<tên>` rồi gắn alias ở cuối file: `PU.<tên> = PU.modules.<tên>;`
  để HTML gọi ngắn gọn `onclick="PU.pending.approve()"`.
- Dữ liệu người dùng luôn đi qua `PU.ui.esc()` trước khi đưa vào `innerHTML`.
- **Không dùng ảnh mẫu / ảnh stock / ảnh AI.** Ảnh sản phẩm thiếu hoặc lỗi → biểu tượng
  `image_not_supported`; avatar thiếu hoặc lỗi → chữ cái viết tắt của tên (`PU.ui.avatar`).
- Giao diện dùng class trong `css/admin.css` (BEM `pu-khoi__phan--bien-the`, trạng thái `is-…`),
  không viết `style="…"` trong HTML.
- **Không dùng `@apply` của Tailwind trong `<style>`** (Tailwind Play CDN bỏ qua,
  component sẽ mất style). Toàn bộ component nằm trong `css/admin.css`.

## Đổi endpoint backend

`js/config.js`:

```js
API_BASE: 'http://localhost:8080/api'
// Máy khác trong LAN: 'http://192.168.1.10:8080/api'
```

## Phân quyền ADMIN / MODERATOR

Cả hai vai trò đăng nhập được (`/api/admin/**` cho phép ADMIN và MODERATOR).
Phần tử HTML có thuộc tính `data-admin-only` bị ẩn với Moderator (`auth.js`), và
`router.js` không cho mở các section đó.

| Mục | Admin | Moderator |
|---|---|---|
| Tổng quan | ✔ (kèm phí sàn + doanh thu ví sàn) | ✔ (không có ô tiền) |
| Duyệt bài đăng, Sản phẩm, Báo cáo vi phạm | ✔ | ✔ (không có nút **Xoá tin**) |
| Đơn hàng | ✔ | ẩn |
| Ví người dùng, Nạp tiền VietQR | ✔ | ẩn |
| Tài chính & phí sàn | ✔ | ẩn |
| Người dùng | ✔ | ẩn |
| Cài đặt | ✔ | ẩn |

> Ẩn trên giao diện chỉ để gọn màn hình. Quyền thật do backend quyết định:
> mọi API của các mục "ẩn" ở trên và `DELETE /admin/products/{id}` đều gắn
> `@PreAuthorize(ADMIN_ONLY)` trong `AdminController`, Moderator gọi sẽ nhận lỗi 403.

## Ngày giờ

Backend lưu giờ UTC. API trả hai dạng: `createdAt` dễ đọc (đã đổi sang giờ Việt Nam,
ví dụ `16/11/2026 21:03`) và `createdAtIso` chuẩn ISO có `Z` (ví dụ `2026-11-16T14:03:15Z`).
`PU.ui.parseDate()` đọc được cả hai; trang ưu tiên `createdAtIso` để tính "chờ bao lâu".

## Khu vực (Tỉnh / Thành phố → Phường / Xã)

Tin đăng, người dùng và ví mang khu vực hai cấp theo đơn vị hành chính từ 1/7/2025 (không còn cấp quận / huyện):
`provinceName` (VD `Hà Nội`, `TP. Hồ Chí Minh`) và `wardName` (VD `Phường Ba Đình`, `Xã Ba Vì`).
`PU.product.location(x)` ghép thành `Phường Ba Đình, Hà Nội`; dữ liệu cũ chưa có phường / xã thì chỉ hiện
tỉnh / thành, chưa có gì thì hiện `—`.

- **Duyệt bài đăng**: hàng chờ hiện khu vực của tin, chi tiết có ô **Khu vực**; bộ lọc **Tất cả tỉnh / thành**
  gửi `province` (tên tỉnh), danh sách lựa chọn lấy từ mảng `provinces` trong phản hồi `pending-queue`.
- **Sản phẩm**: ô **Khu vực** trong chi tiết tin. **Điểm hẹn giao dịch** là văn bản tự do, không bắt buộc
  (để trống hiện `—`).
- **Người dùng**: cột **Khu vực**. **Ví người dùng**: khu vực hiện dưới nhãn vai trò và trong hộp chi tiết ví.
- **Tổng quan**: biểu đồ **Phân bố theo tỉnh / thành** (`productsByProvince`) vẽ cột ngang cho 10 nơi nhiều tin nhất,
  phần còn lại gộp vào cột **Khác**.

## Duyệt bài đăng

- **Hàng chờ** (trái): tin đăng trước được duyệt trước. Có tìm kiếm (không phân biệt dấu),
  lọc danh mục / tỉnh thành, sắp xếp (cũ nhất, cần chú ý trước, mới nhất, theo giá),
  nút Tải lại và tuỳ chọn **Tự làm mới** mỗi 60 giây.
- **Chi tiết** (phải): ảnh (bấm để phóng to), giá, kết quả **kiểm tra tự động**, thông tin tin,
  mô tả, thẻ người bán (số tin đã duyệt / bị từ chối / đang chờ) và lịch sử kiểm duyệt.
  Màn hình ≤ 1100px: cột chi tiết thành ngăn kéo trượt từ phải.
- **Duyệt / Từ chối / Bỏ qua**: tin rời hàng chờ ngay (cập nhật lạc quan); nếu API lỗi,
  tin được trả lại chỗ cũ và báo lỗi. Bỏ qua = đẩy tin xuống cuối hàng chờ.
- **Từ chối**: chọn nhanh 7 lý do thường gặp hoặc tự nhập (tối đa 255 ký tự).
- **Hàng loạt**: tick nhiều tin (hoặc "Chọn tất cả") → Duyệt / Từ chối cùng lúc (tối đa 100 tin).
- Kiểm tra tự động chỉ để tham khảo, người duyệt vẫn quyết định.

### Phím tắt (khi đang ở mục Duyệt bài, không gõ chữ, không mở hộp thoại)

| Phím | Tác dụng |
|---|---|
| `A` | Duyệt tin đang xem |
| `R` | Từ chối tin đang xem (mở hộp lý do) |
| `S` | Bỏ qua, xem tin sau |
| `J` / `↓` | Tin sau |
| `K` / `↑` | Tin trước |
| `X` | Tick / bỏ tick tin đang xem (cho thao tác hàng loạt) |
| `Ctrl` + `Enter` | Gửi lý do từ chối (trong hộp lý do) |
| `Esc` | Đóng lightbox → hộp thoại trên cùng (mỗi lần một hộp) → ngăn kéo chi tiết |
| `←` / `→` | Ảnh trước / sau (trong lightbox) |

## Ví & tiền (chỉ Admin)

**Mô hình**: người mua trả tiền hàng **trực tiếp** cho người bán (tiền mặt / chuyển khoản giữa hai bên),
sàn **không giữ tiền hộ** giữa người mua và người bán. Ví là số dư **trả trước**:

- Tiền vào ví: nạp VietQR (admin duyệt) và admin cộng tiền. Tiền ra khỏi ví: phí sàn và admin trừ tiền.
  Số dư không rút ra ngân hàng được.
- Đăng bài bán cần số dư khả dụng ≥ `min_wallet_balance_to_post` (mặc định 50.000đ; Admin / Moderator
  và tin tặng miễn phí được miễn). Đổi ngưỡng ở mục **Tài chính & phí sàn**.
- **Người bán chịu 100% phí sàn**, phí chốt lúc tạo đơn: **giữ** từ ví người bán khi chấp nhận đơn
  (`FEE_HOLD`), **trừ hẳn** và cộng vào ví doanh thu sàn khi đơn hoàn tất (`PLATFORM_FEE`),
  **trả lại** nếu đơn bị huỷ / từ chối (`FEE_RELEASE`). Người mua trả đúng giá, không trả thêm gì cho sàn.

Mọi thao tác tiền mở cùng một kiểu hộp thoại: **nhập → xem lại tác động → xác nhận**.
Lỗi từ backend hiện ngay trong hộp (không đóng hộp, giữ nguyên dữ liệu đã gõ); đang gửi thì khoá nút.
Trong hộp: `Enter` (ô một dòng) hoặc `Ctrl` + `Enter` (ô nhiều dòng) = bấm nút chính.

- **Ví người dùng**: số dư khả dụng / phí sàn đang giữ của từng người, điều kiện đăng bài bán, lịch sử biến động
  (Nạp tiền VietQR, Giữ phí sàn, Trả lại phí sàn, Phí sàn, Admin cộng tiền, Admin trừ tiền; loại khác hiện nhãn
  backend trả về). Mở nhanh bằng cách bấm tên người dùng ở mục Đơn hàng / Nạp tiền, hoặc nút ví ở mục Người dùng.
- **Nạp / trừ tiền thủ công**: 1.000đ – 50.000.000đ, lý do bắt buộc (5–300 ký tự, gửi kèm thông báo
  cho người dùng), không trừ quá số dư khả dụng. Mỗi lần xác nhận gửi kèm `requestId`: bấm lại sau
  lỗi mạng dùng lại đúng mã cũ nên backend không ghi 2 lần.
- **Nạp tiền VietQR**: đối chiếu sao kê → **Duyệt** và nhập số tiền thực nhận (mặc định bằng số yêu cầu),
  hoặc **Từ chối** kèm lý do. Lệnh quá hạn / đã từ chối vẫn duyệt lại được nếu tiền về muộn;
  lệnh đã duyệt không cộng lần 2.
- **Đơn hàng**: chỉ hiện nút hợp lệ với trạng thái hiện tại (theo `ADMIN_TRANSITIONS` ở backend):
  đơn chờ → chấp nhận / từ chối thay người bán hoặc huỷ; đơn đã chấp nhận → hoàn tất / tranh chấp / huỷ;
  đơn tranh chấp → tiếp tục giao dịch / hoàn tất / huỷ. Backend còn cho từ chối đơn đã chấp nhận / tranh chấp,
  tác động giống huỷ nên giao diện chỉ có nút Huỷ ở hai trạng thái đó.
  Hộp xác nhận mô tả trước tác động lên phí sàn ở ví người bán: giữ phí khi chấp nhận thay người bán,
  thu phí từ khoản đã giữ khi hoàn tất (đơn chưa giữ phí thì trừ thẳng số dư khả dụng), **Miễn phí sàn**
  (trả lại phí đã giữ), trả lại phí khi huỷ / từ chối. Tiền hàng không đi qua sàn nên không có thao tác
  hoàn tiền đơn; cần bù phí cho người bán thì dùng **Cộng tiền** ở mục Ví (lý do bắt buộc).
- **Ví doanh thu sàn**: phí sàn thực thu (trừ từ ví người bán khi đơn hoàn tất) và sổ thu phí.
  Khác ô "Phí sàn theo sổ đơn" ở Tổng quan / Tài chính: sổ đơn ghi cả phí của đơn cũ chưa từng thu qua ví.
- **Tài chính & phí sàn**: tỷ lệ cơ bản, phí tối thiểu / tối đa, bước làm tròn, bật / tắt thu phí, bậc phí,
  số dư tối thiểu để đăng bài bán. Ô mô phỏng và **Thử với giá khác** (`GET /admin/fee/preview`) hiện
  người mua trả bao nhiêu (= giá đơn) và ví người bán bị trừ bao nhiêu (= phí sàn).
  Ô tiền (ở đây, trong hộp bậc phí và các khoá tiền ở mục **Cài đặt**) nhận `50.000`, `50,000`, `50000`, `50k`
  và luôn gửi số nguyên (`50000`): backend đọc chuỗi `"50.000"` thành 50đ nên không bao giờ gửi nguyên chữ.
  Phí tối đa 0 = không giới hạn, bước làm tròn 0 = không làm tròn, số dư đăng bài 0 = tắt.
  Tỷ lệ hiện tới 2 chữ số lẻ (1,25% hiện `1.25%`, không làm tròn thành 1.3%).
- **Đối soát toàn hệ thống**: tổng tiền vào (nạp VietQR + admin cộng) − tổng tiền ra (admin trừ) phải bằng
  Σ số dư khả dụng + Σ phí sàn đang giữ + số dư ví sàn. Lệch thì mục Ví hiện cảnh báo đỏ kèm số liệu.
- Khoá cài đặt `fee_payer` và `min_withdraw_amount` đã bỏ khỏi backend; nếu DB còn dòng cũ, mục **Cài đặt** ẩn đi.

## API đang dùng

| Nhóm | Endpoint |
|---|---|
| Auth | `POST /auth/login`, `GET /auth/me` (khôi phục phiên khi tải lại trang) |
| Thống kê | `GET /admin/stats` (tổng hợp SQL + số báo cáo chờ + tổng phí sàn cho Admin) |
| Hàng chờ duyệt | `GET /admin/products/pending-queue?page=&size=&keyword=&category=&province=&sort=` (gộp tin chờ + thống kê người bán + lịch sử trong 1 request; `province` = tên tỉnh / thành, khớp chính xác) |
| Sản phẩm | `GET /admin/products?page=&size=&status=&keyword=`, `GET /admin/products/{id}`, `DELETE /admin/products/{id}` (chỉ Admin), `PUT /admin/products/{id}/hide?hidden=true\|false` |
| Kiểm duyệt | `PUT /admin/products/{id}/approve`, `PUT /admin/products/{id}/reject` `{reason}` |
| Hàng loạt | `PUT /admin/products/bulk-approve` `{ids}`, `PUT /admin/products/bulk-reject` `{ids, reason}` → `{processed, skipped}` |
| Lịch sử | `GET /admin/products/{id}/logs`, `GET /admin/moderation-logs?page=&size=` |
| Đơn hàng | `GET /admin/orders?page=&size=&status=&keyword=`, `PUT /admin/orders/{id}/status` `{status, note, waiveFee}` |
| Ví người dùng | `GET /admin/wallets?page=&size=&keyword=` (kèm `meta` tổng quan), `GET /admin/wallets/overview`, `GET /admin/wallets/{userId}`, `GET /admin/wallets/{userId}/transactions?page=&size=`, `POST /admin/wallets/{userId}/adjust` `{direction: CREDIT\|DEBIT, amount, reason, requestId}` |
| Ví doanh thu sàn | `GET /admin/platform-wallet`, `GET /admin/platform-wallet/transactions?page=&size=` |
| Nạp tiền | `GET /admin/deposits?page=&size=&status=&keyword=`, `PUT /admin/deposits/{id}/approve` `{amount, note}`, `PUT /admin/deposits/{id}/reject` `{note}` |
| Phí sàn & GD | `GET /admin/financial?page=&size=` (gộp bậc phí + mô phỏng + trang GD), `GET /admin/transactions?page=&size=`, `GET/POST/PUT/DELETE /admin/fee-tiers`, `GET /admin/fee/preview?amount=` (ô "Thử với giá khác") |
| Cài đặt | `GET /admin/settings`, `PUT /admin/settings/{key}` `{value}` (mục Tài chính dùng `platform_fee_rate`, `min_platform_fee`, `max_platform_fee`, `fee_round_step`, `fee_enabled`, `min_wallet_balance_to_post`) |
| Người dùng | `GET /admin/users?page=&size=&role=&keyword=`, `PUT /admin/users/{id}/toggle-active`, `PUT /admin/users/{id}/role` `{role}` |
| Báo cáo | `GET /admin/reports?page=&size=&status=&keyword=`, `PUT /admin/reports/{id}/resolve` `{action, note}` |
