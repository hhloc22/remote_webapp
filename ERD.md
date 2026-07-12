erDiagram
    USERS {
        int user_id PK "Tự tăng"
        string username "Tên đăng nhập"
        string password_hash "Mật khẩu mã hóa"
        enum role "admin, teacher"
        datetime created_at "thời điểm tạo"
    }

    AGENTS {
        int agent_id PK "Khóa chính"
        string hostname "Tên máy sinh viên"
        string ip_address "Địa chỉ IP"
        string status "online, offline"
        datetime last_seen "thời điểm online cuối cùng"
    }

    LOGS {
        bigint log_id PK "Tự tăng"
        int user_id FK "Liên kết với USERS"
        int agent_id FK "Liên kết với AGENTS"
        string action_name "Tên thao tác"
        text details "Chi tiết thao tác"
        datetime start "Thời điểm bắt đầu thao tác"
        datetime end "Thời điểm kết thúc thao tác"
    }

    %% Mối quan hệ giữa các bảng
    USERS ||--o{ LOGS : ""
    AGENTS ||--o{ LOGS : ""