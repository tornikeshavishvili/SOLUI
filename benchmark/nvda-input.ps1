param(
    [Parameter(Mandatory, ParameterSetName = 'Key')]
    [ValidateSet('Return', 'Escape', 'ControlHome', 'HeadingLevelTwo')]
    [string]$Key,
    [Parameter(Mandatory, ParameterSetName = 'Focus')]
    [string]$Title
)

$ErrorActionPreference = 'Stop'
if ($PSCmdlet.ParameterSetName -eq 'Key') {
    Add-Type -AssemblyName System.Windows.Forms
    $keys = @{ Return = '{ENTER}'; Escape = '{ESC}'; ControlHome = '^{HOME}'; HeadingLevelTwo = '2' }
    [System.Windows.Forms.SendKeys]::SendWait($keys[$Key])
} else {
    $shell = New-Object -ComObject WScript.Shell
    if (-not $shell.AppActivate($Title)) { throw "The browser window could not be activated: $Title" }
}
