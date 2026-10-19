# Local development only: signs an email in against the LOCAL Supabase stack and prints a
# URL that opens the app already signed in. It reads the sign-in email from the local
# Mailpit inbox, so it never works against a real project.
#   .\scripts\dev-login.ps1 -Email sam@example.test -Port 5173
param(
  [Parameter(Mandatory = $true)][string]$Email,
  [int]$Port = 5173
)
$ErrorActionPreference = 'Stop'
$envFile = Join-Path $PSScriptRoot '..\.env.local'
$vars = @{}
Get-Content $envFile | ForEach-Object { if ($_ -match '^(\w+)=(.*)$') { $vars[$Matches[1]] = $Matches[2] } }
$api = $vars['VITE_SUPABASE_URL']
if ($api -notmatch '^http://(127\.0\.0\.1|localhost)') { throw 'Refusing to run: VITE_SUPABASE_URL is not a local address.' }

$body = @{ email = $Email; create_user = $true } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$api/auth/v1/otp" -Headers @{ apikey = $vars['VITE_SUPABASE_ANON_KEY']; 'Content-Type' = 'application/json' } -Body $body | Out-Null
Start-Sleep -Milliseconds 800

$mail = 'http://127.0.0.1:54324/api/v1'
$found = Invoke-RestMethod "$mail/search?query=to:$Email"
$msg = Invoke-RestMethod "$mail/message/$($found.messages[0].ID)"
$link = [regex]::Match(($msg.Text + $msg.HTML), 'http://127\.0\.0\.1:54321/auth/v1/verify[^\s\)\]>"<&]*(&[^\s\)\]>"<&]*)*').Value -replace '&amp;', '&'
$headers = curl.exe -s -o NUL -D - --max-redirs 0 $link
$location = ($headers | Select-String -Pattern '^location:' | Select-Object -First 1).ToString().Trim()
$location -replace '^Location: http://127\.0\.0\.1:\d+', "http://localhost:$Port/"
