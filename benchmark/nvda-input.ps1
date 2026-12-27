param(
    [Parameter(Mandatory, ParameterSetName = 'Key')]
    [ValidateSet('Return', 'Escape')]
    [string]$Key,
    [Parameter(Mandatory, ParameterSetName = 'Focus')]
    [string]$Title
)

$ErrorActionPreference = 'Stop'
if ($PSCmdlet.ParameterSetName -eq 'Key') {
    Add-Type -AssemblyName System.Windows.Forms
    $keys = @{ Return = '{ENTER}'; Escape = '{ESC}' }
    [System.Windows.Forms.SendKeys]::SendWait($keys[$Key])
} else {
    $shell = New-Object -ComObject WScript.Shell
    if (-not $shell.AppActivate($Title)) { throw "The browser window could not be activated: $Title" }
}
