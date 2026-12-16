namespace GymConnect.Api.Models;

public class MemberAction
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid Actor { get; set; }
    public Guid Target { get; set; }
    public bool Block { get; set; }
    public string Reason { get; set; } = "";
    public DateTime Created { get; set; } = DateTime.UtcNow;
}

public class Workout
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid Host { get; set; }
    public Guid GymId { get; set; }
    public string Title { get; set; } = "";
    public DateTime Start { get; set; }
    public Guid[] Invited { get; set; } = [];
    public Guid[] Joined { get; set; } = [];
}

public class GroupPost
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid WorkoutId { get; set; }
    public Guid Author { get; set; }
    public string Image { get; set; } = "";
    public bool IsDeparture { get; set; }
    public DateTime Created { get; set; } = DateTime.UtcNow;
    public string Text { get; set; } = "";
}

public class GroupRead
{
    public Guid PostId { get; set; }
    public Guid ReaderId { get; set; }
}

public class TrainingRequest
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid Host { get; set; }
    public Guid GymId { get; set; }
    public Guid? Partner { get; set; }
    public string Title { get; set; } = "";
    public DateTime Start { get; set; }
}
