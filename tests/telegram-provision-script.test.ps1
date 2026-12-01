# Native Windows PowerShell5.1; synthetic HTTP handler and local fake SSH executable only.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$source = Join-Path $PSScriptRoot '../scripts/telegram/Provision-SkmTelegram.ps1'
$tokens = $null; $parseErrors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile($source, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'NATIVE_PARSE_FAILED' }
. $source
Add-Type -ReferencedAssemblies 'System.Net.Http' -TypeDefinition @'
using System;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Text.RegularExpressions;
public sealed class SkmFakeHandler : HttpMessageHandler {
 public int Posts, Gets;
 public bool Egress;
 public string RequestId, SeenBody, SeenUri;
 protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct) {
  SeenUri=req.RequestUri.ToString();
  if(req.Method==HttpMethod.Post) {
   Posts++; SeenBody=req.Content.ReadAsStringAsync().Result;
   RequestId=Regex.Match(SeenBody,"\"request_id\"\\s*:\\s*\"([^\"]+)\"").Groups[1].Value;
   return Task.FromException<HttpResponseMessage>(new HttpRequestException("synthetic response lost after commit"));
  }
  Gets++;
  if(Egress) return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {
   Content=new StringContent("{\"ok\":true,\"data\":{\"state\":\"stored\",\"egress\":{\"installation_id\":\"11111111-1111-4111-8111-111111111111\",\"generation\":\"7\",\"public_key\":\"ssh-ed25519 AAAA\",\"receipt_id\":\"22222222-2222-4222-8222-222222222222\",\"state\":\""+(Gets<3?"pending":"ready")+"\",\"active_generation\":\"7\",\"superseded_generations\":[\"6\"]}}}")
  });
  return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {
   Content=new StringContent("{\"ok\":true,\"data\":{\"state\":\"stored\",\"request_id\":\""+RequestId+"\"}}")
  });
 }
}
'@
$handler = [SkmFakeHandler]::new()
$client = [System.Net.Http.HttpClient]::new($handler)
$grant = ConvertTo-SecureString ('g' * 43) -AsPlainText -Force
$token = ConvertTo-SecureString '123456:synthetic_token_only_abcdefghijklmnopqrstuvwxyz' -AsPlainText -Force
try {
    $result = Invoke-SkmProvision $grant $token $client
    if ($result -ne 'PROVISION_STORED_DISABLED_REQUIRES_OWNER_CHECK' -or $handler.Posts -ne 1 -or $handler.Gets -ne 1) { throw 'RECEIPT_RECOVERY_FAILED' }
    if ($handler.SeenUri -notmatch '^https://service-skm.ru/api/admin/telegram/provision/receipt\?request_id=') { throw 'FIXED_ENDPOINT_FAILED' }
    $rejected = $false
    try { Send-SkmRequest $client 'POST' 'https://other.invalid/' ('g' * 43) '{}' } catch { $rejected = $true }
    if (-not $rejected -or $handler.Posts -ne 1) { throw 'DESTINATION_GUARD_FAILED' }
} finally { $client.Dispose(); $grant.Dispose(); $token.Dispose() }

$work = Join-Path ([IO.Path]::GetTempPath()) ('skm-public-egress-fixture-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($work)
$binary = Join-Path $work 'fake-ssh.exe'
$log = Join-Path $work 'public-input.log'
$escapedLog = $log.Replace('\', '\\')
$program = @'
using System;
using System.IO;
using System.Text.RegularExpressions;
public class FakeSsh {
 public static void Main(string[] args) {
  string input=Console.In.ReadLine();
  File.AppendAllText("LOGPATH",String.Join(" ",args)+"\n"+input+"\n");
  string installation=Regex.Match(input,"\"installation_id\"\\s*:\\s*\"([^\"]+)\"").Groups[1].Value;
  if(args[args.Length-1]=="register") Console.WriteLine("{\"state\":\"registered\",\"generation\":\"7\"}");
  else if(args[args.Length-1]=="retire") Console.WriteLine("{\"state\":\"retired\",\"generation\":\"6\"}");
  else Console.WriteLine("{\"installation_id\":\""+installation+"\",\"keys\":[{\"generation\":\"7\"}]}");
 }
}
'@
try {
    Add-Type -TypeDefinition $program.Replace('LOGPATH', $escapedLog) -OutputAssembly $binary -OutputType ConsoleApplication
    $originalFactory = (Get-Item Function:New-SkmSshStartInfo).ScriptBlock
    function New-SkmSshStartInfo {
        param([string]$Operation)
        $start = & $originalFactory $Operation
        $start.FileName = $binary
        return $start
    }
    $receipt = [pscustomobject]@{egress=[pscustomobject]@{installation_id='11111111-1111-4111-8111-111111111111';generation='7';public_key='ssh-ed25519 AAAA';receipt_id='22222222-2222-4222-8222-222222222222'}}
    Register-SkmPublicEgress $receipt
    function Start-Sleep { param([int]$Seconds) }
    $handler2 = [SkmFakeHandler]::new(); $handler2.Egress = $true
    $client2 = [System.Net.Http.HttpClient]::new($handler2)
    $grant2 = ConvertTo-SecureString ('g' * 43) -AsPlainText -Force
    $token2 = ConvertTo-SecureString '123456:synthetic_token_only_abcdefghijklmnopqrstuvwxyz' -AsPlainText -Force
    try {
        $answer = Invoke-SkmProvision $grant2 $token2 $client2
        if ($answer -ne 'PROVISION_STORED_DISABLED_REQUIRES_OWNER_CHECK' -or $handler2.Posts -ne 1 -or $handler2.Gets -ne 3) { throw 'PUBLIC_PENDING_READY_RECOVERY_FAILED' }
    } finally { $client2.Dispose(); $grant2.Dispose(); $token2.Dispose() }
    $public = [IO.File]::ReadAllText($log)
    if ($public -match 'synthetic_token|Bearer|gggggggggg|PRIVATE KEY' -or $public -notmatch 'StrictHostKeyChecking=yes' -or $public -notmatch 'skm-tg-egress-admin register' -or $public -notmatch 'skm-tg-egress-admin status' -or $public -notmatch 'skm-tg-egress-admin retire') { throw 'PUBLIC_ONLY_PROCESS_FAILED' }
} finally {
    if (Test-Path -LiteralPath $binary) { Remove-Item -LiteralPath $binary }
    if (Test-Path -LiteralPath $log) { Remove-Item -LiteralPath $log }
    Remove-Item -LiteralPath $work
}
Write-Output 'PASS native PowerShell parser, response-loss receipt, fixed destination and public-only fake SSH registration/status'

# Native saved-reader acceptance uses ONLY this disposable PUBLIC fixture, never SpecialFolder custody.
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('skm-saved-token-PUBLIC-' + $PID)
if (Test-Path -LiteralPath $fixture) { throw 'PUBLIC_FIXTURE_ALREADY_EXISTS' }
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$systemSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$directoryAcl = [Security.AccessControl.DirectorySecurity]::new()
$directoryAcl.SetOwner($sid); $directoryAcl.SetAccessRuleProtection($true, $false)
$fileAcl = [Security.AccessControl.FileSecurity]::new()
$fileAcl.SetOwner($sid); $fileAcl.SetAccessRuleProtection($true, $false)
foreach ($who in @($sid, $systemSid)) {
    $directoryAcl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($who, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    $fileAcl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($who, 'FullControl', 'Allow'))
}
$originalLocation = (Get-Item Function:Get-SkmSavedTokenLocation).ScriptBlock
$originalClientFactory = (Get-Item Function:New-SkmHttpClient).ScriptBlock
$fixtureToken = '123456:synthetic_token_only_abcdefghijklmnopqrstuvwxyz'
$fixtureFile = Join-Path $fixture 'token.dpapi'
$fixtureSecure = $null; $readSecure = $null
$publicPtr = [IntPtr]::Zero
function Write-PublicEnvelope {
    param([string]$Path, [string]$Text)
    $stream = [IO.FileStream]::new($Path, [IO.FileMode]::CreateNew, [Security.AccessControl.FileSystemRights]::FullControl,
        [IO.FileShare]::None, 4096, [IO.FileOptions]::None, $fileAcl)
    try { $bytes = [Text.Encoding]::ASCII.GetBytes($Text); $stream.Write($bytes, 0, $bytes.Length); $stream.Flush($true) }
    finally { $stream.Dispose() }
}
function Expect-SavedFailure {
    $rejected = $false
    try { $unexpected = Read-SkmSavedToken; $unexpected.Dispose() } catch { $rejected = $true }
    if (-not $rejected) { throw 'SAVED_READER_ACCEPTED_UNSAFE_OR_INVALID_FIXTURE' }
}
try {
    [void][IO.Directory]::CreateDirectory($fixture, $directoryAcl)
    function Get-SkmSavedTokenLocation { return @{Path=$fixtureFile;Boundary=$fixture} }
    $fixtureSecure = ConvertTo-SecureString $fixtureToken -AsPlainText -Force
    $publicEnvelope = ConvertFrom-SecureString $fixtureSecure
    Write-PublicEnvelope $fixtureFile $publicEnvelope
    $before = [IO.File]::ReadAllBytes($fixtureFile)
    $readSecure = Read-SkmSavedToken
    $publicPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($readSecure)
    if ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($publicPtr) -cne $fixtureToken) { throw 'PUBLIC_DPAPI_READER_ROUNDTRIP_FAILED' }
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($publicPtr); $publicPtr = [IntPtr]::Zero
    $readSecure.Dispose(); $readSecure = $null
    if ([Convert]::ToBase64String($before) -cne [Convert]::ToBase64String([IO.File]::ReadAllBytes($fixtureFile))) { throw 'READ_CHANGED_PUBLIC_ENVELOPE' }

    # Missing and corrupt (hex but non-DPAPI) fixtures fail closed.
    [IO.File]::Delete($fixtureFile); Expect-SavedFailure
    Write-PublicEnvelope $fixtureFile '00'; Expect-SavedFailure
    [IO.File]::Delete($fixtureFile); Write-PublicEnvelope $fixtureFile $publicEnvelope
    $unsafeAcl = [IO.File]::GetAccessControl($fixtureFile, [Security.AccessControl.AccessControlSections]::Access)
    $everyoneRule = [Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-1-0'), 'Read', 'Allow')
    $unsafeAcl.AddAccessRule($everyoneRule)
    [IO.File]::SetAccessControl($fixtureFile, $unsafeAcl); Expect-SavedFailure
    $unsafeAcl.RemoveAccessRuleSpecific($everyoneRule)
    [IO.File]::SetAccessControl($fixtureFile, $unsafeAcl) # PUBLIC fixture only, never production repair.
    $junction = Join-Path $fixture 'public-junction'
    [void](New-Item -ItemType Junction -Path $junction -Target $fixture)
    $fixtureFile = Join-Path $junction 'token.dpapi'; Expect-SavedFailure
    $fixtureFile = Join-Path $fixture 'token.dpapi'
    [IO.Directory]::Delete($junction, $false)
    Write-Output 'PASS actual PUBLIC DPAPI reader/unchanged bytes/protected ACL; missing/corrupt/unsafe ACL/reparse rejected'

    $script:OwnerPrompts = @(); $script:OwnerClients = 0; $script:OwnerSsh = 0
    function Read-Host {
        param([string]$Prompt, [switch]$AsSecureString)
        if (-not $AsSecureString) { throw 'PROMPT_NOT_HIDDEN' }
        $script:OwnerPrompts += $Prompt
        if ($Prompt -eq 'One-use provisioning grant') { return (ConvertTo-SecureString ('g'*43) -AsPlainText -Force) }
        if ($Prompt -eq 'New owner-rotated bot token') { return (ConvertTo-SecureString $fixtureToken -AsPlainText -Force) }
        throw 'UNEXPECTED_PROMPT'
    }
    function New-SkmHttpClient {
        $script:OwnerClients++
        $script:OwnerHandler = [SkmFakeHandler]::new()
        return [System.Net.Http.HttpClient]::new($script:OwnerHandler)
    }
    function New-SkmSshStartInfo { param([string]$Operation) $script:OwnerSsh++; throw 'UNEXPECTED_REAL_SSH' }
    $result = Invoke-SkmOwnerProvision
    if ($result -ne 'PROVISION_STORED_DISABLED_REQUIRES_OWNER_CHECK' -or $script:OwnerPrompts.Count -ne 2 -or
        $script:OwnerHandler.Posts -ne 1 -or $script:OwnerHandler.Gets -ne 1 -or $script:OwnerHandler.SeenBody -notmatch [regex]::Escape($fixtureToken)) { throw 'DEFAULT_OWNER_FLOW_CHANGED' }
    $script:OwnerPrompts = @()
    $result = Invoke-SkmOwnerProvision -UseSavedToken
    if ($result -ne 'PROVISION_STORED_DISABLED_REQUIRES_OWNER_CHECK' -or $script:OwnerPrompts.Count -ne 1 -or
        $script:OwnerPrompts[0] -ne 'One-use provisioning grant' -or $script:OwnerHandler.Posts -ne 1 -or
        $script:OwnerHandler.Gets -ne 1 -or $script:OwnerHandler.SeenBody -notmatch [regex]::Escape($fixtureToken)) { throw 'SAVED_OWNER_FLOW_FAILED' }
    if ([Convert]::ToBase64String($before) -cne [Convert]::ToBase64String([IO.File]::ReadAllBytes($fixtureFile))) { throw 'SAVED_FLOW_CHANGED_ENVELOPE' }
    $script:OwnerPrompts = @(); $script:OwnerClients = 0
    [IO.File]::Delete($fixtureFile)
    $failed = $false
    try { Invoke-SkmOwnerProvision -UseSavedToken } catch { $failed = $true }
    if (-not $failed -or $script:OwnerPrompts.Count -ne 1 -or $script:OwnerClients -ne 0 -or $script:OwnerSsh -ne 0) { throw 'READ_FAILURE_SENT_OR_FELL_BACK' }
    Write-Output 'PASS default two hidden prompts; saved grant-only prompt; reader failure zero clients/HTTP/SSH/no fallback'
} finally {
    if ($publicPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($publicPtr) }
    if ($null -ne $fixtureSecure) { $fixtureSecure.Dispose() }
    if ($null -ne $readSecure) { $readSecure.Dispose() }
    Set-Item Function:Get-SkmSavedTokenLocation -Value $originalLocation
    Set-Item Function:New-SkmHttpClient -Value $originalClientFactory
    Set-Item Function:New-SkmSshStartInfo -Value $originalFactory
    Remove-Item Function:Read-Host -ErrorAction SilentlyContinue
    # Exact disposable fixture paths only; no recursive removal or operational path access.
    $junction = Join-Path $fixture 'public-junction'
    if (Test-Path -LiteralPath $junction) { [IO.Directory]::Delete($junction, $false) }
    $fixtureFile = Join-Path $fixture 'token.dpapi'
    if ([IO.File]::Exists($fixtureFile)) { [IO.File]::Delete($fixtureFile) }
    if ([IO.Directory]::Exists($fixture)) { [IO.Directory]::Delete($fixture, $false) }
}
