# Kiến trúc & Thiết kế Bảo mật

## 1. Luồng xử lý yêu cầu (Request Pipeline)

### A. Gemini Wire Proxy (`/v1beta/*`, `/v1/*`, `/models/*`)

1. **Tiếp nhận (`internal/server/proxy.go`)**: đọc thân yêu cầu có giới hạn dung lượng (tối đa 32 MB cho payload đa phương thức). Endpoint `:countTokens` được ước lượng cục bộ mà không gọi tới nhà cung cấp upstream.
2. **Giới hạn an toàn (`internal/router/breaker.go`)**:
   - Áp dụng giới hạn tần suất trượt 60 giây (`MaxRequestsPerMinute`) và giới hạn số yêu cầu đồng thời (`MaxConcurrent`).
3. **Bộ định tuyến thông minh (`internal/router/router.go`)**:
   - **Lọc tác vụ nền (Background Guard)**: phát hiện các yêu cầu tiện ích không tương tác (không có tool/media, kích thước prompt nhỏ, ví dụ tạo tiêu đề hoặc tóm tắt `/compact`) và định tuyến tới `BackgroundModel` ở mức effort `minimal`.
   - **Tra cứu trực tiếp**: phân giải `provider/model`, `alias` hoặc `id` (bao gồm cả hậu tố tuỳ chọn `@effort`).
   - **Định tuyến phân tầng**: ánh xạ các bí danh tầng (`flash`, `flash_lite`, `pro`, `agymodel-fast`, `agymodel-pro`) và tiền tố `gemini-*`.
   - **Chuyển hướng đa phương thức**: tự động nâng cấp các đích chỉ hỗ trợ văn bản sang `MultimodalModel` khi yêu cầu có chứa hình ảnh hoặc video.
   - **Dự phòng & Half-Open Breaker**: sắp xếp các đích dự phòng theo ưu tiên breaker đang đóng hoặc một khe thăm dò half-open duy nhất.
4. **Dịch giao thức (`internal/protocol/`)**:
   - **Anthropic Messages** (`translate_req.go`, `translate_resp.go`, `sanitize.go`):
     - Chuẩn hoá JSON Schema từ `parameters` hoặc `parametersJsonSchema` (bao gồm các từ khoá số nguyên được mã hoá dạng chuỗi của Gemini như `minItems`/`maxLength`), loại bỏ `$schema` và đảm bảo `type: "object"` ở cấp cao nhất.
     - Gộp các lượt liền kề cùng vai trò, đưa `FunctionResponse` về `role: "user"`, sắp xếp khối `thinking` trước `tool_use`, giới hạn `temperature` trong đoạn `[0, 1]` và đảm bảo `budget_tokens < max_tokens`.
     - Chạy `sanitizeToolPairs` và `neutralizeDegradedToolCalls` để xoá/sửa lịch sử gọi tool bị mồ côi do nén ngữ cảnh.
     - Đặt các điểm dừng cache `ephemeral` dạng trượt trong giới hạn 4 điểm dừng của Anthropic.
   - **OpenAI Chat Completions** (`openai.go`):
     - Dịch cả yêu cầu đơn lẻ lẫn streaming `/v1/chat/completions`, `reasoning_effort`, đảm bảo ghép cặp tool-call/result (`sanitizeOpenAIMessages`), giữ ghi chú rõ ràng cho media/tệp không phải ảnh, đọc cả `prompt_tokens_details.cached_tokens` lẫn `prompt_cache_hit_tokens` của DeepSeek và xuất các tool call streaming theo đúng thứ tự index.
   - **OpenAI Responses API & ChatGPT Subscription OAuth** (`responses.go`, `replay_cache.go`, `internal/auth/siwc.go`):
     - Dịch yêu cầu đơn lẻ và streaming `/v1/responses` với `instructions`, các mục `input`, `reasoning.effort`, `prompt_cache_key` và dữ liệu replay suy luận mã hoá được lưu phía server trong `ReplayCache` (chỉ phát `PlaceholderThoughtSignature` trên giao thức Gemini — xem Mục 4).
     - Với `chatgpt-oauth` (`auth.openai.com` PKCE + xác minh OIDC/JWKS), đưa system prompt vào thông điệp `developer` mở đầu, bỏ qua trường `max_output_tokens` không được hỗ trợ và tự động làm mới token với quyền lưu tệp `0600`.

### B. Chặn & bổ sung CloudCode / AICode (`internal/server/cloudcode.go`)

- Chỉ có ba endpoint metadata được bổ sung để Antigravity hiển thị mô hình AgyModel song song với mô hình gốc mà không cần patch binary:
  - `POST /v1internal:fetchAvailableModels` → `InjectAgyModelModelsIntoCatalog` (đặt `recommended: true` và cộng thêm vùng dự trữ đầu ra 40K của Antigravity vào `maxTokens` danh mục)
  - `POST /v1internal:listExperiments` → `InjectOrchestratorRolesIntoExperiments` (đưa mô hình AgyModel vào cả `orchestrators` và `executors`, tuân thủ bộ lọc `roles` của từng mô hình)
  - `GET /v1alpha:fetchConfig` (AICode Mendel) → `InjectOrchestratorRolesIntoAICodeConfig`
- Toàn bộ lưu lượng CloudCode/AICode còn lại — bao gồm mọi prompt gửi tới mô hình Google/Claude/GPT gốc — được chuyển tiếp nguyên vẹn qua `handleUpstreamPassthrough` với header OAuth của chính phiên đó. Với `POST` `:generateContent`, `:streamGenerateContent` và `:countTokens`, `sanitizeCloudCodeRequestBody` chỉ loại bỏ các dấu vết `thoughtSignature` tổng hợp từ phiên bản AgyModel cũ (fail-open; chữ ký gốc của Google và payload không đổi được truyền qua nguyên vẹn từng byte).

### B2. Ba bề mặt tích hợp (`internal/antigravity/`)

Antigravity có ba sản phẩm tách biệt; `ApplySync` kích hoạt tất cả bề mặt phát hiện được, còn `RemoveSync` chỉ hoàn tác đúng phần thuộc sở hữu của agymodel:

| Bề mặt | Cơ chế | Tệp chịu tác động |
|---|---|---|
| **Desktop App 2.0** | Hook biến môi trường shell an toàn chỉ gán `CLOUD_CODE_URL` / `GOOGLE_GEMINI_BASE_URL` / `AICODE_ENDPOINT_URL` khi `ANTIGRAVITY_RESOLVING_ENVIRONMENT=1` và `/healthz` phản hồi; xoá chúng trong terminal con | `env.sh` + khối đánh dấu trong RC login/interactive (`envhook.go`) |
| **CLI (`agy`)** | Các mục `customModelsConfig.customModels` với tên dạng `gemini-api://http://127.0.0.1:<port>/models/<id>` | `~/.gemini/antigravity-cli/settings.json` (`settings.go`) |
| **Antigravity IDE** (trình soạn thảo nền VS Code) | Gộp hai cài đặt người dùng chuẩn vào `settings.json` của IDE: `jetski.cloudCodeUrl` → gateway (danh mục + vai trò executor đi qua cùng cơ chế chèn CloudCode như App 2.0), và `codeiumDev.languageServerEnv` → `GEMINI_API_KEY=agymodel-local` + `GOOGLE_GEMINI_BASE_URL` để client `gemini-api://` của language server gọi tới gateway | `~/.config/Antigravity IDE/User/settings.json` (Linux), `%APPDATA%\Antigravity IDE\User\settings.json` (Windows), `~/Library/Application Support/Antigravity IDE/User/settings.json` (macOS) (`idesettings.go`) |

Quy tắc an toàn khi đồng bộ IDE: mọi khoá cài đặt không liên quan đều được giữ nguyên (phân tích được comment JSONC/dấu phẩy cuối và bảo toàn giá trị); tạo bản sao lưu `.agymodel.bak` quyền `0600` một lần duy nhất; không bao giờ ghi đè hoặc xoá `GEMINI_API_KEY` thật do người dùng thiết lập hay `GOOGLE_GEMINI_BASE_URL` không phải loopback; tệp không đọc được cú pháp sẽ được giữ nguyên từng byte và báo cáo lỗi. OAuth token nằm trong cơ sở dữ liệu trạng thái của IDE và không bao giờ bị đọc hay ghi. Cần khởi động lại IDE một lần sau khi áp dụng để language server nhận endpoint và biến môi trường mới.

### C. Cơ chế Prompt Cache (phần nào được can thiệp và phần nào không)

Có ba khái niệm "cache" tách biệt; agymodel chỉ quản lý khái niệm thứ ba:

1. **Prompt cache của mô hình gốc (Google/Claude/GPT qua OAuth):** không bao giờ bị đụng tới. Yêu cầu tới mô hình gốc đi thẳng qua `handleUpstreamPassthrough` mà không qua bộ dịch giao thức, do đó cơ chế cache ngầm phía server Google và các gợi ý cache từ client đi qua nguyên vẹn từng byte. agymodel không ghi bất kỳ cờ tắt cache nào vào `settings.json` hay desktop env hook.
2. **Header HTTP `Cache-Control: no-cache` trên phản hồi SSE:** đây là header tầng truyền tải HTTP cho phản hồi streaming (`text/event-stream`) nhằm ngăn thành phần trung gian đệm hoặc phát lại luồng trực tiếp, không liên quan đến prompt cache của LLM.
3. **Prompt cache upstream của AgyModel (`cache_control: ephemeral`):** với nhà cung cấp Anthropic Messages, bộ dịch chèn tối đa 4 điểm dừng trượt (system, tool cuối cùng, hai lượt user cuối cùng) để các vòng lặp agent nhiều lượt đạt tỉ lệ trúng prefix cache cao. Tuỳ chọn này được điều khiển qua `routing.promptCacheControl` (mặc định **bật**). Các nhà cung cấp chuẩn OpenAI dùng cơ chế tự động cache tiền tố phía server; gateway chỉ đọc `usage.prompt_tokens_details.cached_tokens` để thống kê.

**Lọc tác vụ nền và cache:** khi một yêu cầu được phân loại là tác vụ nền (tạo tiêu đề, tóm tắt `/compact`), hệ thống định tuyến tới `BackgroundModel` ở mức effort `minimal` và dịch với cờ `SkipCache: true` — không phát sinh điểm dừng `cache_control` cho yêu cầu đó. Lý do: prompt tiện ích chỉ chạy một lần và không chia sẻ tiền tố với hội thoại chính; tạo mục cache tạm cho chúng sẽ tốn thêm phí ghi cache (Anthropic tính khoảng ~1,25× cho cache creation) mà không có khả năng trúng lại, đồng thời chiếm mất một trong 4 vị trí điểm dừng. Cơ chế này không bao giờ áp dụng cho lượt tương tác chính: bộ lọc yêu cầu không có tool/media, ≤4000 token đầu vào ước tính và có dấu hiệu tác vụ nền rõ ràng (hoặc tầng `flash_lite`). Các điểm dừng cache của hội thoại chính hoàn toàn không bị ảnh hưởng.

---

## 2. Antigravity Plugin & AgyModel Studio (`plugin/`)

Plugin Antigravity đi kèm cung cấp giao diện điều khiển **AgyModel Studio** tích hợp sẵn ngay trong Antigravity IDE cùng bộ công cụ giám sát cho agent:
- **AgyModel Studio Sidecar (`plugin/sidecars/agymodel_studio/`)**: giao diện đồng bộ theme gốc thiết kế riêng cho khung phụ Antigravity (`Mô hình`, `Sử dụng`, `Kết nối`, `Proxy`, `Thêm` → `Hoạt động` / `Định tuyến` / `Tích hợp`, `Nâng cao`) — hỗ trợ cấu hình mọi nhà cung cấp tuỳ chỉnh và chuẩn API (`anthropic-messages`, `openai-compatible`, `openai-responses` hoặc ChatGPT OAuth), bật/tắt mô hình đồng bộ ngay, quản lý header tuỳ chỉnh và tham số suy luận gọn trong khối mở rộng, tinh chỉnh giới hạn an toàn, đồng bộ `settings.json` và theo dõi telemetry trực tiếp mà không cần mở trình duyệt ngoài.
- **MCP Server (`plugin/mcp_config.json`)**: cung cấp các công cụ chỉ đọc `agymodel_status`, `agymodel_stats` và `agymodel_routes` cho agent.
- **Không dùng lifecycle hook**: các phiên bản plugin ≤ 1.0.0 từng đi kèm hook banner trạng thái `SessionStart`, nhưng language server của Antigravity IDE (2.5.x) gặp lỗi panic (`type mismatch: cannot convert string to message` trong bộ lọc proto) khi hook trả về payload `injectSteps` — làm ngắt phiên chat ("Failed to fetch"). Plugin hiện không đăng ký hook nào; `install-plugin` tự dọn `hooks.json` cũ còn sót lại, còn `agymodel hook session-start` chỉ trả `{}` để tương thích ngược. Mọi thông tin trạng thái đều hiển thị qua Studio UI và các công cụ MCP.

---

## 3. Mô hình Bảo mật

| Tầng | Biện pháp kiểm soát | Cài đặt mã nguồn |
|---|---|---|
| Ràng buộc mạng | Chỉ lắng nghe loopback (`127.0.0.1`, `localhost`, `::1`); từ chối `0.0.0.0` ở cả `Save()` lẫn `Load()` | `internal/config/validate.go`, `store.go` |
| Admin API (`/api/v1/*`) | Xác thực header `Host` loopback (chống DNS rebinding), chặn `Sec-Fetch-Site: cross-site`, danh sách cho phép `Origin`, kiểm tra `Content-Type` JSON với thao tác ghi, bắt buộc `POST` cho các route thay đổi trạng thái | `internal/server/api.go`, `server.go` |
| Chống SSRF đầu ra | URL từ xa bắt buộc dùng `https://`; chặn cloud metadata / địa chỉ link-local; `CheckRedirect` kiểm tra lại từng bước chuyển hướng, chặn chuyển về loopback/IP nội bộ và xoá thông tin xác thực khi đổi host | `internal/config/validate.go`, `server.go` |
| Bảo vệ secret | `SecretString` che ẩn API key; `ProviderConfig.MarshalJSON` che ẩn toàn bộ `CustomHeaders`; kho lưu quyền `0600` trong thư mục `0700` với ghi nguyên tử (atomic write) và từ chối symlink | `internal/config/secret.go`, `types.go`, `store.go` |
| Quyền riêng tư Telemetry | Không bao giờ lưu nội dung prompt; `sanitizeTelemetryError` lọc/che phần phản hồi lỗi HTTP 4xx/5xx từ upstream trước khi ghi `metrics.json` | `internal/server/proxy.go`, `internal/telemetry/store.go` |

---

## 4. Bài học thực tế & Bất biến giao thức

Các bất biến đúc kết từ quá trình gỡ lỗi thực tế trên Antigravity Orchestrator/Executor và các phiên kết hợp mô hình gốc + AgyModel. Không được làm thoái lui các nguyên tắc này khi chỉnh sửa `internal/protocol/` hoặc `internal/server/`:

### 1. Không bao giờ phát sinh chuỗi `thoughtSignature` tổng hợp của AgyModel trên giao thức Gemini
- **Sự cố:** Việc nhúng dữ liệu replay của nhà cung cấp (`agy-openai-reasoning-v1:`, `agy-anthropic-sig-v1:`, `agy-raw-sig-v1:`) vào trường `Part.thoughtSignature` của Gemini hoạt động ổn khi chỉ dùng một mô hình AgyModel, nhưng lập tức làm hỏng lịch sử hội thoại ngay khi Antigravity chuyển về mô hình Gemini gốc (ví dụ chu trình Plan → Execution → Plan review trong chế độ **Orchestrator (Neon) + GPT-6-Luna Executor**, hoặc đổi mô hình thủ công). Google (`generativelanguage.googleapis.com` / Cloud Code) từ chối mọi chữ ký lạ với lỗi `HTTP 400 INVALID_THOUGHT_SIGNATURE ("Corrupted thought signature.")`.
- **Bất biến:**
  - Mọi `thoughtSignature` phát ra trên giao thức Gemini BẮT BUỘC phải là chuỗi base64 chuẩn hợp lệ (client Go protobuf của Antigravity giải mã `Part.thoughtSignature` vào `[]byte` và sẽ lỗi `illegal base64 data` với chuỗi thô như `"skip_thought_signature_validator"`). Luôn sử dụng `protocol.PlaceholderThoughtSignature` (`"c2tpcF90aG91Z2h0X3NpZ25hdHVyZV92YWxpZGF0b3I="`).
  - Không bao giờ gài dữ liệu replay đặc thù của nhà cung cấp vào `Part.thoughtSignature` trên phản hồi Gemini đầu ra. Lưu trữ dữ liệu replay phía server trong `ReplayCache` trong RAM có giới hạn, tự hết hạn theo TTL và an toàn đa luồng (`internal/protocol/replay_cache.go`; không ghi đĩa).
  - Với OpenAI Responses (`internal/protocol/responses.go`), chỉ cache tiền tố replay cho endpoint chính thức của OpenAI khi tiền tố không rỗng và mọi mục `reasoning` đều có `encrypted_content` không rỗng (`canReplayResponsesPrefix`).
  - Duy trì `sanitizeCloudCodeRequestBody` (`internal/server/cloudcode.go`) như lớp phòng vệ chiều sâu cho các hội thoại cũ còn sót dấu vết tổng hợp của AgyModel: chỉ khớp `protocol.IsAgyModelSyntheticThoughtSignature(sig)` (thay bằng `PlaceholderThoughtSignature` trên `functionCall`/`function_call`, xoá trên phần thinking/khác), fail-open khi gặp lỗi parse/gzip và không bao giờ thay đổi chữ ký gốc của Google. Lưu ý bộ lọc passthrough này chỉ nhìn thấy lưu lượng Gemini gốc khi Desktop Hook (`CLOUD_CODE_URL`) hoặc `jetski.cloudCodeUrl` của IDE định tuyến yêu cầu gốc qua `agymodel`, nên giữ sạch chữ ký ngay từ nguồn phát vẫn là bảo đảm cốt lõi.

### 2. Tránh vòng lặp polling gọi tool giống hệt nhau liên tiếp tới upstream nghiêm ngặt
- **Sự cố:** Các upstream tương thích Anthropic như Qwen từ chối nhiều lượt liên tiếp gọi cùng tên tool và tham số giống hệt nhau với lỗi `HTTP 400: Repetitive tool calls detected in the conversation history`.
- **Bất biến:** Khi xây dựng workflow agent hoặc chẩn đoán trên nền `agymodel`, cần tránh vòng lặp polling bằng cùng một lệnh; hãy gộp bước kiểm tra hoặc chờ thông báo hoàn tất theo cơ chế phản ứng (reactive).

### 3. Báo cáo đúng thay đổi thực tế trên đĩa (`settingsChanged`) thay vì đoán yêu cầu khởi động lại
- **Bài học:** Thông báo yêu cầu khởi động lại Antigravity sau mỗi lần lưu cấu hình hoặc hiển thị cố định banner xanh "Ready" gây phiền toái cho người dùng. `ApplySync` (`internal/antigravity/settings.go`) so sánh từng byte trước khi ghi tệp cài đặt CLI/IDE và desktop hook để `SyncStatus.SettingsChanged` chỉ bằng `true` khi tệp tích hợp trên đĩa thực sự thay đổi — nhờ đó AgyModel Studio giữ thanh tiêu đề gọn nhẹ khi hệ thống khoẻ mạnh và chỉ hiện gợi ý khởi động lại (có thể đóng) khi thực sự cần.
