# Owner-operated only. No token/grant parameters, pipeline, environment or clipboard inputs.
[CmdletBinding()]
param([switch]$UseSavedToken)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:ProvisionUrl = 'https://service-skm.ru/api/admin/telegram/provision'

# Read-side subset of the reviewed local custody checks. No creation/repair/key generation.
$script:SavedTokenReaderSource = @'
using System;
using System.IO;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace SkmProvisionToken {
 public static class Reader {
  static SecurityIdentifier User { get { return WindowsIdentity.GetCurrent().User; } }
  static void Need(bool ok) { if(!ok) throw new InvalidOperationException("SAVED_TOKEN_UNAVAILABLE"); }
  static bool Trusted(string sid) { return sid==User.Value||sid=="S-1-5-18"||sid=="S-1-5-32-544"; }
  public static void SafePath(string path) {
   string full=Path.GetFullPath(path);Need(Path.IsPathRooted(path)&&!full.StartsWith(@"\\")&&full.IndexOf(':',2)<0);
   var drive=new DriveInfo(Path.GetPathRoot(full));Need(drive.DriveType==DriveType.Fixed&&drive.DriveFormat=="NTFS");
   for(string p=full;p!=null;p=Path.GetDirectoryName(p)) Need((File.GetAttributes(p)&FileAttributes.ReparsePoint)==0);
  }
  static void Acl(FileSystemSecurity acl,bool strict,bool directory) {
   Need(Trusted(acl.GetOwner(typeof(SecurityIdentifier)).Value));
   Need(new RawSecurityDescriptor(acl.GetSecurityDescriptorBinaryForm(),0).DiscretionaryAcl!=null);
   var rules=acl.GetAccessRules(true,true,typeof(SecurityIdentifier));
   if(strict) Need(acl.AreAccessRulesProtected&&acl.GetOwner(typeof(SecurityIdentifier)).Value==User.Value&&rules.Count==2);
   bool user=false,system=false;
   uint write=(uint)(FileSystemRights.Write|FileSystemRights.Delete|FileSystemRights.DeleteSubdirectoriesAndFiles|FileSystemRights.ChangePermissions|FileSystemRights.TakeOwnership)|0x50000000u;
   foreach(FileSystemAccessRule rule in rules) {
    string sid=rule.IdentityReference.Value;
    if(strict) {
     Need(!rule.IsInherited&&rule.AccessControlType==AccessControlType.Allow&&rule.FileSystemRights==FileSystemRights.FullControl&&rule.PropagationFlags==PropagationFlags.None);
     Need(rule.InheritanceFlags==(directory?InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit:InheritanceFlags.None));
     if(sid==User.Value&&!user)user=true;else if(sid=="S-1-5-18"&&!system)system=true;else Need(false);
    } else {
     bool creatorOnly=sid=="S-1-3-0"&&(rule.PropagationFlags&PropagationFlags.InheritOnly)!=0;
     if(rule.AccessControlType==AccessControlType.Allow&&!Trusted(sid)&&!creatorOnly&&sid!="S-1-3-4") Need(((uint)rule.FileSystemRights&write)==0);
    }
   }
   if(strict)Need(user&&system);
  }
  [StructLayout(LayoutKind.Sequential)] struct Info {
   internal uint Attributes;internal System.Runtime.InteropServices.ComTypes.FILETIME Created,Accessed,Written;
   internal uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;
  }
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info info);
  public static byte[] Read(string path,string boundary) {
   SafePath(path);string dir=Path.GetDirectoryName(Path.GetFullPath(path)),anchor=Path.GetFullPath(boundary).TrimEnd('\\');
   Need(dir.Equals(anchor,StringComparison.OrdinalIgnoreCase)||dir.StartsWith(anchor+"\\",StringComparison.OrdinalIgnoreCase));
   for(string p=dir;;p=Path.GetDirectoryName(p)) {
    Need(Directory.Exists(p));Acl(new DirectoryInfo(p).GetAccessControl(AccessControlSections.Access|AccessControlSections.Owner),p==dir,true);
    if(p.Equals(anchor,StringComparison.OrdinalIgnoreCase))break;
   }
   using(var handle=CreateFile(path,0x80000000u,0,IntPtr.Zero,3,0x00200080u,IntPtr.Zero)) {
    Need(!handle.IsInvalid);Info info;Need(GetFileInformationByHandle(handle,out info));
    Need((info.Attributes&0x410)==0&&info.Links==1&&info.SizeHigh==0&&info.SizeLow>0&&info.SizeLow<=65536);
    using(var stream=new FileStream(handle,FileAccess.Read)) {
     Acl(stream.GetAccessControl(),true,false);
     using(var named=CreateFile(path,0,7,IntPtr.Zero,3,0x00200080u,IntPtr.Zero)) {
      Info current=new Info();Need(!named.IsInvalid&&GetFileInformationByHandle(named,out current));
      Need(current.Volume==info.Volume&&current.IndexHigh==info.IndexHigh&&current.IndexLow==info.IndexLow&&(current.Attributes&0x410)==0);
     }
     byte[] bytes=new byte[(int)info.SizeLow];int n=0;
     try { while(n<bytes.Length) {int got=stream.Read(bytes,n,bytes.Length-n);Need(got>0);n+=got;}Need(stream.ReadByte()==-1);return bytes; }
     catch {Array.Clear(bytes,0,bytes.Length);throw;}
    }
   }
  }
 }
}
'@

function Get-SkmSavedTokenLocation {
    $local = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    $profile = [Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
    foreach ($name in @('OneDrive','OneDriveConsumer','OneDriveCommercial')) {
        $cloud = [Environment]::GetEnvironmentVariable($name)
        if ($cloud) {
            $prefix = [IO.Path]::GetFullPath($cloud).TrimEnd('\')
            if ($local.Equals($prefix, [StringComparison]::OrdinalIgnoreCase) -or
                $local.StartsWith($prefix+'\', [StringComparison]::OrdinalIgnoreCase)) { throw 'SAVED_TOKEN_UNAVAILABLE' }
        }
    }
    return @{Path=(Join-Path $local 'SKM/ServiceSite/telegram-token-inbox/token.dpapi');Boundary=$profile}
}

function Read-SkmSavedToken {
    $bytes = $null; $envelope = $null
    try {
        if ($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) { throw 'SAVED_TOKEN_UNAVAILABLE' }
        if (-not ('SkmProvisionToken.Reader' -as [type])) {
            Add-Type -TypeDefinition $script:SavedTokenReaderSource -ReferencedAssemblies System.dll,System.Core.dll,System.Security.dll -ErrorAction Stop
        }
        $location = Get-SkmSavedTokenLocation
        $bytes = [SkmProvisionToken.Reader]::Read($location.Path, $location.Boundary)
        $envelope = [Text.Encoding]::ASCII.GetString($bytes)
        if ($envelope -notmatch '\A[0-9a-fA-F]+\z') { throw 'SAVED_TOKEN_UNAVAILABLE' }
        return (ConvertTo-SecureString -String $envelope -ErrorAction Stop)
    } catch { throw 'SAVED_TOKEN_UNAVAILABLE' }
    finally {
        if ($null -ne $bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
        $envelope = $null
    }
}

function New-SkmHttpClient {
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(20)
    return $client
}

function Send-SkmRequest {
    param($Client, [string]$Method, [string]$Url, [string]$Grant, [string]$Body)
    if ($Url -notmatch '^https://service-skm\.ru/api/admin/telegram/provision(?:/receipt\?request_id=[0-9a-f-]{36})?$') { throw 'DESTINATION_REJECTED' }
    $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), $Url)
    try {
        $request.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $Grant)
        $request.Headers.CacheControl = [System.Net.Http.Headers.CacheControlHeaderValue]::new()
        $request.Headers.CacheControl.NoStore = $true
        if ($Method -eq 'POST') { $request.Content = [System.Net.Http.StringContent]::new($Body, [Text.Encoding]::UTF8, 'application/json') }
        $response = $Client.SendAsync($request).GetAwaiter().GetResult()
        try {
            if ([int]$response.StatusCode -ge 300 -and [int]$response.StatusCode -lt 400) { throw 'REDIRECT_REJECTED' }
            $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            if ([Text.Encoding]::UTF8.GetByteCount($text) -gt 8192) { throw 'RESPONSE_REJECTED' }
            if (-not $response.IsSuccessStatusCode) { throw 'PROVISION_REJECTED' }
            $parsed = $text | ConvertFrom-Json
            if ($parsed.ok -ne $true) { throw 'PROVISION_REJECTED' }
            return $parsed.data
        } finally { $response.Dispose() }
    } finally { $request.Dispose() }
}

function New-SkmSshStartInfo {
    param([string]$Operation)
    if ($Operation -notin @('register', 'status', 'retire')) { throw 'EGRESS_OPERATION_REJECTED' }
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = 'ssh'
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    # All arguments are fixed ASCII literals. No user/credential string is interpolated.
    # Arguments/Kill() are also supported by the shipped Windows PowerShell5.1 runtime.
    $start.Arguments = '-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 tanitsu-nl sudo -n /usr/local/sbin/skm-tg-egress-admin ' + $Operation
    return $start
}

function Register-SkmPublicEgress {
    param($Receipt)
    # This subprocess receives only the public DTO. Never pass token, grant or private identity.
    $dto = $Receipt.egress
    if ($dto.installation_id -notmatch '^[0-9a-f-]{36}$' -or $dto.generation -notmatch '^[1-9][0-9]{0,18}$' -or
        $dto.public_key -notmatch '^ssh-ed25519 [A-Za-z0-9+/]+={0,2}$' -or $dto.receipt_id -notmatch '^[0-9a-f-]{36}$') { throw 'EGRESS_RECEIPT_REJECTED' }
    $publicJson = @{installation_id=$dto.installation_id;generation=$dto.generation;public_key=$dto.public_key;receipt_id=$dto.receipt_id} | ConvertTo-Json -Compress
    foreach ($operation in @('register', 'status')) {
        $start = New-SkmSshStartInfo $operation
        $process = [Diagnostics.Process]::Start($start)
        try {
            $inputJson = if ($operation -eq 'status') { @{installation_id=$dto.installation_id} | ConvertTo-Json -Compress } else { $publicJson }
            $process.StandardInput.WriteLine($inputJson)
            $process.StandardInput.Close()
            if (-not $process.WaitForExit(20000)) { $process.Kill(); throw 'EGRESS_REGISTRATION_TIMEOUT' }
            if ($process.ExitCode -ne 0) { throw 'EGRESS_REGISTRATION_FAILED' }
            $output = $process.StandardOutput.ReadToEnd()
            if ([Text.Encoding]::UTF8.GetByteCount($output) -gt 8192) { throw 'EGRESS_STATUS_REJECTED' }
            $publicStatus = $output | ConvertFrom-Json
            if ($operation -eq 'register') {
                if ($publicStatus.state -ne 'registered' -or $publicStatus.generation -ne $dto.generation) { throw 'EGRESS_STATUS_REJECTED' }
            } elseif ($publicStatus.installation_id -ne $dto.installation_id -or $dto.generation -notin @($publicStatus.keys | ForEach-Object { $_.generation })) {
                throw 'EGRESS_STATUS_REJECTED'
            }
        } finally { $process.Dispose() }
    }
}

function Wait-SkmEgressReady {
    param($Client, [string]$Grant, [string]$RequestId)
    for ($attempt=0; $attempt -lt 20; $attempt++) {
        $receipt = Send-SkmRequest $Client 'GET' ($script:ProvisionUrl+'/receipt?request_id='+$RequestId) $Grant ''
        if ($receipt.state -ne 'stored') { throw 'PROVISION_RECEIPT_REJECTED' }
        if ($receipt.egress.state -eq 'ready') { return $receipt }
        Start-Sleep -Seconds 2
    }
    throw 'EGRESS_VERIFICATION_PENDING_RETRY_FROM_ADMIN'
}

function Retire-SkmSupersededEgress {
    param($Receipt)
    $dto = $Receipt.egress
    if ($dto.state -ne 'ready' -or $dto.active_generation -ne $dto.generation) { throw 'EGRESS_RETIRE_REJECTED' }
    foreach ($generation in $dto.superseded_generations) {
        if ($generation -notmatch '^[1-9][0-9]{0,18}$' -or [decimal]$generation -ge [decimal]$dto.generation) { throw 'EGRESS_RETIRE_REJECTED' }
        $start = New-SkmSshStartInfo 'retire'
        $process = [Diagnostics.Process]::Start($start)
        try {
            $process.StandardInput.WriteLine((@{installation_id=$dto.installation_id;generation=$generation} | ConvertTo-Json -Compress))
            $process.StandardInput.Close()
            if (-not $process.WaitForExit(20000)) { $process.Kill(); throw 'EGRESS_RETIRE_TIMEOUT' }
            if ($process.ExitCode -ne 0) { throw 'EGRESS_RETIRE_FAILED' }
            $text = $process.StandardOutput.ReadToEnd()
            if ($text.Length -gt 8192) { throw 'EGRESS_RETIRE_REJECTED' }
            $result = $text | ConvertFrom-Json
            if ($result.state -ne 'retired' -or $result.generation -ne $generation) { throw 'EGRESS_RETIRE_REJECTED' }
        } finally { $process.Dispose() }
    }
}

function Invoke-SkmProvision {
    param([Security.SecureString]$GrantSecure, [Security.SecureString]$TokenSecure, $Client)
    $grantPtr = [IntPtr]::Zero
    $tokenPtr = [IntPtr]::Zero
    $grant = $null; $token = $null; $body = $null
    $requestId = [guid]::NewGuid().ToString()
    try {
        $grantPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($GrantSecure)
        $tokenPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($TokenSecure)
        $grant = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($grantPtr)
        $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPtr)
        if ($grant -notmatch '^[A-Za-z0-9_-]{43}$' -or $token -notmatch '^[0-9]{5,20}:[A-Za-z0-9_-]{20,180}$') { throw 'INPUT_REJECTED' }
        $body = @{token=$token;request_id=$requestId} | ConvertTo-Json -Compress
        $receipt = $null
        try { $receipt = Send-SkmRequest $Client 'POST' $script:ProvisionUrl $grant $body }
        catch {
            # Lost POST response never causes a fresh token submission.
            for ($attempt=0; $attempt -lt 3; $attempt++) {
                try {
                    $receipt = Send-SkmRequest $Client 'GET' ($script:ProvisionUrl+'/receipt?request_id='+$requestId) $grant ''
                    if ($receipt.state -eq 'stored') { break }
                } catch { $receipt = $null }
            }
        }
        if (-not $receipt -or $receipt.state -notin @('stored','already_completed')) { throw 'PROVISION_UNCONFIRMED' }
        # Release plaintext token as soon as the server commit is confirmed.
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPtr)
        $tokenPtr = [IntPtr]::Zero; $token = $null; $body = $null
        if ($receipt.PSObject.Properties.Name -contains 'egress') {
            Register-SkmPublicEgress $receipt
            $receipt = Wait-SkmEgressReady $Client $grant $requestId
            Retire-SkmSupersededEgress $receipt
        }
        return 'PROVISION_STORED_DISABLED_REQUIRES_OWNER_CHECK'
    } finally {
        if ($grantPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($grantPtr) }
        if ($tokenPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPtr) }
        $grant = $null; $token = $null; $body = $null
    }
}

function Invoke-SkmOwnerProvision {
    param([switch]$UseSavedToken)
    $client = $null
    $grantSecure = $null; $tokenSecure = $null
    try {
        $grantSecure = Read-Host 'One-use provisioning grant' -AsSecureString
        if ($UseSavedToken) { $tokenSecure = Read-SkmSavedToken }
        else { $tokenSecure = Read-Host 'New owner-rotated bot token' -AsSecureString }
        $client = New-SkmHttpClient
        return (Invoke-SkmProvision $grantSecure $tokenSecure $client)
    } finally {
        if ($null -ne $client) { $client.Dispose() }
        if ($grantSecure) { $grantSecure.Dispose() }
        if ($tokenSecure) { $tokenSecure.Dispose() }
    }
}

if ($MyInvocation.InvocationName -ne '.') {
    if (@($MyInvocation.UnboundArguments).Count -ne 0 -or [Console]::IsInputRedirected) { throw 'INTERACTIVE_TERMINAL_REQUIRED' }
    Add-Type -AssemblyName System.Net.Http
    try { Write-Output (Invoke-SkmOwnerProvision -UseSavedToken:$UseSavedToken) }
    catch { $safeCode = $_.Exception.Message; if ($safeCode -notmatch '^(INPUT_REJECTED|SAVED_TOKEN_UNAVAILABLE|PROVISION_UNCONFIRMED|PROVISION_REJECTED|REDIRECT_REJECTED|RESPONSE_REJECTED|DESTINATION_REJECTED|EGRESS_[A-Z_]+)$') { $safeCode = 'LOCAL_OR_NETWORK_ERROR' }; Write-Output ('PROVISION_NOT_CONFIRMED: '+$safeCode); exit 1 }
}
