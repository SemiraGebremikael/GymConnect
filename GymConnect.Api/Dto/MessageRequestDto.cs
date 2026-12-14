namespace GymConnect.Api.Dto
{
    public class MessageRequestDto
    {
        public Guid ReceiverId { get; set; }
        public string Image { get; set; } = "";
        public string Content { get; set; } = string.Empty;
    }
}
