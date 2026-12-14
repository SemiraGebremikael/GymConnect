using GymConnect.Api.Models;
namespace GymConnect.Api.Services;

public interface IAuthService
{
    Task RegisterAsync(User user);
    Task<User?> LoginAsync(string email, string password);
}
