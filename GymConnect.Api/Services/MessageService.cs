using GymConnect.Api.Dtos;
using GymConnect.Api.Mappings;
using GymConnect.Api.Models;
using GymConnect.Api.Peristence;
using Microsoft.EntityFrameworkCore;
using System.Reflection;

namespace GymConnect.Api.Services
{
    public class MessageService : IMessageService
    {
        private readonly AppDbContext _context;

        public MessageService(AppDbContext context)
        {
            _context = context;
        }

        public async Task<MessageResponseDto> SendMessageAsync(Guid senderId, Guid receiverId, string content, string image)
        {
            if (!await _context.Peers(senderId).AnyAsync(u => u.Id == receiverId))
                throw new UnauthorizedAccessException();

            var message = new Message
            {
                SenderId = senderId,
                ReceiverId = receiverId,
                Content = content, Image = image,
                CreatedAt = DateTime.UtcNow
            };

            _context.messages.Add(message);
            await _context.SaveChangesAsync();

            var fullMessage = await _context.messages
                .Include(m => m.Sender)
                .Include(m => m.Receiver)
                .FirstAsync(m => m.Id == message.Id);

            return fullMessage.ToDto();
        }

        public async Task<IEnumerable<MessageResponseDto>> GetConversationAsync(Guid userId, Guid otherUserId, int page, int pageSize)
        {
            if (!await _context.Peers(userId).AnyAsync(u => u.Id == otherUserId))
                throw new UnauthorizedAccessException();

            var messages = await _context.messages
                .Include(m => m.Sender)
                .Include(m => m.Receiver)
                .Where(m =>
                    (m.SenderId == userId && m.ReceiverId == otherUserId) ||
                    (m.SenderId == otherUserId && m.ReceiverId == userId))
                .OrderByDescending(m => m.CreatedAt)
                .ThenByDescending(m => m.Id)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .ToListAsync();

            return messages.Select(m => m.ToDto());
        }
    }
}
