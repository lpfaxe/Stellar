param([string]$Mode)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$b64 = [Console]::In.ReadToEnd().Trim()
if (-not $b64) { exit 2 }
$bytes = [Convert]::FromBase64String($b64)
if ($Mode -eq 'protect') {
  $out = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
} elseif ($Mode -eq 'unprotect') {
  $out = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
} else { exit 3 }
[Console]::Out.Write([Convert]::ToBase64String($out))
