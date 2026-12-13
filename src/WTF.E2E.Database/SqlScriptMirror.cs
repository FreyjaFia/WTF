using Microsoft.Data.SqlClient;
using System.Text.RegularExpressions;

namespace WTF.Database.Mirror;

// The test databases are built from the EF model, so the defaults and backfills that a tools/sql script adds on top of the
// tables (default rows, plan grants, "existing shops count as set up") do not exist in them. Listing the script here runs
// the real script against the new database, so tests see what production sees. Scripts are idempotent, so running one on
// a database whose tables EF already made is safe.
//
// Add a script name to Mirrored in the same task that adds a script with a default row, a grant or a backfill.
// Shared by src/WTF.E2E.Database (Playwright database) and src/WTF.Tests (linked file).
internal static class SqlScriptMirror
{
    public static readonly string[] Mirrored =
    [
        "20270107_add_refund_reasons_and_order_refunds.sql",
        "20270108_add_void_approval.sql",
        "20270109_add_item_branch_stocked.sql",
        "20270110_add_notification_branch.sql",
    ];

    public static async Task ApplyAsync(string connectionString, IEnumerable<string>? scripts = null)
    {
        var folder = FindSqlFolder();
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync();

        foreach (var name in scripts ?? Mirrored)
        {
            var text = await File.ReadAllTextAsync(Path.Combine(folder, name));
            foreach (var batch in Regex.Split(text, @"^\s*GO\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase))
            {
                if (string.IsNullOrWhiteSpace(batch))
                {
                    continue;
                }

                await using var command = connection.CreateCommand();
                command.CommandText = batch;
                command.CommandTimeout = 120;
                await command.ExecuteNonQueryAsync();
            }
        }
    }

    public static string FindSqlFolder()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "tools", "sql");
            if (Directory.Exists(candidate))
            {
                return candidate;
            }

            directory = directory.Parent;
        }

        throw new DirectoryNotFoundException("tools/sql was not found above the output folder.");
    }
}
