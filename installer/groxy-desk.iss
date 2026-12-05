; ==============================================================================
; DataGrab — Native Windows Inno Setup 6 Installer Script
; ==============================================================================

#ifndef MyAppVersion
  #define MyAppVersion "1.6.9"
#endif

#ifndef GrabBinSource
  #define GrabBinSource "C:\Development\grab.progress\dist\grab-windows-amd64.exe"
#endif

#ifndef GrabmanBinSource
  #define GrabmanBinSource "C:\Development\grabman.progress\dist\grabman-windows-amd64.exe"
#endif

#ifndef DeskBuildDir
  #define DeskBuildDir "..\dist"
#endif

#ifndef GuideSource
  #define GuideSource "..\docs\releases\pdf\DataGrab-v" + MyAppVersion + "-Guide.pdf"
#endif

#if !Defined(DefaultInstallTheme) || !Defined(MyAppUserModelId) || !Defined(ShortcutIconDigest)
  #error Use scripts/package_release.py to generate the default theme icon and taskbar identity.
#endif

#define MyAppName "DataGrab"
#define MyAppDisplayName MyAppName + " " + MyAppVersion
#define ShortcutIconName "datagrab-" + DefaultInstallTheme + "-" + ShortcutIconDigest + ".ico"
#define MyAppPublisher "Urbanspress — Post-1.0 GRAB Ecosystem"
#define MyAppURL "https://github.com/urbanspress/datagrab.stable"
#define MyAppExeName "datagrab.exe"
#define MyDaemonExeName "datagrabd.exe"
#define DeskExeSource DeskBuildDir + "\datagrab-windows-amd64.exe"
#define DaemonExeSource DeskBuildDir + "\datagrabd-windows-amd64.exe"

[Setup]
#if MyAppVersion == "1.6.7"
AppId={{B80F3C5E-1607-4A1E-8467-DA7A6AB00167}}
#elif MyAppVersion == "1.6.8"
AppId={{B80F3C5E-1608-4A1E-8467-DA7A6AB00168}}
#else
AppId=Urbanspress.DataGrab.{#MyAppVersion}
#endif
AppName={#MyAppName}
AppVersion={#MyAppVersion}
VersionInfoProductName={#MyAppName}
VersionInfoVersion={#MyAppVersion}
VersionInfoDescription={#MyAppName} Setup
AppVerName={#MyAppDisplayName}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={autopf}\{#MyAppDisplayName}
DisableDirPage=yes
UsePreviousAppDir=no
DefaultGroupName={#MyAppDisplayName}
DisableProgramGroupPage=yes
CloseApplications=no
RestartApplications=no
PrivilegesRequired=admin
PrivilegesRequiredOverridesAllowed=dialog
UsePreviousPrivileges=no
OutputDir={#DeskBuildDir}
OutputBaseFilename=DataGrab-Setup-{#MyAppVersion}
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=..\assets\datagrab.ico
UninstallDisplayName={#MyAppDisplayName}
UninstallDisplayIcon={app}\datagrab.exe

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; Native Windows WebView2 Desktop Shell & Loopback Host Daemon (CGO_ENABLED=0)
Source: "{#DeskExeSource}"; DestDir: "{app}"; DestName: "{#MyAppExeName}"; Flags: ignoreversion; Check: NeedsBinary('{#MyAppExeName}', '{#GetSHA256OfFile(DeskExeSource)}')
Source: "{#DaemonExeSource}"; DestDir: "{app}"; DestName: "{#MyDaemonExeName}"; Flags: ignoreversion; Check: NeedsBinary('{#MyDaemonExeName}', '{#GetSHA256OfFile(DaemonExeSource)}')
Source: "..\assets\datagrab.ico"; DestDir: "{app}"; DestName: "{#ShortcutIconName}"; Flags: ignoreversion

; Bundled Side-by-Side Frozen Upstream Ecosystem CLIs (GRAB v1.1.0 & grabman v1.0.0)
Source: "{#GrabBinSource}"; DestDir: "{app}\bin"; DestName: "grab.exe"; Flags: ignoreversion; Check: NeedsBinary('bin\grab.exe', '{#GetSHA256OfFile(GrabBinSource)}')
Source: "{#GrabmanBinSource}"; DestDir: "{app}\bin"; DestName: "grabman.exe"; Flags: ignoreversion; Check: NeedsBinary('bin\grabman.exe', '{#GetSHA256OfFile(GrabmanBinSource)}')

; Pure Grex JS v1.0.0 Runtime, 20-Element Schema & Zero-<div> Workbench Assets
Source: "..\public\grex\*"; DestDir: "{app}\public\grex"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\public\desk\*"; DestDir: "{app}\public\desk"; Excludes: "new.html,new.css"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\src\desk.grab"; DestDir: "{app}\src"; Flags: ignoreversion
Source: "..\views\workbench.grab.html"; DestDir: "{app}\views"; Flags: ignoreversion

; Walkthrough PDF Guide & Documentation
Source: "{#GuideSource}"; DestDir: "{app}\docs\releases\pdf"; DestName: "DataGrab-v{#MyAppVersion}-Guide.pdf"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\CHANGELOG.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\AGENTS.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\GROXY-DESK-EXPERT.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; Setup rewrites the links with index 0 of an icon path keyed to the artwork.
Name: "{autoprograms}\{#MyAppDisplayName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#ShortcutIconName}"; IconIndex: 0; AppUserModelID: "{#MyAppUserModelId}"; Comment: "{#MyAppDisplayName} — Native Desktop Vibe-Coding IDE & Unified Grex AI Studio"
Name: "{autoprograms}\{#MyAppDisplayName} Walkthrough Guide (PDF)"; Filename: "{app}\docs\releases\pdf\DataGrab-v{#MyAppVersion}-Guide.pdf"; Comment: "Plain-English Walkthrough & Architecture Guide for {#MyAppDisplayName}"
Name: "{autodesktop}\{#MyAppDisplayName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#ShortcutIconName}"; IconIndex: 0; AppUserModelID: "{#MyAppUserModelId}"; Tasks: desktopicon; Comment: "Launch {#MyAppDisplayName}"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppDisplayName}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\install_stamp.txt"

[Code]
const
  SHCNE_ASSOCCHANGED = $08000000;
  SHCNE_UPDATEITEM = $00002000;
  SHCNF_IDLIST = $0000;
  SHCNF_PATHW = $0005;

type
  TInstallGuid = record
    A, B, C, D: Cardinal;
  end;

function CoCreateGuid(var Guid: TInstallGuid): LongInt;
  external 'CoCreateGuid@ole32.dll stdcall';

function MoveFileEx(ExistingFile, NewFile: String; Flags: Cardinal): Boolean;
  external 'MoveFileExW@kernel32.dll stdcall';

procedure NotifyShell(EventID: LongInt; Flags: Cardinal; Item1, Item2: Integer);
  external 'SHChangeNotify@shell32.dll stdcall';

procedure NotifyShellPath(EventID: LongInt; Flags: Cardinal; Item1: String; Item2: Integer);
  external 'SHChangeNotify@shell32.dll stdcall';

procedure RefreshShortcutIcon(const Shortcut: String);
begin
  if FileExists(Shortcut) then
    NotifyShellPath(SHCNE_UPDATEITEM, SHCNF_PATHW, Shortcut, 0);
end;

function NeedsBinary(const RelativePath, ExpectedSHA256: String): Boolean;
var
  InstalledFile: String;
begin
  InstalledFile := AddBackslash(ExpandConstant('{app}')) + RelativePath;
  Result := True;
  if FileExists(InstalledFile) then
    Result := CompareText(GetSHA256OfFile(InstalledFile), ExpectedSHA256) <> 0;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Guid: TInstallGuid;
  StampPath, PendingPath: String;
  Token: AnsiString;
begin
  if CurStep <> ssPostInstall then Exit;
  if CoCreateGuid(Guid) <> 0 then
    RaiseException('Could not generate the DataGrab installation stamp.');
  Token := AnsiString(Format('%.8x%.8x%.8x%.8x', [Guid.A, Guid.B, Guid.C, Guid.D]));
  StampPath := ExpandConstant('{app}\install_stamp.txt');
  PendingPath := StampPath + '.' + String(Token);
  try
    if not SaveStringToFile(PendingPath, Token, False) then
      RaiseException('Could not write the DataGrab installation stamp.');
    if not MoveFileEx(PendingPath, StampPath, $9) then
      RaiseException('Could not update the DataGrab installation stamp.');
  finally
    DeleteFile(PendingPath);
  end;
  NotifyShell(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, 0, 0);
  RefreshShortcutIcon(ExpandConstant('{app}\{#ShortcutIconName}'));
  RefreshShortcutIcon(ExpandConstant('{autoprograms}\{#MyAppDisplayName}.lnk'));
  RefreshShortcutIcon(ExpandConstant('{autodesktop}\{#MyAppDisplayName}.lnk'));
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if CompareText(RemoveBackslashUnlessRoot(WizardDirValue), ExpandConstant('{autopf}\{#MyAppDisplayName}')) <> 0 then
    Result := '{#MyAppDisplayName} must be installed in ' + ExpandConstant('{autopf}\{#MyAppDisplayName}') + '.';
end;

// Verify Microsoft Edge WebView2 Runtime presence (non-blocking informational check)
// and preserve all user workspaces, encrypted vaults (v1:...), and GROXY-SAFE-001 snapshots on uninstall.
function IsWebView2RuntimeInstalled(): Boolean;
var
  Version: String;
begin
  Result :=
    RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) or
    RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) or
    RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version);
end;
