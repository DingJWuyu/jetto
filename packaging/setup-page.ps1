# Only the dialog of the test installer on the disposable Windows desktop.
param([int]$ProcessId, [string]$Button, [switch]$WaitOnly)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -Namespace Jetto -Name Setup -MemberDefinition @'
[DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string title);
[DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
[DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, int message, IntPtr id, IntPtr control);
public static System.Collections.Generic.IEnumerable<IntPtr> Dialogs(int pid) {
    IntPtr h = IntPtr.Zero;
    while ((h = FindWindowEx(IntPtr.Zero, h, "#32770", null)) != IntPtr.Zero) {
        int owner;
        GetWindowThreadProcessId(h, out owner);
        if (owner == pid && IsWindowVisible(h)) yield return h;
    }
}
'@
# Windows gives the only button of this message box the Cancel id. The wizard uses Next.
$id = if ($Button -eq 'OK') { 2 } else { 1 }
$until = [DateTime]::UtcNow.AddSeconds(45)
do {
    Start-Sleep -Milliseconds 100
    if (!(Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) { throw "Setup exited before $Button." }
    foreach ($dialog in [Jetto.Setup]::Dialogs($ProcessId)) {
        $control = [Jetto.Setup]::GetDlgItem($dialog, $id)
        if (!$control.ToInt64()) { continue }
        $buttonInfo = [Windows.Automation.AutomationElement]::FromHandle($control).Current
        if (!$buttonInfo.IsEnabled -or $buttonInfo.Name -notmatch $Button) { continue }
        if ($Button -eq 'OK') {
            $box = [Windows.Automation.AutomationElement]::FromHandle($dialog)
            $box.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition) |
                ForEach-Object { $_.Current.Name }
        }
        if (!$WaitOnly -and ![Jetto.Setup]::PostMessage($dialog, 0x111, [IntPtr]$id, $control)) { throw 'Could not press the button.' }
        exit 0
    }
} while ([DateTime]::UtcNow -lt $until)
throw "Expected $Button on the setup page, found $($buttonInfo.Name)."
