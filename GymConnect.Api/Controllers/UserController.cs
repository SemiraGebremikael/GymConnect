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
        var members = db.Peers(User.AccountId());
        if (!string.IsNullOrWhiteSpace(query))
            members = members.Where(u => (u.FirstName + " " + u.LastName).ToLower().Contains(query.Trim().ToLower()));
        return Ok(await members.OrderBy(u => u.FirstName).ThenBy(u => u.LastName)
            .Select(u => new { u.Id, FullName = u.FirstName + " " + u.LastName }).ToListAsync());
    }
}
