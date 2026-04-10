# Báo cáo dự án - Trang web hỗ trợ điều khiển máy tính từ xa (Remote Support WebApp)

## Mục lục

1. [Tổng quan dự án](#1-tổng-quan-dự-án)
2. [Cấu trúc workspace](#2-cấu-trúc-workspace)
3. [Giao thức giao tiếp](#3-giao-thức-giao-tiếp)
4. [Kiến trúc và luồng dữ liệu](#4-kiến-trúc-và-luồng-dữ-liệu)
5. [Chức năng chính theo module](#5-chức-năng-chính-theo-module)
6. [Cơ chế online/offline và heartbeat](#6-cơ-chế-onlineoffline-và-heartbeat)
7. [Cấu hình quan trọng](#7-cấu-hình-quan-trọng)
8. [Hướng dẫn chạy dự án](#8-hướng-dẫn-chạy-dự-án)
9. [Lưu ý triển khai trong LAN/WiFi](#9-lưu-ý-triển-khai-trong-lanwifi)
10. [Hạn chế hiện tại](#10-hạn-chế-hiện-tại)
11. [Khả năng mở rộng](#11-khả-năng-mở-rộng)
12. [Kết luận](#12-kết-luận)

---

## 1. Tổng quan dự án

Hệ thống hỗ trợ điều khiển từ xa gồm 3 thành phần:

- Frontend: ứng dụng web cho admin để xem danh sách máy, kết nối session và điều khiển từ xa.
- Backend: ASP.NET Core Web API + SignalR Hub, đóng vai trò trung gian giữa frontend và agent.
- Agent: ứng dụng .NET chạy trên máy đích, thu thập/thao tác tài nguyên máy và gửi dữ liệu thời gian thực.

### 1.1 Các chức năng chính

- Quản lý danh sách máy (online/offline).
- Điều khiển process và application từ xa.
- Live screen view + HD screenshot.
- Webcam stream + HD webcam snapshot.
- Keylogger real-time.
- Duyệt thư mục và download file theo chunk.
- Lấy system info, restart, shutdown.

### 1.2 Thuật ngữ sử dụng trong báo cáo

| Thuật ngữ | Giải thích ngắn gọn |
|---|---|
| SignalR | Thư viện giao tiếp thời gian thực giữa các thành phần qua kết nối lâu dài. |
| Hub | Điểm trung tâm nhận/gửi sự kiện thời gian thực trong SignalR. |
| Agent | Chương trình cài trên máy đích để thực thi lệnh từ backend. |
| Heartbeat | Tín hiệu định kỳ để xác nhận máy vẫn còn kết nối. |
| Session | Một phiên làm việc giữa người điều khiển và máy đích. |
| Streaming | Truyền dữ liệu liên tục theo thời gian thực (ví dụ: khung hình màn hình/webcam). |
| Chunk | Một phần dữ liệu nhỏ của tệp lớn, dùng để truyền tải tuần tự. |

---

## 2. Cấu trúc workspace

### 2.1 Sơ đồ kiến trúc thư mục

#### Cây thư mục tổng quan

```text
Web App Development/
|-- Web App Development.sln
|-- frontend/
|   |-- src/
|   |   |-- app/
|   |   |   |-- api/
|   |   |   |-- components/
|   |   |   |-- context/
|   |   |   `-- pages/
|   |   `-- styles/
|   |-- index.html
|   `-- package.json
|-- backend/
|   |-- Controllers/
|   |-- Hubs/
|   |-- Models/
|   |-- Repositories/
|   |-- Services/
|   `-- Program.cs
`-- agent/
  |-- Services/
  `-- Program.cs
```

#### Vai trò của các thư mục chính

| Thư mục/Tệp | Vai trò |
|---|---|
| Web App Development.sln | Tệp solution liên kết các project .NET trong toàn hệ thống. |
| frontend/ | Giao diện quản trị web: hiển thị dashboard, điều khiển từ xa, theo dõi trạng thái. |
| frontend/src/app/api/ | Hàm gọi API từ frontend đến backend. |
| frontend/src/app/components/ | Các thành phần giao diện tái sử dụng, gồm các khối điều khiển chính. |
| frontend/src/app/context/ | Quản lý trạng thái dùng chung của ứng dụng (session, machine đang chọn...). |
| frontend/src/app/pages/ | Các trang chính như Dashboard và Control Panel. |
| frontend/src/styles/ | Tập tin style/theme/tailwind cho giao diện. |
| backend/ | Máy chủ trung gian: cung cấp REST API, quản lý SignalR Hub và điều phối lệnh giữa frontend với agent. |
| backend/Controllers/ | Định nghĩa các API endpoint theo từng nhóm chức năng (machines, sessions, files, keylogs, agent). |
| backend/Hubs/ | Xử lý giao tiếp thời gian thực giữa các phía thông qua SignalR (RemoteHub). |
| backend/Models/ | Khai báo cấu trúc dữ liệu nghiệp vụ (Machine, Session, KeyLog...). |
| backend/Repositories/ | Lớp truy cập/lưu trữ dữ liệu (hiện là in-memory). |
| backend/Services/ | Chứa logic nghiệp vụ và tác vụ nền (ví dụ heartbeat monitor). |
| agent/ | Chương trình chạy trên máy đích, nhận lệnh và gửi dữ liệu ngược về backend. |
| agent/Services/ | Các dịch vụ thao tác hệ thống: screen, webcam, keylogger, file, system info. |

### 2.2 Frontend

**Công nghệ chính**

- React + TypeScript + Vite
- @microsoft/signalr cho giao tiếp thời gian thực
- UI libs (lucide, MUI, radix...), luồng chính dùng custom component trong src/app

**Thành phần chính**

- src/app/pages/Dashboard.tsx
- src/app/pages/ControlPanel.tsx
- src/app/components/control/*
- src/app/context/AppContext.tsx
- src/app/components/control/ProcessManager.tsx
- src/app/components/control/Screenshot.tsx
- src/app/components/control/Webcam.tsx
- src/app/components/control/Keylogger.tsx
- src/app/components/control/DownloadFile.tsx
- src/app/components/control/SystemControl.tsx

### 2.3 Backend

**Công nghệ chính**

- .NET 10 (ASP.NET Core)
- SignalR
- Kiểu lưu trữ: in-memory repository (singleton)

**Thành phần chính**

- Hubs/RemoteHub.cs
- Controllers/MachinesController.cs
- Controllers/SessionsController.cs
- Controllers/DashboardController.cs
- Controllers/AgentController.cs
- Controllers/FileController.cs
- Controllers/KeylogController.cs
- Services/*
- Repositories/*

### 2.4 Agent

**Công nghệ chính**

- .NET 10 Windows console app (UseWindowsForms=true để hook, chụp màn hình)
- Microsoft.AspNetCore.SignalR.Client
- OpenCvSharp4 (webcam)

**Thành phần chính**

- Program.cs
- Services/SystemService.cs
- Services/FileService.cs
- Services/KeyloggerService.cs
- Services/ScreenService.cs

---

## 3. Giao thức giao tiếp

### 3.1 Frontend <-> Backend

- REST API qua HTTP, dữ liệu dạng JSON (ví dụ: /api/machines, /api/dashboard/stats).
- Real-time qua SignalR tại endpoint /remotehub.
- Frontend đang cấu hình ưu tiên WebSocket trực tiếp (skipNegotiation=true) cho luồng trạng thái máy.
- Trong code hiện tại, phần lớn endpoint frontend đang hardcode về host http://Onlycol:5000; một số module dùng fallback localhost/window.location.hostname để thử kết nối.

### 3.2 Backend <-> Agent

- Giao tiếp qua SignalR Hub tại /remotehub.
- Agent kết nối bằng HubConnectionBuilder, bật WithAutomaticReconnect để tự động kết nối lại.
- Backend gửi lệnh điều khiển (screen, webcam, keylogger, process/app, file, system), agent thực thi và gửi kết quả ngược lại.

### 3.3 Frontend <-> Agent

- Không có kết nối trực tiếp.
- Mọi lệnh và dữ liệu đi theo kiến trúc trung gian: Frontend <-> Backend <-> Agent.

### 3.4 Định dạng dữ liệu truyền

- REST: JSON.
- SignalR: đối tượng JSON và dữ liệu nhị phân (byte[]).
- Với frame ảnh/video: backend và agent truyền byte[]; frontend xử lý payload để render hoặc tải về.

---

## 4. Kiến trúc và luồng dữ liệu

### 4.1 Luồng agent online hiển thị trên frontend

1. Agent khởi động và tạo kết nối SignalR tới backend tại /remotehub.
2. Ngay sau khi kết nối thành công, agent gọi RegisterMachine(machineId, machineName, ip).
3. Backend lưu/cập nhật machine với trạng thái IsOnline=true và LastSeen=UtcNow.
4. Backend phát sự kiện OnMachineStatusChanged cho các client frontend đang mở.
5. Frontend nhận sự kiện realtime, cập nhật trạng thái máy sang online ngay trên Dashboard mà không cần tải lại trang.
6. Song song, agent tiếp tục gửi SendHeartbeat(machineId) định kỳ mỗi 5 giây để duy trì trạng thái online ổn định.
7. Nếu frontend vừa mở sau thời điểm agent đã online, frontend sẽ đồng bộ danh sách ban đầu qua REST (/api/machines), sau đó tiếp tục nhận thay đổi realtime qua SignalR.

### 4.2 Luồng List, Start, Stop Processes/Apps

1. Frontend gọi REST API để lấy danh sách process hoặc application của một machine cụ thể.
2. Backend kiểm tra machine đó có agent đang online hay không thông qua MachineConnections.
3. Backend tạo requestId tạm thời, đăng ký handler chờ phản hồi và gửi lệnh ListProcesses hoặc ListApplications đến agent qua SignalR.
4. Agent nhận lệnh, đọc danh sách process/application đang chạy hoặc đã cài đặt trên máy đích.
5. Agent gửi dữ liệu ngược về backend qua OnProcessesListedHandler hoặc OnApplicationsListedHandler.
6. Backend đối chiếu requestId, trả dữ liệu về cho frontend dưới dạng REST response.
7. Khi frontend yêu cầu khởi động hoặc dừng process/application, backend gửi tiếp các lệnh StartProcess, StopProcess, StartApplication hoặc StopApplication đến agent.
8. Agent thực thi thao tác tương ứng trên máy đích rồi trả kết quả thành công/thất bại về backend.
9. Backend đóng gói kết quả cuối cùng và trả response cho frontend để cập nhật giao diện.

### 4.3 Luồng live screen

1. Frontend gọi hub method StartLiveView(machineId).
2. Backend thêm viewer vào MachineViewers.
3. Nếu viewer đầu tiên: backend gửi StartLiveView đến agent.
4. Agent bật loop capture màn hình JPEG, gửi PublishLiveFrame(...).
5. Backend phát khung hình đến toàn bộ client đang xem qua OnLiveFrame.
6. Frontend render frame lên canvas.
7. Khi viewer cuối cùng rời đi: backend gửi StopLiveView đến agent.

### 4.4 Luồng HD screenshot

1. Frontend gọi RequestHdScreenshot(machineId).
2. Backend forward đến agent kèm target client connection id.
3. Agent chụp PNG full-res và gửi PublishHdScreenshot(...).
4. Backend gửi đúng đến target client qua OnHdScreenshot.
5. Frontend hiển thị preview + download.

### 4.5 Luồng Keylogger

1. Frontend gửi yêu cầu bật keylogger cho machine đang được điều khiển.
2. Backend chuyển lệnh StartKeylogger đến agent tương ứng qua SignalR.
3. Agent cài low-level keyboard hook trên Windows và bắt đầu theo dõi phím bấm theo active window.
4. Dữ liệu phím được gom theo khoảng thời gian, theo cửa sổ đang hoạt động và đưa vào hàng đợi gửi bất đồng bộ.
5. Agent gửi từng bản ghi keylog về backend qua PublishKeyLog.
6. Backend deserialize dữ liệu, lưu vào repository/service và broadcast thời gian thực cho frontend qua OnKeyLog.
7. Khi frontend yêu cầu dừng, backend gửi StopKeylogger đến agent để gỡ hook và dừng luồng gửi dữ liệu.

### 4.6 Luồng webcam

Tương tự live screen, nhưng dùng bộ phương thức riêng:

- StartWebcamStream / StopWebcamStream
- PublishWebcamFrame / OnWebcamFrame
- RequestHdWebcamSnapshot / PublishHdWebcamSnapshot / OnHdWebcamSnapshot

Agent sử dụng persistent VideoCapture để tránh mở/tắt camera liên tục.

### 4.7 Luồng file download theo chunk

1. Frontend gửi yêu cầu tải tệp qua REST.
2. Backend gọi hub method StartFileDownload trên agent.
3. Agent đọc file theo chunk 512 KB.
4. Mỗi chunk được mã hóa base64 và gửi về hub qua OnFileChunk.
5. Backend forward đến đúng client.
6. Frontend ghép chunk và tạo file để tải về.

### 4.8 Luồng restart/shutdown máy đích

1. Từ tab System trong Control Panel, frontend gửi yêu cầu REST đến backend:
   - POST /api/agent/{machineId}/system/restart hoặc
   - POST /api/agent/{machineId}/system/shutdown.
2. Backend kiểm tra machine đang online và có connection agent hợp lệ.
3. Backend chuyển lệnh tương ứng (RestartMachine hoặc ShutdownMachine) đến agent qua SignalR.
4. Agent gọi lệnh hệ thống trên Windows để restart/shutdown và trả phản hồi thành công/thất bại về backend.
5. Backend trả kết quả API cho frontend để hiển thị thông báo thao tác.
6. Khi máy đích tắt hoặc khởi động lại, kết nối SignalR của agent bị ngắt, backend cập nhật trạng thái machine về offline và phát OnMachineStatusChanged.
7. Nếu máy đích khởi động lại và agent tự chạy lại, agent sẽ reconnect, gọi RegisterMachine và trạng thái trên frontend sẽ chuyển lại online theo luồng 4.1.

---

## 5. Chức năng chính theo module

### 5.1 Dashboard

- Hiển thị danh sách máy + trạng thái online/offline + lastSeen.
- Hiển thị thống kê tổng máy, online, active sessions.
- Connect session để vào Control Panel.
- Refresh dữ liệu từ backend.

### 5.2 Control Panel

Tabs hiện tại:

- Process & Apps: liệt kê process/app, start/stop.
- Screenshot: live view + HD capture + preview full size.
- Webcam: stream webcam + capture frame + preview full size.
- Keylogger: start/stop + realtime key log.
- Download: browse folder + download file chunked.
- System: system info, restart, shutdown.

### 5.3 Backend REST API

#### Machine API

- GET /api/machines
- POST /api/machines
- DELETE /api/machines/{id}
- GET /api/machines/search?keyword=...

#### Session API

- GET /api/sessions
- POST /api/sessions/connect/{machineId}
- DELETE /api/sessions/{id}

#### Dashboard API

- GET /api/dashboard/stats

#### Agent operation API

- GET /api/agent/{machineId}/system-info
- POST /api/agent/{machineId}/system/restart
- POST /api/agent/{machineId}/system/shutdown
- GET /api/agent/{machineId}/processes
- GET /api/agent/{machineId}/applications
- POST /api/agent/{machineId}/processes/start
- POST /api/agent/{machineId}/processes/{pid}/stop
- POST /api/agent/{machineId}/applications/start
- POST /api/agent/{machineId}/applications/{pid}/stop

#### File API

- GET /api/files/{machineId}/browse?path=...
- POST /api/files/{machineId}/download

#### Keylog API

- GET /api/keylogs?machineId=...
- POST /api/keylogs/{machineId}/start
- POST /api/keylogs/{machineId}/stop

### 5.4 SignalR Hub methods (các phương thức chính)

**Frontend -> Backend**

- StartLiveView
- StopLiveView
- RequestHdScreenshot
- StartWebcamStream
- StopWebcamStream
- RequestHdWebcamSnapshot
- RequestFileDownload

**Agent -> Backend**

- RegisterMachine
- SendHeartbeat
- PublishLiveFrame
- PublishHdScreenshot
- PublishWebcamFrame
- PublishHdWebcamSnapshot
- OnDirectoryListed
- OnFileChunk
- OnFileChunkError
- PublishKeyLog

**Backend -> Frontend events**

- OnMachineStatusChanged
- OnLiveFrame
- OnHdScreenshot
- OnWebcamFrame
- OnHdWebcamSnapshot
- OnFileChunk
- OnFileChunkError
- OnKeyLog

**Backend -> Agent commands**

- StartLiveView / StopLiveView
- RequestHdScreenshot
- StartWebcamStream / StopWebcamStream
- RequestHdWebcamSnapshot
- ListProcesses / StartProcess / StopProcess
- ListApplications / StartApplication / StopApplication
- BrowseDirectory / StartFileDownload
- StartKeylogger / StopKeylogger
- GetSystemInfo / RestartMachine / ShutdownMachine

---

## 6. Cơ chế online/offline và heartbeat

Hệ thống dùng 2 lớp bảo vệ:

1. OnDisconnectedAsync trong hub:
- Đánh dấu offline ngay khi SignalR connection ngắt rõ ràng.

2. Heartbeat timeout monitor (BackgroundService):
- Kiểm tra định kỳ các máy online.
- Nếu LastSeen quá ngưỡng timeout (20s) thì chuyển trạng thái ngoại tuyến (offline).
- Phát OnMachineStatusChanged cho frontend.

Cơ chế này xử lý trường hợp agent ngừng gửi heartbeat nhưng socket chưa đóng ngay (frontend có thể bị trễ cập nhật nếu chỉ dựa vào sự kiện ngắt kết nối).

---

## 7. Cấu hình quan trọng

| Cấu hình | Giá trị hiện tại |
|---|---|
| Backend bind address (server listen) | http://0.0.0.0:5000 |
| Backend URL cho client truy cập | http://Onlycol:5000 (hoặc http://[IP-backend]:5000 trong LAN) |
| Hub endpoint | /remotehub |
| SignalR max message size | 64 MB (backend) |
| Agent heartbeat interval | 5 giây |
| Heartbeat stale timeout | 20 giây |
| Heartbeat monitor check interval | 10 giây |
| Chunk file transfer | 512 KB/message |
| Agent hub URL mặc định | http://Onlycol:5000/remotehub |
| Frontend API/HUB URL | Đặt trực tiếp trong nhiều file, đang pha trộn http://Onlycol:5000 và http://localhost:5000, một số chỗ có fallback theo window.location.hostname |

---

## 8. Hướng dẫn chạy dự án

### 8.1 Yêu cầu môi trường

- .NET SDK 10
- Node.js + npm
- Máy Windows cho agent (do dùng low-level keyboard hook và thư viện webcam)

### 8.2 Chạy backend

```bash
cd backend
dotnet restore
dotnet run
```

Mặc định backend lắng nghe cổng 5000.

### 8.3 Chạy frontend

```bash
cd frontend
npm install
npm run dev
```

Mặc định Vite chạy ở cổng 5173.

### 8.4 Chạy agent

```bash
cd agent
dotnet restore
dotnet run
```

Publish bản phát hành:

```bash
dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true
```

File .exe nằm trong thư mục publish output. Khi chạy file .exe self-contained thì không cần cài sẵn .NET SDK/.NET Runtime trên máy đích.

---

## 9. Lưu ý triển khai trong LAN/WiFi

- Đảm bảo máy frontend/backend có thể truy cập hostname và IP của backend.
- Nếu hostname Onlycol không phân giải được trên máy agent khác, cần đổi URL hub sang IP thật của backend.
- Mở firewall cho cổng backend (5000) nếu cần.
- CORS backend đang AllowAnyOrigin (thuận tiện cho dev, cần siết lại khi production).

---

## 10. Hạn chế hiện tại

- Dữ liệu machine/session lưu in-memory, mất khi restart backend.
- Chưa có auth/authorization ở layer API/Hub.
- Giá trị timeout và interval đang đặt cứng trong mã nguồn.
- Xử lý lỗi đã có, nhưng chưa có hệ thống giám sát log/tín hiệu vận hành tập trung (telemetry).
- Cấu hình URL backend/frontend còn đặt cứng phân tán (Onlycol/localhost), dễ lệch môi trường khi trình diễn nhiều máy.
- Dashboard có giao diện "Add Machine" và "Sign in/Log in" nhưng chưa gọi API thực tế (mới dừng ở mức giao diện).

---

## 11. Khả năng mở rộng

- Xác thực và phân quyền theo role (JWT + policy).
- Mã hóa end-to-end payload nhạy cảm.
- Persistent storage (SQL Server/PostgreSQL) thay in-memory repository.
- Lưu lịch sử session, audit logs, keylog retention policy.
- Bổ sung cơ chế điều chỉnh chất lượng và số khung hình/giây (FPS) cho luồng webcam/màn hình.
- Multi-camera selector cho agent.
- Health dashboard (latency, frame drop, reconnect count).

---

## 12. Kết luận

Dự án đã đáp ứng tốt vai trò một nền tảng hỗ trợ từ xa trong LAN theo mô hình realtime hub-and-agent, gồm stream media, thao tác process/system, file transfer và monitoring cơ bản. Với các bước hardening tiếp theo (auth, storage, observability), hệ thống có thể nâng cấp lên mức production-grade.
