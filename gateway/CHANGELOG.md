# Nhật ký thay đổi (Changelog)

Mọi thay đổi đáng chú ý của **agymodel** đều được ghi nhận tại đây. Định dạng tuân theo
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) và đánh số phiên bản theo
[SemVer](https://semver.org/).

## [1.3.0] - 2026-12-02

### Đã thêm
- **Tab Sử dụng với phân tích theo nhà cung cấp và quota ChatGPT trực tiếp**:
  thẻ nhà cung cấp có thể mở rộng (số yêu cầu, lỗi, tỉ lệ trúng cache, độ trễ/TTFT,
  tổng token, chi tiết từng mô hình), dữ liệu telemetry bền vững theo từng tài khoản
  (`byAccount` tự động bù dữ liệu từ lịch sử gần đây), và endpoint
  `GET`/`POST /api/v1/chatgpt/usage` truy vấn `/backend-api/wham/usage` của ChatGPT
  với bộ nhớ đệm 60 giây, tự làm mới token khi gặp 401, nhãn khung thời gian động
  (5g, 7n, 30n) cùng bộ đếm ngược thời điểm đặt lại.
- **Pool nhiều tài khoản ChatGPT & Codex OAuth**: hỗ trợ gói Free/Plus/Pro qua
  Codex OAuth và nhập từ `~/.codex/auth.json`, xoay vòng theo Fill-First và Round-Robin
  (có sticky window), tự đặt cooldown khi gặp HTTP 429, kèm điều khiển bật/tắt và sắp xếp
  thứ tự ưu tiên tài khoản.
- **`ReplayCache` phía server**: bộ nhớ đệm trong RAM có giới hạn dung lượng, tự hết hạn
  theo TTL và an toàn đa luồng cho thinking signature của Anthropic và tiền tố suy luận
  mã hoá của OpenAI Responses chính thức (không ghi ra đĩa).
- **Trạng thái đồng bộ `settingsChanged` chính xác**: `ApplySync` và `RemoveSync`
  so sánh từng byte trên đĩa trước khi ghi các tệp cấu hình CLI, IDE và desktop hook,
  giúp AgyModel Studio chỉ gợi ý khởi động lại Antigravity khi cài đặt thực sự thay đổi.
- **Tài liệu song ngữ**: cập nhật `README.md` và bổ sung bản tiếng Việt `README.vi.md`
  với ảnh chụp màn hình mới nhất (Sử dụng, Mô hình, Orchestrator & Executor, Swarm) và
  làm rõ Mục 6 trong Điều khoản bổ sung của Antigravity.

### Đã thay đổi
- **Cải tổ trải nghiệm AgyModel Studio**: đồng bộ trực tiếp theo theme gốc của Antigravity
  qua `/preload.js` (tự động đổi Sáng/Tối), bố cục 4 tab gọn gàng (`Models`, `Usage`,
  `Connect`, `More`), thanh trạng thái tinh giản (bỏ banner xanh Ready cố định), tự động
  áp dụng ngay khi gạt công tắc mô hình, hướng dẫn khôi phục khi ngoại tuyến và ẩn bớt
  cài đặt nâng cao trong `<details>` ở mục `Connect`.
- **Gỡ bỏ phụ thuộc OMP**: xoá `sync-omp`, `/api/v1/import/omp` và các tham chiếu OMP
  trên giao diện; cấu hình cũ được tự động chuyển đổi từ `source: "omp"` sang `"manual"`
  mà không làm mất nhà cung cấp, mô hình hay API key.

### Đã sửa
- **Lỗi `HTTP 400 INVALID_THOUGHT_SIGNATURE` khi đổi mô hình**: ngừng phát sinh chữ ký
  tổng hợp của AgyModel trên giao thức Gemini (luôn phát `PlaceholderThoughtSignature` và
  giữ trạng thái replay phía server), chỉ áp dụng cache tiền tố Responses cho endpoint
  chính thức có `encrypted_content` không rỗng, và bổ sung bộ lọc fail-open cho luồng
  Cloud Code / AICode nhằm xử lý các hội thoại cũ.
- **Chẩn đoán lỗi cài đặt dịch vụ nền**: các lỗi từ `systemctl --user` và `launchctl`
  trong quá trình `install` nay hiển thị thông báo rõ ràng kèm hướng xử lý thay vì bỏ qua
  âm thầm.

## [1.2.0] — 2026-12-01

### Đã thêm
- **ChatGPT Subscription (OAuth)** — dùng trực tiếp gói ChatGPT Plus/Pro trong
  Antigravity mà không tốn cước API riêng: `agymodel chatgpt login/status/models/use/logout`
  hoặc nút đăng nhập ChatGPT trong AgyModel Studio. Dùng PKCE S256 + OIDC với kiểm tra
  chặt ID token (iss/aud/azp/nonce/exp, ghim host JWKS, RSA ≥ 2048), kho lưu đa tài khoản
  quyền `0600`, tự động làm mới token và thu hồi token khi đăng xuất.
- **OpenAI Responses API** — chuẩn giao thức gốc thứ ba (`/v1/responses`) hỗ trợ
  streaming, gọi tool, tóm tắt suy luận và replay suy luận mã hoá qua nhiều lượt
  (`--preset openai-responses`).
- **CLI thân thiện với Agent** — các lệnh `add-provider`, `detect-local`, `test-tools`,
  `doctor` đều hỗ trợ `--json` không tương tác; `agymodel agy` khởi chạy phiên CLI tách
  biệt đi qua gateway.
- **Kiểm tra gọi tool (`test-tools`)** — xác minh khả năng gọi hàm trước khi dùng mô hình
  cho vòng lặp agent (hỗ trợ trên CLI, dashboard và sidecar).
- **Tự quét runtime cục bộ (`detect-local`)** — phát hiện 1 bấm các server Ollama /
  LM Studio / vLLM / llama.cpp.
- **Cả hai vị trí Executor + Orchestrator** — đưa mô hình AgyModel vào cả `orchestrators`
  và `executors` kèm bộ lọc `roles` theo từng mô hình.
- AgyModel Studio: bổ sung khu vực tài khoản ChatGPT, theo dõi tiến trình đăng nhập trực
  tiếp, tuỳ chọn Responses API và OAuth; đồng bộ tính năng với dashboard.

### Đã sửa
- **Circuit breaker**: luôn giải phóng lượt thăm dò half-open ở mọi kết quả cuối (lỗi 4xx
  không thể thử lại, client huỷ kết nối) kèm giới hạn thời gian thăm dò 10 phút — tránh
  tình trạng nhà cung cấp bị kẹt ngoài vòng failover.
- **Streaming chuẩn OpenAI**: các sự kiện `{"error":…}` giữa luồng và phần thân lỗi trên
  HTTP 200 nay được báo lỗi rõ ràng thay vì kết thúc im lặng với STOP bị cắt cụt; luồng
  không có chunk hợp lệ nào cũng báo lỗi rõ.
- **Đồng bộ cài đặt**: bổ sung khoá tệp liên tiến trình + mutex khi đồng bộ App 2.0 / IDE /
  CLI để tránh mất dữ liệu khi ghi đồng thời; huỷ thao tác ghi nếu bước sao lưu thất bại.
- **Gia cố ChatGPT OAuth**: đăng nhập không chặn luồng kèm polling trạng thái (khắc phục
  lỗi timeout trên IDE proxy), tự làm mới token và thử lại 1 lần khi upstream trả 401 kèm
  chống làm mới trùng lặp đồng thời, tôn trọng `earliest_refresh_at`, gọi `fsync` trước khi
  đổi tên tệp token và dừng luồng ngay nếu CSPRNG lỗi.
- Tính `prompt_cache_hit_tokens` của DeepSeek vào chỉ số đọc cache.
- Sửa phân tích đường dẫn hành động Gemini cho các Model ID có chứa `models/`
  (ví dụ `accounts/.../models/...` của Fireworks).
- Xử lý chính xác URL endpoint cho các Base URL có hậu tố `/v2`…`/v4`, `/v1beta`, `/openai`.

### Bảo mật
- **Script cài đặt mặc định đóng (fail-closed)**: tự động dừng nếu thiếu hoặc sai lệch
  checksum SHA-256; chỉ bỏ qua khi đặt rõ `AGYMODEL_SKIP_CHECKSUM=1` kèm cảnh báo nổi bật.
  Phiên bản ghim sẽ build đúng từ tag tương ứng; khớp chính xác tên tệp checksum trên Windows.

## [1.0.1] — 2026-11-30

- Bản phát hành công khai đầu tiên: dịch giao thức Anthropic Messages + OpenAI Chat
  Completions, sidecar AgyModel Studio, telemetry qua MCP, chèn danh mục CloudCode và
  mô hình bảo mật chỉ lắng nghe loopback.

[1.3.0]: https://github.com/agymodel/agymodel/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/agymodel/agymodel/compare/v1.0.1...v1.2.0
[1.0.1]: https://github.com/agymodel/agymodel/releases/tag/v1.0.1
