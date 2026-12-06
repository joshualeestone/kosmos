// kosmos-pipe-owner.exe: the Windows owner check for an agent's channel, natively (kosmos#1765 item 1).
//
// engine/win32channel.js serverOwnerOf runs this before the delivery helper writes anything. It does exactly
// what OWNER_SCRIPT did in Windows PowerShell, without starting PowerShell (about 0.3 to 0.5 s of every
// delivery, measured on the Windows box, held by the board while it waited):
//   1. connect a client to the pipe named by KOSMOS_PIPE_NAME, asking only to read data and permissions,
//      anonymous, waiting at most KOSMOS_PIPE_CONNECT_MS;
//   2. read the pipe's owner from its security descriptor;
//   3. print {"owner":"<SID>","me":"<this account's SID>"} on stdout and exit 0.
// The decision (whether that owner may receive the message) stays in win32channel.js (ownerRefusal).
//
// A failure is exit 1 with "<ExceptionType>: <message>" on stderr, so win32channel.js ownerCheckFailure
// words it as before (TimeoutException, UnauthorizedAccess, "All pipe instances are busy", FileNotFound).
//
// Built with the .NET Framework csc that Kosmos.exe uses (tools/windows/verify-launcher.ps1 -Owner rebuilds
// it and compares). No array initializers: they give each build its own generated type, which the
// reproducibility check refuses.
using System;
using System.IO.Pipes;
using System.Security.Principal;

internal static class KosmosPipeOwner
{
    private static int Main()
    {
        try
        {
            string name = Environment.GetEnvironmentVariable("KOSMOS_PIPE_NAME");
            if (string.IsNullOrEmpty(name)) { Console.Error.Write("ArgumentException: no pipe name"); return 1; }
            int ms;
            if (!int.TryParse(Environment.GetEnvironmentVariable("KOSMOS_PIPE_CONNECT_MS"), out ms) || ms <= 0) { ms = 6000; }
            PipeAccessRights rights = PipeAccessRights.ReadData | PipeAccessRights.ReadPermissions;
            string owner;
            using (NamedPipeClientStream c = new NamedPipeClientStream(".", name, rights, PipeOptions.None,
                       TokenImpersonationLevel.Anonymous, System.IO.HandleInheritability.None))
            {
                c.Connect(ms);
                owner = c.GetAccessControl().GetOwner(typeof(SecurityIdentifier)).Value;
            }
            string me = WindowsIdentity.GetCurrent().User.Value;
            Console.Out.Write("{\"owner\":\"" + owner + "\",\"me\":\"" + me + "\"}");
            return 0;
        }
        catch (Exception e)
        {
            Console.Error.Write(e.GetType().Name + ": " + e.Message);
            return 1;
        }
    }
}
