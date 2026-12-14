using GymConnect.Api.Models;
using GymConnect.Api.Hubs;
using Microsoft.AspNetCore.SignalR;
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
                Gym = u.Gym!.Name, u.Gym.City, u.Gym.Country, u.NextGymChangeAt }).SingleOrDefaultAsync();
        return profile == null ? Unauthorized() : Ok(profile);
    }

    public record GymChange(string Name, bool Confirmed);

    [HttpPost("gym")]
    public async Task<IActionResult> ChangeGym(GymChange request, [FromServices] IHubContext<ChatHub> hub)
    {
        if (!request.Confirmed)
            return BadRequest(new { message = "Bekräfta att du vill byta gym." });
        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > 100)
            return BadRequest(new { message = "Ange ett gymnamn med högst 100 tecken." });

        var id = User.AccountId();
        await using var tx = await db.Database.BeginTransactionAsync();
        // Serialize simultaneous changes for this account, including from other devices.
        var user = await db.users.FromSqlInterpolated($"SELECT * FROM users WHERE id = {id} FOR UPDATE")
            .SingleOrDefaultAsync();
        if (user == null) return Unauthorized();
        var now = DateTime.UtcNow;
        if (user.NextGymChangeAt > now)
            return Conflict(new { message = "Du kan bara byta gym en gång var tredje månad.", user.NextGymChangeAt });

        await db.Entry(user).Reference(u => u.Gym).LoadAsync();
        var current = user.Gym!;
        var name = request.Name.Trim();
        if (string.Equals(name, current.Name.Trim(), StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { message = "Du har redan valt det här gymmet." });

        // Change only this membership. Other members keep their existing gym.
        user.Gym = await db.FindOrAddGymAsync(new Gym { Name = name, City = current.City, Country = current.Country });
        user.NextGymChangeAt = now.AddMonths(3);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        await hub.Clients.User(id.ToString()).SendAsync("GymChanged");
        return await Me();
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
