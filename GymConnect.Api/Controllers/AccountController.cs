using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using GymConnect.Api.Peristence;
using GymConnect.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace GymConnect.Api.Controllers;

[ApiController, Route("api/account"), EnableRateLimiting("account")]
public class AccountController(AppDbContext db, IConfiguration config, IWebHostEnvironment env) : ControllerBase
{
    static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    public record Address(string Email);
    public record Code(string Value, string Password = "");
    public record Removal(string Password);

    [AllowAnonymous, HttpPost("forgot")]
    public Task<IActionResult> Forgot(Address input) => Send(input.Email.Trim().ToLowerInvariant());

    [HttpPost("verify")]
    public Task<IActionResult> Verify() => Send(null);

    async Task<IActionResult> Send(string? email)
    {
        if (string.IsNullOrEmpty(config["Mail:Host"]) || string.IsNullOrEmpty(config["Mail:From"]))
            return BadRequest(new { message = "E-posttjänsten är inte ansluten ännu." });
        var user = email == null ? await db.users.FindAsync(User.AccountId())
            : await db.users.SingleOrDefaultAsync(u => u.Email.ToLower() == email);
        if (user == null || user.CodeExpires > DateTime.UtcNow.AddMinutes(14)) return Ok(new { });
        var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        var purpose = email == null ? "verify" : "reset";
        var codeHash = Hash(purpose + code);
        var expires = DateTime.UtcNow.AddMinutes(15);
        var updated = await db.users.Where(u => u.Id == user.Id && (u.CodeExpires == null || u.CodeExpires <= DateTime.UtcNow.AddMinutes(14)))
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.CodeHash, codeHash).SetProperty(u => u.CodeExpires, expires));
        if (updated != 1) return Ok(new { });
        try
        {
            using var smtp = new SmtpClient(config["Mail:Host"]!, config.GetValue("Mail:Port", 587))
            {
                EnableSsl = !(env.IsDevelopment() && config["Mail:Host"] == "127.0.0.1")
            };
            if (config["Mail:User"] is string login)
                smtp.Credentials = new NetworkCredential(login, config["Mail:Password"]);
            using var mail = new MailMessage(config["Mail:From"]!, new MailAddress(user.Email).Address,
                email == null ? "GymConnect – bekräfta din e-post" : "GymConnect – återställ lösenord",
                $"Din engångskod gäller i 15 minuter.\n\n{code}\n\nDela aldrig koden med någon.");
            await smtp.SendMailAsync(mail);
        }
        catch (Exception ex) when (ex is SmtpException or FormatException or InvalidOperationException)
        {
            await db.users.Where(u => u.Id == user.Id && u.CodeHash == codeHash)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.CodeHash, (string?)null).SetProperty(u => u.CodeExpires, (DateTime?)null));
            if (email == null) return BadRequest(new { message = "Kunde inte skicka e-post." });
        }
        return Ok(new { });
    }

    [AllowAnonymous, HttpPost("reset")]
    public async Task<IActionResult> Reset(Code input)
    {
        if (string.IsNullOrWhiteSpace(input.Password) || input.Password.Length < 8 || Encoding.UTF8.GetByteCount(input.Password) > 72)
            return BadRequest(new { message = "Välj minst 8 tecken och högst 72 byte." });
        var hash = Hash("reset" + input.Value.Trim());
        var valid = db.users.Where(u => u.CodeHash == hash && u.CodeExpires > DateTime.UtcNow);
        if (!await valid.AnyAsync()) return InvalidCode();
        var password = BCrypt.Net.BCrypt.HashPassword(input.Password);
        var stamp = Guid.NewGuid();
        var count = await valid.ExecuteUpdateAsync(s => s.SetProperty(u => u.PasswordHash, password)
            .SetProperty(u => u.SessionId, stamp).SetProperty(u => u.EmailVerified, true)
            .SetProperty(u => u.CodeHash, (string?)null).SetProperty(u => u.CodeExpires, (DateTime?)null));
        return count == 1 ? Ok(new { }) : InvalidCode();
    }

    IActionResult InvalidCode() => BadRequest(new { message = "Koden är fel eller har gått ut." });

    [HttpPost("confirm")]
    public async Task<IActionResult> Confirm(Code input)
    {
        var id = User.AccountId();
        var hash = Hash("verify" + input.Value.Trim());
        var count = await db.users.Where(u => u.Id == id && u.CodeHash == hash && u.CodeExpires > DateTime.UtcNow)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.EmailVerified, true)
                .SetProperty(u => u.CodeHash, (string?)null).SetProperty(u => u.CodeExpires, (DateTime?)null));
        return count == 1 ? Ok(new { }) : InvalidCode();
    }

    [HttpPost("delete")]
    public async Task<IActionResult> Delete(Removal input)
    {
        var id = User.AccountId();
        var me = await db.users.SingleAsync(u => u.Id == id);
        if (!BCrypt.Net.BCrypt.Verify(input.Password, me.PasswordHash))
            return BadRequest(new { message = "Fel lösenord." });
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.messages.Where(m => m.SenderId == id || m.ReceiverId == id).ExecuteDeleteAsync();
        await db.Actions.Where(a => a.Actor == id || a.Target == id).ExecuteDeleteAsync();
        await db.Posts.Where(p => p.Author == id).ExecuteDeleteAsync();
        await db.Workouts.Where(w => w.Host == id).ExecuteDeleteAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE \"Workouts\" SET \"Invited\" = array_remove(\"Invited\", {id}), \"Joined\" = array_remove(\"Joined\", {id}) WHERE {id} = ANY(\"Invited\")");
        db.users.Remove(me);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { });
    }
}
