using GymConnect.Api.Models;
using GymConnect.Api.Peristence;
using GymConnect.Api.Services;
using GymConnect.Api.Hubs;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/workouts")]
public class WorkoutsController(AppDbContext db, IHubContext<ChatHub> hub) : ControllerBase
{
    Guid Id => User.AccountId();
    public record Invite(string Title, DateTimeOffset Start, Guid[] Members);
    public record Answer(bool Join);
    public record Post(string Text);

    IQueryable<Workout> Accessible()
    {
        var id = Id;
        var hosts = db.Peers(id).Select(u => u.Id);
        return db.Workouts.Where(w => (w.Host == id || (w.Invited.Contains(id) && hosts.Contains(w.Host)))
            && db.users.Any(u => u.Id == w.Host && u.GymId == w.GymId));
    }

    Task Notify(Workout w) => hub.Clients.Users(w.Invited.Append(w.Host).Select(i => i.ToString()).ToArray())
        .SendAsync("WorkoutsChanged");

    [HttpPost]
    public async Task<IActionResult> Create(Invite input)
    {
        if (input.Members.Length is < 1 or > 20 || string.IsNullOrWhiteSpace(input.Title)
            || input.Title.Length > 80 || input.Start <= DateTimeOffset.UtcNow)
            return BadRequest(new { message = "Välj en aktivitet, en framtida tid och 1–20 personer." });
        var ids = input.Members.Distinct().ToArray();
        if (await db.Peers(Id).CountAsync(u => ids.Contains(u.Id)) != ids.Length) return Forbid();
        var gym = await db.users.Where(u => u.Id == Id).Select(u => u.GymId).SingleAsync();
        var workout = new Workout
        {
            Host = Id,
            GymId = gym,
            Title = input.Title.Trim(),
            Start = input.Start.UtcDateTime,
            Invited = ids,
            Joined = [Id]
        };
        db.Workouts.Add(workout);
        await db.SaveChangesAsync();
        await Notify(workout);
        return Ok(new { workout.Id });
    }

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var rows = await Accessible().OrderBy(w => w.Start).ToListAsync();
        var peers = await db.Peers(Id).Select(u => u.Id).ToListAsync();
        return Ok(rows.Select(w => new
        {
            w.Id,
            w.Title,
            w.Host,
            w.Start,
            Joined = w.Joined.Contains(Id),
            Participants = w.Joined.Where(i => peers.Contains(i) || i == Id)
        }));
    }

    [HttpPost("{id:guid}/answer")]
    public async Task<IActionResult> Respond(Guid id, Answer answer)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var w = await db.Workouts.FromSqlInterpolated($"SELECT * FROM \"Workouts\" WHERE \"Id\" = {id} FOR UPDATE")
            .SingleOrDefaultAsync();
        if (w == null || !await Accessible().AnyAsync(x => x.Id == id)) return Forbid();
        if (w.Host == Id)
        {
            if (answer.Join) return BadRequest();
            db.Workouts.Remove(w);
        }
        else if (answer.Join)
        {
            if (w.Start < DateTime.UtcNow) return BadRequest(new { message = "Passet har redan startat." });
            w.Joined = w.Joined.Append(Id).Distinct().ToArray();
        }
        else
        {
            w.Joined = w.Joined.Where(i => i != Id).ToArray();
            w.Invited = w.Invited.Where(i => i != Id).ToArray();
        }
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        await Notify(w);
        return Ok(new { });
    }

    [HttpGet("{id:guid}/posts")]
    public async Task<IActionResult> Posts(Guid id)
    {
        if (!await Accessible().AnyAsync(w => w.Id == id && w.Joined.Contains(Id))) return Forbid();
        var peers = db.Peers(Id).Select(u => u.Id);
        return Ok(await db.Posts.Where(p => p.WorkoutId == id && (p.Author == Id || peers.Contains(p.Author)))
            .OrderByDescending(p => p.Created).Take(100).OrderBy(p => p.Created).ToListAsync());
    }

    [HttpPost("{id:guid}/posts")]
    public async Task<IActionResult> Add(Guid id, Post post)
    {
        var w = await Accessible().SingleOrDefaultAsync(x => x.Id == id && x.Joined.Contains(Id));
        if (w == null) return Forbid();
        if (string.IsNullOrWhiteSpace(post.Text) || post.Text.Length > 1000) return BadRequest();
        db.Posts.Add(new GroupPost { Author = Id, WorkoutId = id, Text = post.Text.Trim() });
        await db.SaveChangesAsync();
        await Notify(w);
        return Ok(new { });
    }
}
