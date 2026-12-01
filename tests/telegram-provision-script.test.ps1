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
