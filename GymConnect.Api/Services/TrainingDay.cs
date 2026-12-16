namespace GymConnect.Api.Services;

internal static class TrainingDay
{
    private static readonly TimeZoneInfo Stockholm = TimeZoneInfo.FindSystemTimeZoneById("Europe/Stockholm");

    // Convert local midnight separately, since the UTC offset can change during the day.
    public static DateTime StartUtc(DateTime utcNow)
    {
        var localDate = TimeZoneInfo.ConvertTimeFromUtc(utcNow, Stockholm).Date;
        return TimeZoneInfo.ConvertTimeToUtc(localDate, Stockholm);
    }
}
