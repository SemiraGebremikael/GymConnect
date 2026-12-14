using GymConnect.Api.Peristence;
using Microsoft.EntityFrameworkCore;
using GymConnect.Api.Dto;
using GymConnect.Api.Hubs;
using GymConnect.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/message")]
public class MessageController(AppDbContext db, IMessageService messages, IHubContext<ChatHub> hub) : ControllerBase
{
    [HttpPost("SendMessage")]
    public async Task<IActionResult> SendMessage(MessageRequestDto request)
    {
        if (string.IsNullOrWhiteSpace(request.Content) || request.Content.Length > 2000 || !CommunityController.ValidImage(request.Image, 280000))
            return BadRequest();
        var id = User.AccountId();
        try
        {
            var result = await messages.SendMessageAsync(id, request.ReceiverId, request.Content.Trim(), request.Image);
            await hub.Clients.Users(id.ToString(), request.ReceiverId.ToString())
                .SendAsync("ReceiveMessage", result);
            return Ok(result);
        }
        catch (UnauthorizedAccessException) { return Forbid(); }
    }

    [HttpGet("GetConversation")]
    public async Task<IActionResult> GetConversation([FromQuery] GetConversationRequestDto request)
    {
        if (request.Page is < 1 or > 1000000 || request.PageSize is < 1 or > 100)
            return BadRequest();
        try
        {
            return Ok(await messages.GetConversationAsync(User.AccountId(), request.OtherUserId,
                request.Page, request.PageSize));
        }
        catch (UnauthorizedAccessException) { return Forbid(); }
    }

    public record ReadRequest(Guid SenderId, Guid[] MessageIds);

    [HttpPost("read")]
    public async Task<IActionResult> MarkRead(ReadRequest request)
    {
        if (request.MessageIds is not { Length: > 0 and <= 100 }) return BadRequest();
        var id = User.AccountId();
        if (!await db.Peers(id).AnyAsync(u => u.Id == request.SenderId)) return Forbid();

        var visible = db.messages.Where(m => m.ReceiverId == id &&
            m.SenderId == request.SenderId && request.MessageIds.Contains(m.Id));
        // A second tab or a retry must never overwrite the first viewing time.
        var now = DateTime.UtcNow;
        var changed = await visible.Where(m => m.ReadAt == null)
            .ExecuteUpdateAsync(set => set.SetProperty(m => m.ReadAt, now));
        var receipts = await visible.Select(m => new { m.Id, m.ReadAt }).ToListAsync();
        if (changed > 0)
            await hub.Clients.Users(id.ToString(), request.SenderId.ToString())
                .SendAsync("MessagesRead", receipts);
        return Ok(receipts);
    }
}
