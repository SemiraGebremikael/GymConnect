using GymConnect.Api.Dto;
using GymConnect.Api.Hubs;
using GymConnect.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/message")]
public class MessageController(IMessageService messages, IHubContext<ChatHub> hub) : ControllerBase
{
    [HttpPost("SendMessage")]
    public async Task<IActionResult> SendMessage(MessageRequestDto request)
    {
        if (string.IsNullOrWhiteSpace(request.Content) || request.Content.Length > 2000)
            return BadRequest();
        var id = User.AccountId();
        try
        {
            var result = await messages.SendMessageAsync(id, request.ReceiverId, request.Content.Trim());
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
}
