using GymConnect.Api.Peristence;
using GymConnect.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/user")]
public class UserController(AppDbContext db) : ControllerBase
{
    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var id = User.AccountId();
        var profile = await db.users.Where(u => u.Id == id)
            .Select(u => new { u.Id, FullName = u.FirstName + " " + u.LastName,
                Gym = u.Gym!.Name, u.Gym.City }).SingleOrDefaultAsync();
        return profile == null ? Unauthorized() : Ok(profile);
    }

    [HttpGet("GetAllUsers"), HttpGet("Search")]
    public async Task<IActionResult> Members(string query = "")
    {
        var id = User.AccountId();
        var members = db.Peers(id);
        if (!string.IsNullOrWhiteSpace(query))
            members = members.Where(u => (u.FirstName + " " + u.LastName).ToLower().Contains(query.Trim().ToLower()));
        var inbox = members.Select(u => new
        {
            u.Id,
            FullName = u.FirstName + " " + u.LastName,
            UnreadCount = db.messages.Count(m => m.ReceiverId == id && m.SenderId == u.Id && m.ReadAt == null),
            LastMessage = db.messages.Where(m =>
                    (m.ReceiverId == id && m.SenderId == u.Id) ||
                    (m.SenderId == id && m.ReceiverId == u.Id))
                .OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id)
                .Select(m => new { m.Id, m.SenderId, m.CreatedAt, m.ReadAt,
                    Content = m.Content.Substring(0, 100) })
                .FirstOrDefault()
        });
        return Ok(await inbox.OrderByDescending(u => u.LastMessage != null)
            .ThenByDescending(u => u.LastMessage!.CreatedAt)
            .ThenBy(u => u.FullName).ThenBy(u => u.Id).ToListAsync());
    }
}
