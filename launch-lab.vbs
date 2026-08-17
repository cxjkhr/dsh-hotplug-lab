Option Explicit
Dim shell, fso, baseDir, nodeExe, controller, command, defaultNode
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
controller = fso.BuildPath(baseDir, "controller.mjs")

' Prefer a standard Node.js install; otherwise fall back to "node" on PATH.
defaultNode = shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
If fso.FileExists(defaultNode) Then
  nodeExe = defaultNode
Else
  nodeExe = "node"
End If

command = Chr(34) & nodeExe & Chr(34) & " " & Chr(34) & controller & Chr(34)
shell.CurrentDirectory = baseDir
shell.Run command, 0, False
WScript.Sleep 1700
shell.Run "http://127.0.0.1:3091", 1, False
