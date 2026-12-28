; 安装升级后刷新已有入口，避免仅重命名旧快捷方式而保留旧程序与图标来源。
; 安装器 APP_ID 保持 Nanpad 以兼容原安装；Shell 使用Helself身份隔离旧任务栏缓存。
; 改名后继续使用已登记的安装目录，避免向旧目录再追加 Helself 子目录。
!macro customPageAfterChangeDir
  !undef MUI_PAGE_CUSTOMFUNCTION_PRE
  !define MUI_PAGE_CUSTOMFUNCTION_PRE helselfInstFilesPre
  Function helselfInstFilesPre
    !ifndef INSTALL_MODE_PER_ALL_USERS
    ${if} $INSTDIR == $perUserInstallationFolder
      Return
    ${endIf}
    !endif
    !ifdef INSTALL_MODE_PER_ALL_USERS_REQUIRED
    ${if} $INSTDIR == $perMachineInstallationFolder
      Return
    ${endIf}
    !endif
    ; 新安装仍保留模板对根目录的保护。
    Call instFilesPre
  FunctionEnd
!macroend

!macro helselfApplyStartup REGISTRY_KEY
  ; 在线引导器显式传入偏好；普通离线安装不传此参数，不改变已有设置。
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/ZH_STARTUP=" $R1
  ${IfNot} ${Errors}
    ${If} $R1 == "1"
      WriteRegStr SHELL_CONTEXT "${REGISTRY_KEY}" "Helself" '$\"$appExe$\"'
    ${ElseIf} $R1 == "0"
      DeleteRegValue SHELL_CONTEXT "${REGISTRY_KEY}" "Helself"
    ${EndIf}
  ${EndIf}
!macroend

!macro helselfSetShortcutIdentity SHORTCUT
  ExecWait '"$INSTDIR\resources\windows-shell\Helself.WindowsShell.exe" --shortcut "${SHORTCUT}" --target "$appExe" --icon "$INSTDIR\resources\helself.ico"' $R0
  ${If} $R0 != "0"
    DetailPrint "Helself shortcut identity failed with exit code $R0"
    MessageBox MB_OK|MB_ICONSTOP "Helself could not configure its Windows shortcut. Exit code: $R0" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
!macroend

!macro customInstall
  !insertmacro helselfApplyStartup "Software\Microsoft\Windows\CurrentVersion\Run"
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    ${if} ${FileExists} "$newStartMenuLink"
      CreateShortCut "$newStartMenuLink" "$appExe" "" "$INSTDIR\resources\helself.ico" 0 "" "" "${APP_DESCRIPTION}"
      !insertmacro helselfSetShortcutIdentity "$newStartMenuLink"
    ${endIf}
  !endif
  !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
    ${ifNot} ${isNoDesktopShortcut}
    ${andIf} ${FileExists} "$newDesktopLink"
      CreateShortCut "$newDesktopLink" "$appExe" "" "$INSTDIR\resources\helself.ico" 0 "" "" "${APP_DESCRIPTION}"
      !insertmacro helselfSetShortcutIdentity "$newDesktopLink"
    ${endIf}
  !endif
  ; 通知资源管理器更新图标，不清空全局缓存，也不重启资源管理器。
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro helselfRemoveStartup REGISTRY_KEY
  ; 只移除指向当前卸载目录的自启项，不碰其他程序或另一安装位置。
  ReadRegStr $R0 SHELL_CONTEXT "${REGISTRY_KEY}" "Helself"
  ${If} $R0 == '$\"$INSTDIR\Helself.exe$\"'
    DeleteRegValue SHELL_CONTEXT "${REGISTRY_KEY}" "Helself"
  ${EndIf}
!macroend

!macro customUnInstall
  ; 覆盖升级也会调用旧卸载器；升级不能删掉用户已经开启的自启偏好。
  ${ifNot} ${isUpdated}
    !insertmacro helselfRemoveStartup "Software\Microsoft\Windows\CurrentVersion\Run"
    ; Remove Electron updater downloads while preserving the user's application profile.
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    RMDir /r "$LOCALAPPDATA\helself-updater"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
    ; Electron 在当前用户注册 nanpad 协议与通知 COM 服务，卸载时只删除仍指向本安装目录的登记。
    ReadRegStr $R0 HKCU "Software\Classes\nanpad\shell\open\command" ""
    ${If} $R0 == '$\"$INSTDIR\Helself.exe$\" $\"%1$\"'
      DeleteRegKey HKCU "Software\Classes\nanpad"
    ${EndIf}
    ReadRegStr $R0 HKCU "Software\Classes\CLSID\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}\LocalServer32" ""
    ${If} $R0 == '$INSTDIR\Helself.exe'
      DeleteRegKey HKCU "Software\Classes\CLSID\{3CB4C0F5-23A6-4BB7-8DB7-49E01A98A844}"
    ${EndIf}
  ${endIf}
!macroend
