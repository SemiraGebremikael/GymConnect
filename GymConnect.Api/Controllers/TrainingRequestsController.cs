using GymConnect.Api.Hubs;
using GymConnect.Api.Models;
using GymConnect.Api.Peristence;
using GymConnect.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/training-requests")]
public class TrainingRequestsController(AppDbContext db, IHubContext<ChatHub> hub) : ControllerBase
{
    public record CreateRequest(string Title, DateTimeOffset Start);
    Guid Id => User.AccountId();

    IQueryable<TrainingRequest> Visible()
    {
        var peers = db.Peers(Id).Select(u => u.Id);
        var today = TrainingDay.StartUtc(DateTime.UtcNow);
        return db.TrainingRequests.Where(r => r.Start >= today &&
            db.users.Any(u => u.Id == r.Host && u.GymId == r.GymId) &&
            (r.Host == Id ? r.Partner == null || peers.Contains(r.Partner.Value)
                          : peers.Contains(r.Host) && (r.Partner == null || r.Partner == Id)));
    }

    async Task Notify()
    {
        var users = await db.Peers(Id).Select(u => u.Id).ToListAsync();
        await hub.Clients.Users(users.Append(Id).Select(i => i.ToString()).ToArray())
            .SendAsync("TrainingRequestsChanged");
    }

    [HttpGet]
    public async Task<IActionResult> List() => Ok(await Visible().OrderBy(r => r.Start)
        .Select(r => new { r.Id, r.Title, r.Start, r.Host, r.Partner }).ToListAsync());

    [HttpPost]
    public async Task<IActionResult> Create(CreateRequest input)
    {
        if (string.IsNullOrWhiteSpace(input.Title) || input.Title.Length > 80 || input.Start <= DateTimeOffset.UtcNow)
            return BadRequest(new { message = "Ange ett pass och en tid i framtiden." });
        var gym = await db.users.Where(u => u.Id == Id && u.Gym!.Branch != "")
            .Select(u => (Guid?)u.GymId).SingleOrDefaultAsync();
        if (gym == null) return Forbid();
        var request = new TrainingRequest
        {
            Host = Id, GymId = gym.Value, Title = input.Title.Trim(), Start = input.Start.UtcDateTime
        };
        db.TrainingRequests.Add(request);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException e) when (e.InnerException is Npgsql.PostgresException { SqlState: "23505" })
        {
            return Conflict(new { message = "Du har redan lagt upp ett pass den tiden." });
        }
        await Notify();
        return Ok(new { request.Id });
    }

    [HttpPost("{id:guid}/accept")]
    public async Task<IActionResult> Accept(Guid id)
    {
        // Claim the single place in one conditional UPDATE, even for simultaneous clicks.
        var changed = await Visible().Where(r => r.Id == id && r.Host != Id && r.Partner == null && r.Start > DateTime.UtcNow)
            .ExecuteUpdateAsync(set => set.SetProperty(r => r.Partner, Id));
        if (changed == 0) return Conflict(new { message = "Platsen är inte längre ledig." });
        await Notify();
        return Ok(new { });
    }

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id)
    {
        var changed = await db.TrainingRequests.Where(r => r.Id == id && (r.Host == Id || r.Partner == Id))
            .ExecuteDeleteAsync();
        if (changed == 0) return Forbid();
        await Notify();
        return Ok(new { });
    }
}
