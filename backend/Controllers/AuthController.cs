using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/auth")]
    public class AuthController : ControllerBase
    {
        private readonly AuthService _authService;

        public AuthController(AuthService authService)
        {
            _authService = authService;
        }

        public sealed class LoginRequest
        {
            public string Username { get; set; } = string.Empty;
            public string Password { get; set; } = string.Empty;
        }

        public sealed class ChangePasswordRequest
        {
            public string CurrentPassword { get; set; } = string.Empty;
            public string NewPassword     { get; set; } = string.Empty;
        }

        /// <summary>POST /api/auth/login — Đăng nhập, trả về JWT token.</summary>
        [HttpPost("login")]
        public IActionResult Login([FromBody] LoginRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrWhiteSpace(request.Password))
                return BadRequest(new { message = "Username và password không được để trống." });

            var user = _authService.ValidateUser(request.Username, request.Password);
            if (user == null)
                return Unauthorized(new { message = "Tên đăng nhập hoặc mật khẩu không đúng." });

            var token = _authService.GenerateToken(user);
            return Ok(new
            {
                token,
                userId   = user.UserId,
                username = user.Username,
                role     = user.Role
            });
        }

        /// <summary>POST /api/auth/change-password — Đổi mật khẩu của tài khoản đang đăng nhập.</summary>
        [HttpPost("change-password")]
        [Authorize]
        public IActionResult ChangePassword([FromBody] ChangePasswordRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.CurrentPassword) || string.IsNullOrWhiteSpace(request.NewPassword))
                return BadRequest(new { message = "Vui lòng điền đầy đủ thông tin." });

            if (request.NewPassword.Length < 1)
                return BadRequest(new { message = "Mật khẩu mới không hợp lệ." });

            var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (!int.TryParse(userIdClaim, out var userId))
                return Unauthorized();

            var (success, error) = _authService.ChangePassword(userId, request.CurrentPassword, request.NewPassword);
            if (!success)
                return BadRequest(new { message = error });

            return Ok(new { message = "Đổi mật khẩu thành công." });
        }
    }
}
