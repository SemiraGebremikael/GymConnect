using GymConnect.Api.Models;
using Microsoft.EntityFrameworkCore;
namespace GymConnect.Api.Peristence;

public class AppDbContext :DbContext
{
    public AppDbContext() { }
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<MemberAction> Actions => Set<MemberAction>();
    public DbSet<Workout> Workouts => Set<Workout>();
    public DbSet<TrainingRequest> TrainingRequests => Set<TrainingRequest>();
    public DbSet<GroupRead> GroupReads => Set<GroupRead>();
    public DbSet<GroupPost> Posts => Set<GroupPost>();
    public DbSet<User> users { get; set; }
    public DbSet<Gym> gyms { get; set; }
    public DbSet<Message> messages { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        var requests = modelBuilder.Entity<TrainingRequest>();
        requests.HasIndex(r => r.Start);
        requests.HasIndex(r => new { r.Host, r.Start }).IsUnique();
        requests.HasOne<User>().WithMany().HasForeignKey(r => r.Host).OnDelete(DeleteBehavior.Cascade);
        requests.HasOne<User>().WithMany().HasForeignKey(r => r.Partner).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<MemberAction>().HasIndex(a => new { a.Actor, a.Target, a.Block });
        modelBuilder.Entity<GroupRead>().HasKey(r => new { r.PostId, r.ReaderId });
        modelBuilder.Entity<GroupRead>().HasOne<GroupPost>().WithMany().HasForeignKey(r => r.PostId);
        modelBuilder.Entity<GroupRead>().HasOne<User>().WithMany().HasForeignKey(r => r.ReaderId);
        modelBuilder.Entity<GroupPost>().HasOne<Workout>().WithMany().HasForeignKey(p => p.WorkoutId);
        modelBuilder.Entity<GroupPost>().HasIndex(p => new { p.WorkoutId, p.Created });
        modelBuilder.Entity<Message>().HasIndex(m => new { m.ReceiverId, m.SenderId, m.CreatedAt });


        modelBuilder.Entity<User>()
         .HasOne(u => u.Gym)
         .WithMany(g => g.Users)
         .HasForeignKey(u => u.GymId)
         .OnDelete(DeleteBehavior.Cascade);


        modelBuilder.Entity<Message>()
        .HasOne(m => m.Sender)
        .WithMany(u => u.SentMessages)
        .HasForeignKey(m => m.SenderId)
        .OnDelete(DeleteBehavior.Restrict);

       
        modelBuilder.Entity<Message>()
            .HasOne(m => m.Receiver)
            .WithMany(u => u.ReceivedMessages)
            .HasForeignKey(m => m.ReceiverId)
            .OnDelete(DeleteBehavior.Restrict);
    }

 

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
    {
        if (!optionsBuilder.IsConfigured)
        {
            // Läs connection string från appsettings.json
            var config = new ConfigurationBuilder()
                .SetBasePath(AppContext.BaseDirectory)
                .AddJsonFile("appsettings.json")
                .Build();

            var connectionString = config.GetConnectionString("DefaultConnection");
            optionsBuilder.UseNpgsql(connectionString);
        }
    }
}
