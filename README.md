# Remote Support WebApp

Ứng dụng web hỗ trợ điều khiển máy tính từ xa trong LAN, xây dựng theo mô hình **Frontend ↔ Backend ↔ Agent**.

```
[Trình duyệt / Frontend]  ←──REST + SignalR──→  [Backend]  ←──SignalR──→  [Agent trên máy đích]
```

---

## Tính năng

- Xem danh sách máy online/offline theo thời gian thực.
- Xem màn hình trực tiếp (live stream) và chụp ảnh màn hình HD.
- Xem webcam trực tiếp và chụp ảnh webcam HD.
- Quản lý process và ứng dụng đang chạy (start/stop).
- Keylogger theo thời gian thực.
- Duyệt thư mục và tải file theo chunk.
- Lấy thông tin hệ thống, restart/shutdown máy đích.

---

## Yêu cầu môi trường

| Thành phần | Yêu cầu |
|---|---|
| Backend | .NET SDK 10 |
| Frontend | Node.js + npm |
| Agent | Windows, .NET SDK 10 (hoặc dùng bản .exe self-contained) |

---

## Cấu trúc dự án

```
Web App Development/
├── backend/      ← ASP.NET Core Web API + SignalR Hub (cổng 5000)
├── frontend/     ← React + TypeScript + Vite (cổng 5173)
└── agent/        ← .NET Windows console app chạy trên máy đích
```

---

## Hướng dẫn chạy

### 1. Backend

```bash
cd backend
dotnet restore
dotnet run
```

Backend lắng nghe tại **cổng 5000**.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend chạy tại **http://localhost:5173**.  
Mở trình duyệt và truy cập địa chỉ trên để vào Dashboard.

### 3. Agent

Xem hướng dẫn đầy đủ trong [agent/README.md](agent/README.md).

---

## Cấu hình URL

> **Lưu ý quan trọng:** Các URL trong dự án hiện đang hardcode hostname `Onlycol`.  
> Nếu chạy trên máy khác, cần đổi hostname phù hợp hoặc dùng IP thật của máy chạy backend.

| Vị trí | File cần sửa | Giá trị hiện tại |
|---|---|---|
| Agent kết nối hub | `agent/Program.cs` (dòng ~136) | `http://Onlycol:5000/remotehub` |
| Frontend REST + SignalR | Nhiều file trong `frontend/src/app/` | `http://Onlycol:5000` / `http://localhost:5000` |

Thay `Onlycol` bằng IP của máy chạy backend trong LAN (ví dụ: `192.168.1.100`).

---

## Kiểm tra firewall

Nếu agent và backend chạy trên 2 máy khác nhau, cần mở cổng **5000 (TCP)** trên máy chạy backend.

---

## Tài liệu chi tiết

Xem [PROJECT_DOCUMENTATION.md](PROJECT_DOCUMENTATION.md) để biết toàn bộ kiến trúc, luồng dữ liệu, API và các lưu ý triển khai.
