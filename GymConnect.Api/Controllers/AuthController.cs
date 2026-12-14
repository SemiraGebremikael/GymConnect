using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Text;
using GymConnect.Api.Dto;
using GymConnect.Api.Models;
using GymConnect.Api.Services;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace GymConnect.Api.Controllers;

[ApiController, AllowAnonymous, Route("api/auth"), Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("login")]
public class AuthController(IAuthService auth) : ControllerBase
{
    public record LoginRequest([Required, EmailAddress] string Email, [Required] string Password);

    [HttpPost("login")]
    public async Task<IActionResult> Login(LoginRequest request)
    {
        var user = await auth.LoginAsync(request.Email.Trim().ToLowerInvariant(), request.Password);
        return user == null ? Unauthorized() : Session(user);
    }

    [HttpPost("register")]
    public async Task<IActionResult> Register(RegisterRequestDto request)
    {
        if (string.IsNullOrWhiteSpace(request.Gym?.Branch) || request.Gym.Branch.Length > 100)
            return BadRequest(new { message = "Ange området eller gatan där du tränar." });
        if (request.Gym is not { } gym ||
            new[] { request.FirstName, request.LastName, gym.Name, gym.City, gym.Country }
                .Any(s => string.IsNullOrWhiteSpace(s) || s.Length > 100) ||
            !new EmailAddressAttribute().IsValid(request.Email) ||
            request.Password.Length < 8 || Encoding.UTF8.GetByteCount(request.Password) > 72)
            return BadRequest(new { message = "Kontrollera uppgifterna och välj ett lösenord på minst 8 tecken (max 72 byte)." });

        var user = new User
        {
            FirstName = request.FirstName.Trim(), LastName = request.LastName.Trim(),
            Email = request.Email.Trim().ToLowerInvariant(), PasswordHash = request.Password,
            Gym = new Gym
            {
                Name = MemberQueries.Clean(gym.Name), Branch = MemberQueries.Clean(gym.Branch),
                City = MemberQueries.Clean(gym.City), Country = MemberQueries.Clean(gym.Country)
            }
        };
        try { await auth.RegisterAsync(user); }
        catch (ArgumentException ex) { return Conflict(new { message = ex.Message }); }
        return Session(user);
    }

    private IActionResult Session(User account)
    {
        var identity = new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, account.Id.ToString()), new Claim("session", account.SessionId.ToString()) },
            BearerTokenDefaults.AuthenticationScheme);
        return SignIn(new ClaimsPrincipal(identity), BearerTokenDefaults.AuthenticationScheme);
    }
}
