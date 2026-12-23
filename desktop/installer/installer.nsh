; Custom NSIS hooks for the electron-builder installer (found automatically in
; build.directories.buildResources = installer/).
;
; No downgrades: if a newer version of the app is already installed, this installer refuses to
; run. A newer version may have migrated the clinic's database into a shape an older app does
; not understand. (The app itself also refuses to open newer data — see src/update-guard.ts.)
;
; Versions are X.Y.Z (releases) or X.Y.Z-local.N (local test builds). A test build ranks below
; its release: installing 1.0.2-local.3 over an installed 1.0.2 is a downgrade.

!include "WordFunc.nsh"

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
!macroend
