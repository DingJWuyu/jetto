# Only the dialog of the test installer on the disposable Windows desktop.
param([int]$ProcessId, [string]$Button, [switch]$WaitOnly)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -Namespace Jetto -Name Setup -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr window);
[DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, int message, IntPtr id, IntPtr control);
'@
$until = [DateTime]::UtcNow.AddSeconds(45)
do {
    Start-Sleep -Milliseconds 100
    $window = (Get-Process -Id $ProcessId).MainWindowHandle
    if (!$window.ToInt64()) { continue }
    $dialog = [Jetto.Setup]::GetLastActivePopup($window)
    $control = [Jetto.Setup]::GetDlgItem($dialog, 1)
    if (!$control.ToInt64()) { continue }
    $buttonInfo = [Windows.Automation.AutomationElement]::FromHandle($control).Current
    if ($buttonInfo.ProcessId -ne $ProcessId -or !$buttonInfo.IsEnabled -or $buttonInfo.Name -notmatch $Button) { continue }
    if (!$WaitOnly -and ![Jetto.Setup]::PostMessage($dialog, 0x111, [IntPtr]1, $control)) { throw 'Could not press the button.' }
    exit 0
} while ([DateTime]::UtcNow -lt $until)
throw "Expected $Button on the setup page, found $($buttonInfo.Name)."
