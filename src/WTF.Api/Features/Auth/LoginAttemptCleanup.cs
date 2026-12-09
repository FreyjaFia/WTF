namespace WTF.Api.Features.Auth;

// Sign-in tries older than 30 days are not read by anything, so they are deleted a few times a day.
public sealed class LoginAttemptCleanup(IServiceScopeFactory scopeFactory, TimeProvider clock, ILogger<LoginAttemptCleanup> logger) : BackgroundService
{
    public static readonly TimeSpan Retention = TimeSpan.FromDays(30);

    private static readonly TimeSpan Every = TimeSpan.FromHours(6);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Every);
        do
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var throttle = scope.ServiceProvider.GetRequiredService<ILoginThrottle>();
                await throttle.DeleteOldAsync(clock.GetUtcNow().UtcDateTime - Retention, stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogWarning(ex, "Could not delete old sign-in tries.");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
