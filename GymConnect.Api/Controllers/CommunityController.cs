using GymConnect.Api.Models;
using GymConnect.Api.Services;
using GymConnect.Api.Peristence;
using GymConnect.Api.Hubs;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/community")]
public class CommunityController(AppDbContext db, IHubContext<ChatHub> hub) : ControllerBase
{
    Guid Id => User.AccountId();
    public static bool ValidImage(string image, int limit)
    {
        if (image == "") return true;
        if (image == null) return false;
        const string prefix = "data:image/jpeg;base64,";
        if (image.Length > limit || !image.StartsWith(prefix, StringComparison.Ordinal)) return false;
        return Convert.TryFromBase64String(image[prefix.Length..], new byte[image.Length], out var n)
            && n > 10 && image.StartsWith(prefix + "/9j/");
    }

    public record Details(string FirstName, string LastName, string Bio, string Photo, string Level,
        string Goal, string Schedule, bool Seeking, bool ShowOnline);

    [HttpPost("profile")]
    public async Task<IActionResult> Profile(Details input)
    {
        if (string.IsNullOrWhiteSpace(input.FirstName) || string.IsNullOrWhiteSpace(input.LastName)
            || new[] { input.FirstName, input.LastName, input.Level, input.Goal, input.Schedule }.Any(v => v.Length > 100)
            || input.Bio.Length > 350 || !ValidImage(input.Photo, 32000))
            return BadRequest(new { message = "Kontrollera namn, profiltext och bildstorlek." });
        var me = await db.users.SingleAsync(u => u.Id == Id);
        me.FirstName = input.FirstName.Trim();
        me.LastName = input.LastName.Trim();
        me.Bio = input.Bio.Trim();
        me.Photo = input.Photo;
        me.Level = input.Level;
        me.Goal = input.Goal;
        me.Schedule = input.Schedule;
        me.Seeking = input.Seeking;
        me.ShowOnline = input.ShowOnline;
        me.ActiveAt = input.ShowOnline ? DateTime.UtcNow : null;
        await db.SaveChangesAsync();
        return Ok(new { });
    }

    [HttpGet("blocks")]
    public async Task<IActionResult> Blocks() => Ok(await (
        from a in db.Actions
        join u in db.users on a.Target equals u.Id
        where a.Actor == Id && a.Block
        select new { u.Id, FullName = u.FirstName + " " + u.LastName }
    ).ToListAsync());

    public record ActionInput(Guid Target, string Action, string Reason = "");
    [HttpPost("action")]
    public async Task<IActionResult> Act(ActionInput input)
    {
        var id = Id;
        if (input.Action == "unblock")
        {
            await db.Actions.Where(a => a.Actor == id && a.Target == input.Target && a.Block).ExecuteDeleteAsync();
            return Ok(new { });
        }
        if (!await db.Peers(id).AnyAsync(u => u.Id == input.Target)) return Forbid();
        if (input.Action != "block" && (input.Action != "report" || string.IsNullOrWhiteSpace(input.Reason) || input.Reason.Length > 500))
            return BadRequest(new { message = "Ange en anledning." });
        db.Actions.Add(new MemberAction
        {
            Actor = id,
            Target = input.Target,
            Block = input.Action == "block",
            Reason = input.Action == "report" ? input.Reason.Trim() : ""
        });
        await db.SaveChangesAsync();
        if (input.Action == "block")
            await hub.Clients.Users(id.ToString(), input.Target.ToString()).SendAsync("MembersChanged");
        return Ok(new { });
    }

    [HttpPost("typing")]
    public async Task<IActionResult> Typing(ActionInput input)
    {
        if (!await db.Peers(Id).AnyAsync(u => u.Id == input.Target)) return Forbid();
        await hub.Clients.User(input.Target.ToString()).SendAsync("Typing", Id);
        return Ok(new { });
    }
}
