using GymConnect.Api.Models;
using GymConnect.Api.Hubs;
using Microsoft.AspNetCore.SignalR;
using GymConnect.Api.Peristence;
using GymConnect.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/user")]
public class UserController(AppDbContext db, IConfiguration config) : ControllerBase
{
    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var id = User.AccountId();
        var profile = await db.users.Where(u => u.Id == id)
            .Select(u => new { u.Id, u.FirstName, u.LastName, u.Bio, u.Photo, u.Level, u.Goal, u.Schedule,
                u.Seeking, u.ShowOnline, u.EmailVerified, FullName = u.FirstName + " " + u.LastName,
                Gym = u.Gym!.Name, u.Gym.Branch, u.Gym.City, u.Gym.Country, u.NextGymChangeAt }).SingleOrDefaultAsync();
        return profile == null ? Unauthorized() : Ok(profile);
    }

    public record GymChange(string Name, string City, string Branch, bool Confirmed);

    [HttpPost("gym")]
    public async Task<IActionResult> ChangeGym(GymChange request, [FromServices] IHubContext<ChatHub> hub)
    {
        if (!request.Confirmed)
            return BadRequest(new { message = "Bekräfta att du vill byta gym." });
        if (new[] {request.Name, request.City, request.Branch}
            .Any(s => string.IsNullOrWhiteSpace(s) || s.Length > 100))
            return BadRequest(new { message = "Ange gym, ort och område med högst 100 tecken per fält." });

        var id = User.AccountId();
        await using var tx = await db.Database.BeginTransactionAsync();
        // Serialize simultaneous changes for this account, including from other devices.
        var user = await db.users.FromSqlInterpolated($"SELECT * FROM users WHERE id = {id} FOR UPDATE")
            .SingleOrDefaultAsync();
        if (user == null) return Unauthorized();
        var now = DateTime.UtcNow;
        await db.Entry(user).Reference(u => u.Gym).LoadAsync();
        var current = user.Gym!;
        var target = new Gym {
            Name = MemberQueries.Clean(request.Name), City = MemberQueries.Clean(request.City),
            Branch = MemberQueries.Clean(request.Branch), Country = current.Country
        };
        static bool Same(string a, string b) =>
            string.Equals(MemberQueries.Clean(a), b, StringComparison.OrdinalIgnoreCase);
        MemberQueries.ApplyAreaAlias(target,config);
        var nameChanged = !Same(current.Name, target.Name);
        if (nameChanged && user.NextGymChangeAt > now)
            return Conflict(new { message = "Du kan bara ändra gymnamnet en gång var tredje månad.", user.NextGymChangeAt });

        if (!nameChanged && Same(current.City, target.City) && Same(current.Branch, target.Branch))
            return BadRequest(new { message = "Du har redan valt det här gymmet i det här området." });

        if (!nameChanged) target.Name = current.Name;
        user.Gym = await db.FindOrAddGymAsync(target);
        await db.TrainingRequests.Where(r => r.Host == id || r.Partner == id).ExecuteDeleteAsync();
        if (nameChanged) user.NextGymChangeAt = now.AddMonths(3);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        await hub.Clients.User(id.ToString()).SendAsync("GymChanged");
        return await Me();
    }

    [HttpGet("GetAllUsers"), HttpGet("Search")]
    public async Task<IActionResult> Members(string query = "")
    {
        var id = User.AccountId();
        await db.users.Where(u => u.Id == id && u.ShowOnline)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.ActiveAt, DateTime.UtcNow));
        var members = db.Peers(id);
        if (!string.IsNullOrWhiteSpace(query))
            members = members.Where(u => (u.FirstName + " " + u.LastName).ToLower().Contains(query.Trim().ToLower()));
        var inbox = members.Select(u => new
        {
            u.Id, u.Goal, u.Level, u.Schedule, u.Seeking, u.Bio, u.Photo,
            Online = u.ShowOnline && u.ActiveAt > DateTime.UtcNow.AddSeconds(-45),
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
