using System.Linq;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/users")]
    [Authorize(Roles = "admin")]
    public class UsersController : ControllerBase
    {
        private readonly AuthService _authService;

        public UsersController(AuthService authService) => _authService = authService;

        public sealed class CreateTeacherRequest
        {
            public string Username { get; set; } = string.Empty;
        }

        /// <summary>GET /api/users — Danh sách tài khoản teacher (admin only).</summary>
        [HttpGet]
        public IActionResult GetTeachers()
        {
            var teachers = _authService.GetTeachers();
            return Ok(teachers.Select(u => new
            {
                u.UserId,
                u.Username,
                u.Role,
                u.CreatedAt
            }));
        }

        /// <summary>POST /api/users — Tạo tài khoản teacher mới (mật khẩu mặc định "1").</summary>
        [HttpPost]
        public IActionResult Create([FromBody] CreateTeacherRequest req)
        {
            if (string.IsNullOrWhiteSpace(req.Username))
                return BadRequest(new { message = "Username không được để trống." });

            var user = _authService.CreateTeacher(req.Username.Trim());
            if (user == null)
                return Conflict(new { message = "Tên đăng nhập đã tồn tại." });

            return CreatedAtAction(nameof(GetTeachers), null, new
            {
                user.UserId,
                user.Username,
                user.Role
            });
        }

        /// <summary>DELETE /api/users/{id} — Xóa tài khoản teacher.</summary>
        [HttpDelete("{id:int}")]
        public IActionResult Delete(int id)
        {
            // Không cho xóa chính tài khoản admin đang đăng nhập
            var currentId = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
            if (currentId == id.ToString())
                return BadRequest(new { message = "Không thể xóa tài khoản đang đăng nhập." });

            var deleted = _authService.DeleteUser(id);
            if (!deleted)
                return NotFound(new { message = "Tài khoản không tồn tại." });

            return NoContent();
        }

        /// <summary>POST /api/users/{id}/reset-password — Reset mật khẩu về "1".</summary>
        [HttpPost("{id:int}/reset-password")]
        public IActionResult ResetPassword(int id)
        {
            var reset = _authService.ResetPassword(id);
            if (!reset)
                return NotFound(new { message = "Tài khoản không tồn tại." });

            return Ok(new { message = "Mật khẩu đã được reset về '1'." });
        }
    }
}
