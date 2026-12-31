# Only a disposable Windows desktop may inspect or press a notification.
param([string]$What)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'No disposable desktop.' }
$id = 'dev.jetto.desktop'
$history = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]::History
switch ($What) {
  'history' {
    $rows = @(foreach ($n in $history.GetHistory($id)) {
      [xml]$xml = $n.Content.GetXml()
      [PSCustomObject]@{
        tag = $n.Tag
        group = $n.Group
        lines = @($xml.toast.visual.binding.text)
        buttons = @($xml.SelectNodes('//action') | ForEach-Object { $_.GetAttribute('content') })
        silent = $xml.toast.audio.silent -eq 'true'
      }
    })
    ConvertTo-Json -InputObject $rows -Compress -Depth 4
  }
  # A second Jetto with its own data folder uses the same application id.
  'other' {
    $xml = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType=WindowsRuntime]::new()
    $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>Other</text></binding></visual><audio silent="true"/></toast>')
    $toast = [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType=WindowsRuntime]::new($xml)
    $toast.Tag = 'closed'
    $toast.Group = 'jetto-other'
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show($toast)
    'true'
  }
  'forget' {
    $history.RemoveGroup('jetto-other', $id)
    'true'
  }
  'entry' {
    $folder = [Environment]::GetFolderPath('Programs')
    $file = Join-Path $folder 'Jetto (unpacked).lnk'
    $target = ''
    if (Test-Path $file) {
      $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
      $target = $shortcut.TargetPath.ToString()
    }
    $key = Get-ItemProperty -LiteralPath "HKCU:\Software\Classes\AppUserModelId\$id"
    $server = [Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\Software\Classes\CLSID\{8266C016-9CA0-4F30-BD87-8D8B5C6C7D6D}\LocalServer32', '', '')
    $installedServer = Test-Path -LiteralPath 'HKCU:\Software\Classes\CLSID\{81E43EEC-9DF2-4CC6-ADA8-CC9182DF5E83}\LocalServer32'
    $links = @(Get-ChildItem -LiteralPath $folder -Filter '*.lnk' | Where-Object { $_.Name -match '^(Jetto|Electron)' } | ForEach-Object { $_.Name })
    [PSCustomObject]@{ name = $key.DisplayName; icon = $key.IconUri; target = $target; server = $server; links = $links
      installedServer = $installedServer; installed = Test-Path (Join-Path $folder 'Jetto.lnk') } | ConvertTo-Json -Compress
  }
  'allow' {
    Add-Type -AssemblyName UIAutomationClient
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $name = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, 'Allow')
    foreach ($button in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $name)) {
      if ($button.Current.IsOffscreen -or !$button.Current.IsEnabled) { continue }
      $owner = (Get-Process -Id $button.Current.ProcessId).ProcessName
      if ($owner -notin @('ShellExperienceHost', 'ShellHost', 'explorer')) { continue }
      $invoke = $null
      if ($button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        $invoke.Invoke()
        'true'
        return
      }
    }
    'false'
  }
  default { throw 'Unknown test request.' }
}
