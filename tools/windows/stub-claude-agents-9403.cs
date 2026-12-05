// kosmos#9403: a stand-in for `claude agents --json`, for tools/windows/restart-lag-9403.js on a GitHub-hosted runner.
// It waits STUB_DELAY_MS (so a read that holds the board's thread shows as that much event-loop lag), appends one line
// to STUB_LOG (so the script can count real runs), then prints the file STUB_AGENTS_JSON names. Built there with the
// .NET Framework's csc.exe, as tools/windows/KosmosLauncher.cs is.
using System;
using System.IO;
using System.Threading;

class StubClaudeAgents
{
    static int Main(string[] args)
    {
        if (args.Length < 1 || args[0] != "agents") { Console.Error.WriteLine("stub: only `agents --json`"); return 2; }
        int ms;
        if (!int.TryParse(Environment.GetEnvironmentVariable("STUB_DELAY_MS") ?? "", out ms)) ms = 500;
        Thread.Sleep(ms);
        string log = Environment.GetEnvironmentVariable("STUB_LOG");
        if (!string.IsNullOrEmpty(log)) File.AppendAllText(log, DateTime.UtcNow.ToString("o") + "\n");
        string f = Environment.GetEnvironmentVariable("STUB_AGENTS_JSON");
        Console.Out.Write(string.IsNullOrEmpty(f) ? "[]" : File.ReadAllText(f));
        return 0;
    }
}
