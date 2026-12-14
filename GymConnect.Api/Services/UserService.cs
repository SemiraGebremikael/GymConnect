using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using GymConnect.Api.Models;
using GymConnect.Api.Peristence;

namespace GymConnect.Api.Services;

public static class MemberQueries
{
    public static Guid AccountId(this ClaimsPrincipal principal) =>
        Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);

    public static string Clean(string value) =>
        string.Join(" ", value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)).Normalize();

    public static async Task<Gym> FindOrAddGymAsync(this AppDbContext db, Gym gym) =>
        await db.gyms.Where(g =>
            g.Name.Trim().ToLower() == gym.Name.ToLower() &&
            g.Branch.Trim().ToLower() == gym.Branch.ToLower() &&
            g.City.Trim().ToLower() == gym.City.ToLower() &&
            g.Country.Trim().ToLower() == gym.Country.ToLower())
            .OrderBy(g => g.Id).FirstOrDefaultAsync() ?? db.gyms.Add(gym).Entity;

    // Compare all four fields so duplicate gym records from older signups still work.
    public static IQueryable<User> Peers(this AppDbContext db, Guid id) =>
        from me in db.users
        from other in db.users
        where me.Id == id && other.Id != id
            && me.Gym!.Name.Trim().ToLower() == other.Gym!.Name.Trim().ToLower()
            && me.Gym.Branch != ""
            && me.Gym.Branch.Trim().ToLower() == other.Gym.Branch.Trim().ToLower()
            && me.Gym.City.Trim().ToLower() == other.Gym.City.Trim().ToLower()
            && me.Gym.Country.Trim().ToLower() == other.Gym.Country.Trim().ToLower()
        select other;
}
