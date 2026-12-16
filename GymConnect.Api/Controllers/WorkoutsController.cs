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
    public record MoreInvites(Guid[] Members);
    public record Answer(bool Join);
    public record Post(string Text, string Image = "");
    public record ReadPosts(Guid[] PostIds);

    IQueryable<GroupPost> VisiblePosts()
    {
        var peers = db.Peers(Id).Select(u => u.Id);
        return db.Posts.Where(p => p.Author == Id || peers.Contains(p.Author));
    }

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

    [HttpPost("{id:guid}/invite")]
    public async Task<IActionResult> InviteMore(Guid id, MoreInvites input)
    {
        if (input.Members.Length is < 1 or > 20) return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync();
        var w = await db.Workouts.FromSqlInterpolated(
            $"SELECT * FROM \"Workouts\" WHERE \"Id\" = {id} AND \"Host\" = {Id} FOR UPDATE")
            .SingleOrDefaultAsync();
        if (w == null || !await Accessible().AnyAsync(x => x.Id == id)) return Forbid();
        if (w.Start <= DateTime.UtcNow) return BadRequest(new { message = "Passet har redan startat." });
        var ids = input.Members.Distinct().ToArray();
        if (ids.Contains(Id) || await db.Peers(Id).CountAsync(u => ids.Contains(u.Id)) != ids.Length)
            return Forbid();
        if (w.Invited.Intersect(ids).Any())
            return Conflict(new { message = "Någon är redan inbjuden. Gå tillbaka till Gruppträning och välj igen." });
        if (w.Invited.Length + ids.Length > 20)
            return BadRequest(new { message = "Du kan bjuda in högst 20 personer per pass." });
        w.Invited = w.Invited.Concat(ids).ToArray();
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        await Notify(w);
        return Ok(new { });
    }

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] Guid? chat = null)
    {
        var visible = VisiblePosts();
        var today = TrainingDay.StartUtc(DateTime.UtcNow);
        // Keep an open group chat accessible without listing past workouts.
        var rows = await Accessible()
            .Where(w => w.Start >= today || (w.Id == chat && w.Joined.Contains(Id)))
            .OrderBy(w => w.Start).Select(w => new
        {
            Workout = w,
            Unread = w.Joined.Contains(Id) ? visible.Where(p => p.WorkoutId == w.Id)
                .OrderByDescending(p => p.Created).ThenByDescending(p => p.Id).Take(100)
                .Count(p => p.Author != Id && !p.IsDeparture &&
                    !db.GroupReads.Any(r => r.PostId == p.Id && r.ReaderId == Id)) : 0
        }).ToListAsync();
        var peers = await db.Peers(Id).Select(u => u.Id).ToListAsync();
        return Ok(rows.Select(row =>
        {
            var w = row.Workout;
            return new
            {
                row.Unread,
                Archived = w.Start < today,
                Invited = w.Host == Id ? w.Invited.Where(peers.Contains).ToArray() : null,
                Remaining = w.Host == Id ? 20 - w.Invited.Length : (int?)null,
                w.Id,
                w.Title,
                w.Host,
                w.Start,
                Joined = w.Joined.Contains(Id),
                Participants = w.Joined.Where(i => peers.Contains(i) || i == Id)
            };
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
            if (w.Start <= DateTime.UtcNow) return BadRequest(new { message = "Passet har redan startat." });
            w.Joined = w.Joined.Append(Id).Distinct().ToArray();
        }
        else
        {
            if (w.Joined.Contains(Id))
            {
                var name = await db.users.Where(u => u.Id == Id)
                    .Select(u => u.FirstName + " " + u.LastName).SingleAsync();
                db.Posts.Add(new GroupPost
                {
                    WorkoutId = id,
                    Author = Id,
                    IsDeparture = true,
                    Text = $"{name} lämnade gruppen."
                });
                w.Joined = w.Joined.Where(i => i != Id).ToArray();
            }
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
        return Ok(await VisiblePosts().Where(p => p.WorkoutId == id)
            .OrderByDescending(p => p.Created).ThenByDescending(p => p.Id).Take(100)
            .OrderBy(p => p.Created).ThenBy(p => p.Id)
            .Select(p => new
            {
                p.Id,
                p.WorkoutId,
                p.Author,
                p.Text,
                p.Image,
                p.Created,
                p.IsDeparture,
                Unread = p.Author != Id && !p.IsDeparture && !db.GroupReads.Any(r => r.PostId == p.Id && r.ReaderId == Id),
                Seen = p.Author == Id && db.GroupReads.Any(r => r.PostId == p.Id)
            }).ToListAsync());
    }

    [HttpPost("{id:guid}/read")]
    public async Task<IActionResult> Read(Guid id, ReadPosts input)
    {
        if (input.PostIds.Length is < 1 or > 100) return BadRequest();
        if (!await Accessible().AnyAsync(w => w.Id == id && w.Joined.Contains(Id))) return Forbid();
        var visible = await VisiblePosts().Where(p => p.WorkoutId == id && p.Author != Id &&
            !p.IsDeparture && input.PostIds.Contains(p.Id)).Select(p => new { p.Id, p.Author }).ToArrayAsync();
        var ids = visible.Select(p => p.Id).ToArray();
        var changed = await db.Database.ExecuteSqlInterpolatedAsync(
            $"""INSERT INTO "GroupReads" ("PostId", "ReaderId") SELECT "Id", {Id} FROM "Posts" WHERE "Id" = ANY({ids}) ON CONFLICT DO NOTHING""");
        if (changed > 0)
        {
            var users = visible.Select(p => p.Author).Append(Id).Distinct().Select(i => i.ToString()).ToArray();
            await hub.Clients.Users(users).SendAsync("WorkoutsChanged");
        }
        return Ok(ids);
    }

    [HttpPost("{id:guid}/posts")]
    public async Task<IActionResult> Add(Guid id, Post post)
    {
        var w = await Accessible().SingleOrDefaultAsync(x => x.Id == id && x.Joined.Contains(Id));
        if (w == null) return Forbid();
        if ((string.IsNullOrWhiteSpace(post.Text) && post.Image == "") || post.Text.Length > 1000 || !CommunityController.ValidImage(post.Image, 280000)) return BadRequest();
        db.Posts.Add(new GroupPost { Author = Id, WorkoutId = id, Text = post.Text.Trim(), Image = post.Image });
        await db.SaveChangesAsync();
        await Notify(w);
        return Ok(new { });
    }
}
