; Custom NSIS hooks for the electron-builder installer (found automatically in
; build.directories.buildResources = installer/): per-user install only, no downgrades, and no
; orphan database left running from the old install folder.
;
; No downgrades: if a newer version of the app is already installed, this installer refuses to
; run. A newer version may have migrated the clinic's database into a shape an older app does
; not understand. (The app itself also refuses to open newer data — see src/update-guard.ts.)
;
; Versions are X.Y.Z (releases) or X.Y.Z-local.N (local test builds). A test build ranks below
; its release: installing 1.0.2-local.3 over an installed 1.0.2 is a downgrade.

!include "WordFunc.nsh"

; Always "only for me" (no "all users" choice): installing and every later update then run
; without the admin (UAC) prompt, so an update can never stall on a refused permission. The
; clinic's data lives in this user's %APPDATA% anyway.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; A crash can leave the app's PostgreSQL running without the app. Its binaries live in the install
; folder, so the update would hit "file in use" (in silent mode that aborts the install), or the
; installer would force-kill the server. Stop it cleanly first, the same way the app does
; (`pg_ctl stop -m fast`). Only for such an orphan: when the app itself is running, the installer's
; own "close the app" step runs and the app stops its database on the way out.
!macro mdStopOrphanDatabase
  ReadRegStr $R5 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${If} $R5 == ""
    ReadRegStr $R5 HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${EndIf}
  ExpandEnvStrings $R6 "%APPDATA%\${PRODUCT_NAME}\database"

  ${If} $R5 != ""
  ${AndIf} ${FileExists} "$R5\resources\runtime\postgres\bin\pg_ctl.exe"
  ${AndIf} ${FileExists} "$R6\postmaster.pid"
    ; Exit code 0 = the app is running.
    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $R7
    ${If} $R7 != "0"
      nsExec::Exec `"$R5\resources\runtime\postgres\bin\pg_ctl.exe" stop -D "$R6" -m fast -w -t 30`
      Pop $R7
    ${EndIf}
  ${EndIf}
!macroend

!macro customInit
  ; DisplayVersion of the current install (this user's, else the all-users one).
  ReadRegStr $R0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ${If} $R0 == ""
    ReadRegStr $R0 HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ${EndIf}

  ${If} $R0 != ""
    ; Numeric cores: "1.0.2-local.3" -> "1.0.2" (unchanged when there is no "-").
    ${WordFind} "$R0" "-" "+1" $R1
    ${WordFind} "${VERSION}" "-" "+1" $R2
    ; 0 = equal, 1 = installed is newer, 2 = this installer is newer.
    ${VersionCompare} "$R1" "$R2" $R3

    StrCpy $R4 "0"
    ${If} $R3 == "1"
      StrCpy $R4 "1"
    ${ElseIf} $R3 == "0"
      ; Same X.Y.Z: a release must not be replaced by its own test build.
      ${If} $R1 == $R0
      ${AndIf} $R2 != "${VERSION}"
        StrCpy $R4 "1"
      ${EndIf}
    ${EndIf}

    ${If} $R4 == "1"
      MessageBox MB_OK|MB_ICONSTOP "A newer version of ${PRODUCT_NAME} ($R0) is already installed on this computer.$\r$\n$\r$\nThis installer is for an older version (${VERSION}), so it will not install. Nothing was changed." /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}

  !insertmacro mdStopOrphanDatabase
!macroend
