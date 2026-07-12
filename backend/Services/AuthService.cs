using System;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using RemoteSupport.Data;
using RemoteSupport.Models;

namespace RemoteSupport.Services
{
    public class AuthService
    {
        private readonly IDbContextFactory<AppDbContext> _dbFactory;
        private readonly IConfiguration _config;

        public AuthService(IDbContextFactory<AppDbContext> dbFactory, IConfiguration config)
        {
            _dbFactory = dbFactory;
            _config = config;
        }

        public User? ValidateUser(string username, string password)
        {
            using var db = _dbFactory.CreateDbContext();
            var user = db.Users.FirstOrDefault(u => u.Username == username);
            if (user == null) return null;

            return BCrypt.Net.BCrypt.Verify(password, user.PasswordHash) ? user : null;
        }

        public string GenerateToken(User user)
        {
            var jwtSection = _config.GetSection("Jwt");
            var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSection["Key"]!));
            var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

            var claims = new[]
            {
                new Claim(ClaimTypes.NameIdentifier, user.UserId.ToString()),
                new Claim(ClaimTypes.Name, user.Username),
                new Claim(ClaimTypes.Role, user.Role)
            };

            var token = new JwtSecurityToken(
                issuer: jwtSection["Issuer"],
                audience: jwtSection["Audience"],
                claims: claims,
                expires: DateTime.UtcNow.AddMinutes(double.Parse(jwtSection["ExpireMinutes"]!)),
                signingCredentials: creds
            );

            return new JwtSecurityTokenHandler().WriteToken(token);
        }

        /// <summary>Tạo tài khoản admin mặc định nếu bảng USERS trống.</summary>
        public void SeedAdminIfEmpty()
        {
            using var db = _dbFactory.CreateDbContext();
            if (!db.Users.Any())
            {
                db.Users.Add(new User
                {
                    Username = "admin",
                    PasswordHash = BCrypt.Net.BCrypt.HashPassword("admin123"),
                    Role = "admin",
                    CreatedAt = DateTime.UtcNow
                });
                db.SaveChanges();
                Console.WriteLine("[Auth] Default admin account created (username: admin, password: admin123)");
            }
        }

        // ── User Management (admin only) ──────────────────────────────────────

        public IEnumerable<User> GetTeachers()
        {
            using var db = _dbFactory.CreateDbContext();
            return db.Users.Where(u => u.Role == "teacher").OrderBy(u => u.UserId).ToList();
        }

        public User? CreateTeacher(string username)
        {
            using var db = _dbFactory.CreateDbContext();
            if (db.Users.Any(u => u.Username == username))
                return null;

            var user = new User
            {
                Username = username,
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("1"),
                Role = "teacher",
                CreatedAt = DateTime.UtcNow
            };
            db.Users.Add(user);
            db.SaveChanges();
            return user;
        }

        public bool DeleteUser(int id)
        {
            using var db = _dbFactory.CreateDbContext();
            var user = db.Users.Find(id);
            if (user == null) return false;
            db.Users.Remove(user);
            db.SaveChanges();
            return true;
        }

        public bool ResetPassword(int id)
        {
            using var db = _dbFactory.CreateDbContext();
            var user = db.Users.Find(id);
            if (user == null) return false;
            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword("1");
            db.SaveChanges();
            return true;
        }

        /// <summary>Đổi mật khẩu cho chính tài khoản đang đăng nhập.</summary>
        public (bool success, string error) ChangePassword(int userId, string currentPassword, string newPassword)
        {
            using var db = _dbFactory.CreateDbContext();
            var user = db.Users.Find(userId);
            if (user == null)
                return (false, "Tài khoản không tồn tại.");

            if (!BCrypt.Net.BCrypt.Verify(currentPassword, user.PasswordHash))
                return (false, "Mật khẩu hiện tại không đúng.");

            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(newPassword);
            db.SaveChanges();
            return (true, string.Empty);
        }
    }
}
