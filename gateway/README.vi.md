<p align="right">
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

# agymodel

[![CI](https://github.com/agymodel/agymodel/actions/workflows/ci.yml/badge.svg)](https://github.com/agymodel/agymodel/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/agymodel/agymodel?sort=semver)](https://github.com/agymodel/agymodel/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Stars](https://img.shields.io/github/stars/agymodel/agymodel?style=social)](https://github.com/agymodel/agymodel/stargazers)

Gateway cục bộ và sidecar plugin cho Google Antigravity do [AgyModel](https://github.com/agymodel/agymodel) phát triển. Công cụ này giúp bạn đưa API key riêng, Local LLM (Ollama, LM Studio, vLLM, llama.cpp) và tài khoản ChatGPT (Free, Plus hoặc Pro) vào dùng thẳng trong Google Antigravity chính chủ (App 2.0, IDE và CLI).

Model tự thêm xuất hiện ngay cạnh Gemini và Claude gốc trong danh sách chọn model, trong cả hai ô Orchestrator và Executor, cũng như chạy được trong `/swarm`. Không sửa file binary của Antigravity, toàn bộ lưu lượng đi qua `127.0.0.1:24180` ngay trên máy của bạn.

<p align="center">
  <img src="docs/images/agymodel-studio-usage.jpg" alt="Danh sách model Antigravity với GPT-6-Luna và các mức thinking ở bên trái; tab Usage của AgyModel Studio hiển thị Minimax, Qwen và 2 tài khoản ChatGPT OAuth kèm thanh quota trực tiếp ở bên phải" width="840" />
  <br />
  <em>Danh sách model có mức thinking của AgyModel (trái) và tab Usage của AgyModel Studio kèm quota trực tiếp từng tài khoản ChatGPT (phải).</em>
</p>

## Độ an toàn và Điều khoản Antigravity

Điều nhiều người quan tâm nhất trước khi cài công cụ liên quan đến Antigravity là rủi ro tài khoản. Dưới đây là ranh giới cụ thể đối chiếu trực tiếp với Điều khoản bổ sung chính thức của Google Antigravity ([antigravity.google/terms](https://antigravity.google/terms/)).

Mục 6 trong điều khoản quy định về Acceptable Use, Abuse và Third-Party Wrappers. Mục này cấm các công cụ bên ngoài trích xuất hoặc mượn OAuth token/quota của Antigravity để gọi từ client không chính chủ. Google cũng nêu rõ rằng nếu phát sinh xử lý vi phạm theo điều khoản Antigravity thì phạm vi bị tách riêng cho dịch vụ Antigravity / Gemini CLI / Code Assist, không ảnh hưởng tới tài khoản Google chung của bạn (Gmail, Drive, Photos, v.v.).

`agymodel` hoạt động theo chiều ngược lại hoàn toàn với các wrapper đó:

- Bạn luôn làm việc trong đúng Google Antigravity App 2.0, IDE hoặc CLI chính chủ. Các file `Antigravity.app`, `app.asar` hay `language_server` không bao giờ bị patch, nên app vẫn tự cập nhật bình thường.
- `agymodel` không đọc, không lưu và không xuất OAuth token Google của bạn. Request tới Gemini hoặc Claude gốc đi thẳng theo phiên đăng nhập chính chủ của Antigravity.
- Thay vì lấy quota Google ra ngoài dùng, `agymodel` đưa tài nguyên bên ngoài của chính bạn vào trong Antigravity (API key riêng, GPU chạy local hoặc tài khoản ChatGPT của bạn), nên thực tế còn giảm tải cho quota Google.
- Gateway chỉ lắng nghe nội bộ tại `127.0.0.1:24180`, không đẩy prompt qua máy chủ trung gian. File lưu key đặt quyền `0600`, không ghi log nội dung prompt ra đĩa, và lệnh `agymodel uninstall` trả nguyên trạng cấu hình từ bản sao lưu `.agymodel.bak`.

## Các tính năng chính

- Dịch giao thức Gemini của Antigravity sang Anthropic Messages (`/v1/messages` hỗ trợ prompt cache trượt và adaptive thinking), OpenAI Chat Completions (`/v1/chat/completions`) và OpenAI Responses API (`/v1/responses`).
- Quản lý pool nhiều tài khoản ChatGPT qua Codex OAuth (dùng được trên gói Free, Plus và Pro) hoặc nhập từ `~/.codex/auth.json`. Hỗ trợ xoay vòng Fill-First hoặc Round-Robin (có sticky window để giữ prompt cache), tự đặt cooldown khi gặp HTTP 429 và xem thanh % quota còn lại kèm thời gian reset của từng tài khoản ngay trong tab `Usage`.
- Chọn model AgyModel cho cả vai trò Orchestrator lẫn Executor (hoặc ghép chung với Gemini/Claude gốc) và chạy trong `/swarm`. Dữ liệu replay nằm trong `ReplayCache` có giới hạn bộ nhớ phía server thay vì nhét vào trường `thoughtSignature` của Gemini, tránh lỗi `HTTP 400 INVALID_THOUGHT_SIGNATURE` khi đổi model giữa phiên.
- Giao diện sidecar AgyModel Studio gồm các tab (`Mô hình`, `Sử dụng`, `Kết nối`, `Proxy`, `Thêm`, `Nâng cao`) ăn trực tiếp theo theme Sáng/Tối của Antigravity. Gạt công tắc trong `Mô hình` sẽ lưu và áp dụng ngay; tab `Sử dụng` tách số liệu yêu cầu, tỉ lệ trúng cache, độ trễ, token theo từng nhà cung cấp và từng tài khoản ChatGPT.
- Tự quét Ollama, LM Studio, vLLM và llama.cpp đang chạy trên localhost, chạy bài kiểm tra gọi tool thật (`Thử tool` hoặc `agymodel test-tools --json`), và cung cấp bộ MCP tool chỉ đọc (`agymodel_status`, `agymodel_stats`, `agymodel_routes`).

## Hình ảnh thực tế

### Xem Usage theo provider và quota từng tài khoản ChatGPT (tab `Usage`)

Bấm vào từng provider (Minimax, Qwen, ChatGPT Subscription) để mở rộng xem số request, tỉ lệ trúng cache, độ trễ, token và thanh % quota còn lại kèm đếm ngược reset của từng tài khoản ChatGPT.

<p align="center">
  <img src="docs/images/agymodel-studio-usage-gpt.png" alt="Tab Usage của AgyModel Studio mở rộng mục ChatGPT Subscription hiển thị 2 tài khoản với thanh quota còn 100% và 42% cùng thời gian reset" width="560" />
</p>

### Giao diện AgyModel Studio (tab `Models`)

Ăn theo theme gốc của Antigravity, gạt bật/tắt là áp dụng ngay, có ô tìm kiếm, nút Test nhanh và gom gọn theo từng nguồn provider.

<p align="center">
  <img src="docs/images/agymodel-studio-models.png" alt="Tab Models mới của AgyModel Studio hiển thị Minimax, Qwen và ChatGPT Subscription kèm công tắc bật tắt, Test và Configure" width="680" />
</p>

### Đổi model cho cả Orchestrator lẫn Executor

Chọn model AgyModel (kèm các mức thinking effort) cho cả ô Orchestrator lẫn Executor ngay cạnh Gemini và Claude gốc.

<p align="center">
  <img src="docs/images/orchestrator-executor.png" alt="Cài đặt Orchestrator của Antigravity chọn GPT-6-Luna High làm Orchestrator và Qwen 4 Max High làm Executor kèm menu mức thinking" width="760" />
</p>

### Chạy model AgyModel ngay trong Antigravity Swarm

Dùng trực tiếp model AgyModel (như `agymodel/gpt-6-luna`) trong `/swarm` song song với các worker Orchestrator gốc.

<p align="center">
  <img src="docs/images/swarm-agymodel.png" alt="Panel Swarm của Antigravity chạy coordinator agymodel/gpt-6-luna cùng các worker gemini-pro-orchestrator-neon" width="720" />
</p>

## Cài đặt

**Linux / macOS:**

```bash
curl -fsSL https://raw.githubusercontent.com/agymodel/agymodel/main/get.sh | bash
```

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/agymodel/agymodel/main/get.ps1 | iex
```

Script cài đặt sẽ tải bản [release mới nhất](https://github.com/agymodel/agymodel/releases/latest), đối chiếu mã băm SHA-256 với `SHA256SUMS.txt` (tự dừng nếu lệch checksum trừ khi đặt `AGYMODEL_SKIP_CHECKSUM=1`), cài dịch vụ nền người dùng (`systemd --user` trên Linux, `LaunchAgent` trên macOS, Startup trên Windows), cài plugin AgyModel Studio và đồng bộ cho Antigravity App 2.0, IDE và CLI.

<details>
<summary>Tự build từ mã nguồn (cần Go 1.26+)</summary>

**Linux / macOS:**

```bash
git clone https://github.com/agymodel/agymodel.git && cd agymodel
./install.sh              # hoặc: make setup
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/agymodel/agymodel.git; cd agymodel
.\install.ps1
```

</details>

## Kết nối nhà cung cấp

### Trên giao diện AgyModel Studio

1. Mở panel **AgyModel Studio** trong Antigravity.
2. Vào tab **Kết nối** và chọn nguồn muốn thêm:
   - **Thêm nhà cung cấp API:** chọn preset có sẵn (OpenAI, OpenAI Responses, Anthropic, OpenRouter, DeepSeek, Groq, Together, Fireworks, Google AI Studio, Qwen, Z.ai/GLM, Kimi, Ollama, LM Studio), nhập Base URL và API key, rồi bấm **Lấy danh sách** và **Kiểm tra** / **Thử tool**.
   - **Quét cục bộ:** tự quét Ollama, LM Studio, vLLM hoặc llama.cpp đang chạy trên máy.
   - **Đăng nhập ChatGPT:** bấm **+ Thêm tài khoản** (hoặc **Nhập `~/.codex`**) rồi bấm **Lấy & thêm mô hình**. Có thể thêm nhiều tài khoản để tự xoay vòng.
3. Bấm **Lưu & Áp dụng**. Chỉ cần khởi động lại Antigravity khi giao diện báo tệp cấu hình trên đĩa vừa thay đổi.
4. Hàng ngày quản lý bật/tắt ở tab **Mô hình**, cấu hình proxy ở tab **Proxy** và theo dõi số liệu nhà cung cấp cùng quota từng tài khoản ChatGPT ở tab **Sử dụng**.

### Qua dòng lệnh CLI (hỗ trợ `--json`)

```bash
# Tự quét Ollama / LM Studio / vLLM trên máy và đồng bộ vào Antigravity
agymodel detect-local --add --sync --json

# Thêm provider mà không lưu API key trong lịch sử terminal
agymodel add-provider --preset openrouter --api-key-env OPENROUTER_API_KEY \
  --model anthropic/claude-sonnet-4.5 --sync --json

# Kiểm tra khả năng gọi tool
agymodel test-tools --provider openrouter --model anthropic/claude-sonnet-4.5 --json

# Đăng nhập tài khoản ChatGPT (Codex OAuth)
agymodel chatgpt login
agymodel chatgpt models --add --sync

# Kiểm tra trạng thái gateway, đồng bộ và probe trực tiếp từng provider
agymodel doctor --json
```

Các giá trị `--preset` hỗ trợ sẵn: `anthropic`, `openai`, `openai-responses`, `openrouter`, `deepseek`, `groq`, `together`, `fireworks`, `gemini`, `qwen`, `zai`, `kimi`, `ollama`, `lmstudio`, `chatgpt`.

## Các lệnh CLI thường dùng

| Lệnh | Chức năng |
|---|---|
| `agymodel serve` | Chạy gateway nội bộ (`127.0.0.1:24180`) |
| `agymodel add-provider [flags]` | Thêm hoặc cập nhật provider và model không cần tương tác |
| `agymodel detect-local [--add] [--sync]` | Quét Ollama, LM Studio, vLLM và llama.cpp trên localhost |
| `agymodel test-tools --provider <id>` | Kiểm tra gọi tool theo đúng định dạng của Antigravity |
| `agymodel chatgpt <login\|status\|models\|use\|logout>` | Quản lý tài khoản ChatGPT OAuth, pool xoay vòng và model |
| `agymodel agy [--model ...]` | Chạy phiên `agy` CLI tách biệt đi qua `agymodel` |
| `agymodel sync-antigravity [--remove] [--unlock-orchestrator]` | Áp dụng hoặc gỡ tích hợp khỏi App 2.0, IDE và CLI; tuỳ chọn mở khoá chế độ Orchestrator |
| `agymodel status` / `doctor [--json]` | Xem trạng thái chạy, trạng thái đồng bộ và kết quả thăm dò |
| `agymodel install` / `uninstall [--purge]` | Cài đặt hoặc gỡ sạch dịch vụ nền và các tích hợp |
| `agymodel install-plugin` | Cài hoặc cập nhật plugin AgyModel Studio cho Antigravity |
| `agymodel mcp` | Chạy MCP server stdio chỉ đọc (`agymodel_status`, `agymodel_stats`, `agymodel_routes`) |

## Tuỳ chọn dùng AgyModel làm Orchestrator

Một số gói tài khoản Antigravity không có mô hình Orchestrator gốc trong danh mục. Tuỳ chọn này thêm một mục Orchestrator chạy bằng AgyModel để bạn có thể dùng mô hình đã cấu hình cho Orchestrator và Swarm. **Mặc định tắt**; khi bật, các mô hình AgyModel đủ điều kiện được đưa lên đầu danh sách vai trò Orchestrator/Executor. Các mô hình gốc vốn có trong tài khoản vẫn có thể được chọn thủ công.

Bật bằng một trong các cách:

- **AgyModel Studio** → tab *Nâng cao* → bật **Mở khoá chế độ Orchestrator (gói miễn phí)** → *Lưu & Áp dụng*, rồi khởi động lại Antigravity.
- **CLI**: `agymodel sync-antigravity --unlock-orchestrator` (dùng `--unlock-orchestrator=false` để tắt; cũng có trên `agymodel install`).
- **Config**: đặt `antigravity.unlockOrchestrator: true` trong `~/.config/agymodel/config.json`.

Khi bật:

- Catalog được thêm entry `gemini-pro-orchestrator` (enabled) trỏ tới model AgyModel đầu tiên có role orchestrator → row **Orchestrator** hiện trong model picker và *Orchestrator Settings* hiện ra.
- Model AgyModel đứng đầu danh sách `orchestrator-model-roles` → **Orchestrator Model** và **Executor Model** tự default về model AgyModel của bạn, không cần chỉnh tay. Vẫn có thể pin model khác cho từng slot trong *Orchestrator Settings*.
- Request gọi tên placeholder được route tới model AgyModel role orchestrator.

Khi chọn model AgyModel đủ điều kiện, request inference được chuyển tới provider đã cấu hình cho model đó. `agymodel` không đọc OAuth token Google và inference AgyModel không tiêu thụ quota model của Google.

## Kiến trúc

```mermaid
flowchart LR
    A["Antigravity App 2.0 / IDE / CLI"] -->|"Gemini wire"| B["agymodel (127.0.0.1:24180)"]
    A -->|"CloudCode / AICode"| C["Catalog + Vai trò Orchestrator & Executor"]
    B --> D["Guardrails + Smart Router"]
    D --> E["Protocol Translator + ReplayCache\n(Anthropic / OpenAI Chat / Responses)"]
    E -->|"HTTPS + chống SSRF"| F["API Key riêng / Local LLM / Pool ChatGPT"]
    C -.->|"Đi thẳng OAuth gốc"| G["Model Google / Claude / GPT gốc"]
    B --> H["AgyModel Studio (Mô hình · Sử dụng · Kết nối · Proxy · Thêm · Nâng cao) + MCP"]
```

Chi tiết kiến trúc, cơ chế bảo mật và các bài học giao thức được ghi tại [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) và [docs/CROSS_PLATFORM.md](docs/CROSS_PLATFORM.md).

## Đóng góp (Contributing)

Hoan nghênh mọi đóng góp về sửa lỗi, preset provider mới, cải thiện giao thức và giao diện:

1. Fork repo và tạo nhánh mới từ `main`.
2. Chạy `make sync-plugin && go vet ./... && go test -race ./...` trước khi tạo pull request.
3. Giữ mỗi pull request gọn theo một mục tiêu rõ ràng và bổ sung unit test nếu sửa phần giao thức, xác thực hoặc đồng bộ.

Nếu gặp lỗi với một provider hoặc phiên bản Antigravity cụ thể, hãy mở issue kèm kết quả lệnh `agymodel doctor --json` (lệnh này đã che toàn bộ API key và token).

## Người đóng góp (Contributors)

Cảm ơn [MinhBienK2](https://github.com/MinhBienK2) đã đóng góp tuỳ chọn hỗ trợ Orchestrator/Executor qua [PR #1](https://github.com/agymodel/agymodel/pull/1).

## Phân phối, tác giả và giấy phép

- **Tác giả & duy trì:** [AgyModel](https://github.com/agymodel/agymodel) (`https://github.com/agymodel/agymodel`)
- **Phân phối (Distribution):** Bản build sẵn cho Linux, macOS và Windows được phát hành tại [GitHub Releases](https://github.com/agymodel/agymodel/releases) kèm `SHA256SUMS.txt`. Bạn được tự do sử dụng, chỉnh sửa, đóng gói và phân phối lại `agymodel` theo điều khoản giấy phép MIT (vui lòng giữ lại thông báo bản quyền và file `LICENSE`).
- **Giấy phép:** [MIT](LICENSE)
