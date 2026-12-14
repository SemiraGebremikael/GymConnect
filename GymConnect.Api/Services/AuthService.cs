using GymConnect.Api.Models;
using GymConnect.Api.Peristence;
using Microsoft.EntityFrameworkCore;

namespace GymConnect.Api.Services;

public class AuthService(AppDbContext db) : IAuthService
{
    public async Task RegisterAsync(User user)
    {
        // Older versions created one gym row per signup. Reuse an existing branch.
        var gym = user.Gym!;
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(user.PasswordHash);
        await using var transaction = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("LOCK TABLE users, gyms IN SHARE ROW EXCLUSIVE MODE");
        if (await db.users.AnyAsync(u => u.Email.Trim().ToLower() == user.Email))
            throw new ArgumentException("E-postadressen används redan.");

        user.Gym = await db.gyms.Where(g =>
            g.Name.Trim().ToLower() == gym.Name.ToLower() &&
            g.City.Trim().ToLower() == gym.City.ToLower() &&
            g.Country.Trim().ToLower() == gym.Country.ToLower())
            .OrderBy(g => g.Id).FirstOrDefaultAsync() ?? gym;
        db.users.Add(user);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
    }

    public async Task<User?> LoginAsync(string email, string password)
    {
        var user = await db.users.FirstOrDefaultAsync(u => u.Email.Trim().ToLower() == email);
        return user != null && BCrypt.Net.BCrypt.Verify(password, user.PasswordHash) ? user : null;
    }
}
