; Installs WinFsp together with Telecloudx (required for the drive to accept files over 50 MB).
; Only installs when missing. Windows asks for administrator permission for WinFsp.
!macro customInstall
  IfFileExists "$PROGRAMFILES32\WinFsp\bin\winfsp-x64.dll" telecloudx_winfsp_ok 0
  IfFileExists "$PROGRAMFILES64\WinFsp\bin\winfsp-x64.dll" telecloudx_winfsp_ok 0
  IfFileExists "$INSTDIR\resources\vendor\winfsp.msi" 0 telecloudx_winfsp_ok
    DetailPrint "Installing WinFsp (drive component)..."
    ExecWait '"$SYSDIR\msiexec.exe" /i "$INSTDIR\resources\vendor\winfsp.msi" /passive /norestart' $0
    DetailPrint "WinFsp: exit code $0"
  telecloudx_winfsp_ok:
!macroend

; Replace electron-builder's default StartApp (StdUtils::ExecShellAsUser) so clicking Finish
; spawns Telecloudx asynchronously via CreateProcess instead of blocking the NSIS UI thread
; on Explorer's ShellExecute while Windows Defender scans the fresh executable.
!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    Function TelecloudxStartApp
      SetOutPath "$INSTDIR"
      ${if} ${isUpdated}
        Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --updated'
      ${else}
        Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
      ${endif}
    FunctionEnd
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "TelecloudxStartApp"
  !endif
  !insertmacro MUI_PAGE_FINISH
!macroend
