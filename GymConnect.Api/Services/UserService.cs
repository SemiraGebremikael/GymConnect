using System.Security.Claims;
using GymConnect.Api.Models;
using GymConnect.Api.Peristence;

namespace GymConnect.Api.Services;

public static class MemberQueries
{
    public static Guid AccountId(this ClaimsPrincipal principal) =>
        Guid.Parse(principal.FindFirstValue(ClaimTypes.NameIdentifier)!);

    // Compare all three fields so duplicate gym records from older signups still work.
    public static IQueryable<User> Peers(this AppDbContext db, Guid id) =>
        from me in db.users
        from other in db.users
        where me.Id == id && other.Id != id
            && me.Gym!.Name.Trim().ToLower() == other.Gym!.Name.Trim().ToLower()
            && me.Gym.City.Trim().ToLower() == other.Gym.City.Trim().ToLower()
            && me.Gym.Country.Trim().ToLower() == other.Gym.Country.Trim().ToLower()
        select other;
}
