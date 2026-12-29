/** Fills in Windows' own dialog of the running app, for the check scripts. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { id, root } from "./app-window.mjs";

/**
 * Windows' dialog "Save as": the name goes into its field (1001), and its first button (1) is pressed.
 * All by their numbers, without mouse or keyboard, so it does not matter what else is on the screen.
 *
 * This is somebody's computer. So Save is only pressed when the dialog is in the folder of this check
 * and the name in it is the one that was meant, both read back from the dialog. If Windows then asks
 * whether to replace a file, the answer is No, unless the check asked for it and the file is its own.
 */
const FILL = `
  $ErrorActionPreference = 'Stop'
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  # PostMessage does not wait: the question that may follow would keep a click from ending.
  Add-Type -Namespace Rune -Name Win -MemberDefinition '
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint what, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr window, uint what, IntPtr w, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr window, uint what, IntPtr w, string text);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr window, uint what, IntPtr w, System.Text.StringBuilder text);'
  $A = [Windows.Automation.AutomationElement]
  $any = [Windows.Automation.TreeScope]::Descendants
  $all = [Windows.Automation.Condition]::TrueCondition
  function Test-Is($what, $value) { New-Object Windows.Automation.PropertyCondition($what, $value) }
  function Find-All($a, $b) { New-Object Windows.Automation.AndCondition($a, $b) }
  $ids = @(Get-Process rune | Where-Object Path -eq $env:RUNE_EXE | ForEach-Object Id)
  $dialog = $null
  foreach ($try in 1..120) {
    foreach ($id in $ids) {
      $windows = $A::RootElement.FindAll([Windows.Automation.TreeScope]::Children, (Test-Is $A::ProcessIdProperty $id))
      foreach ($w in $windows) {
        if ($w.Current.ClassName -eq '#32770') { $dialog = $w }
        else { $found = $w.FindFirst($any, (Test-Is $A::ClassNameProperty '#32770')); if ($found) { $dialog = $found } }
      }
    }
    if ($dialog) { break }
    Start-Sleep -Milliseconds 500
  }
  if (-not $dialog) { throw 'No dialog came' }
  $window = [IntPtr]$dialog.Current.NativeWindowHandle
  Start-Sleep -Milliseconds 500
  function Send-Click($number) {
    $b = $dialog.FindFirst($any, (Find-All (Test-Is $A::AutomationIdProperty $number) (Test-Is $A::ClassNameProperty 'Button')))
    [void][Rune.Win]::PostMessage([IntPtr]$b.Current.NativeWindowHandle, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero)
  }
  function Stop-Here($why) { Send-Click '2'; throw "$why Nothing was saved." }

  if ($env:RUNE_PROPOSED) {
    $where = @($dialog.FindAll($any, (Test-Is $A::ClassNameProperty 'ToolbarWindow32')) | ForEach-Object { $_.Current.Name })
    if (-not ($where | Where-Object { $_.EndsWith($env:RUNE_PROPOSED, 'OrdinalIgnoreCase') })) {
      Stop-Here "The dialog is not in the folder of this check: $($where -join ' | ')"
    }
  }
  $name = $dialog.FindFirst($any, (Find-All (Test-Is $A::AutomationIdProperty '1001') (Test-Is $A::ClassNameProperty 'Edit')))
  if (-not $name) { Stop-Here 'The dialog has no field for the name.' }
  $field = [IntPtr]$name.Current.NativeWindowHandle
  $there = New-Object Text.StringBuilder 1000
  foreach ($try in 1..10) {
    # Marked and typed over. A name that is merely set stands in the field, and the dialog saves under
    # the one it proposed itself.
    [void][Rune.Win]::SendMessage($field, 0xB1, [IntPtr]::Zero, [IntPtr](-1))
    [void][Rune.Win]::SendMessage($field, 0xC2, [IntPtr]1, [string]$env:RUNE_TO)
    Start-Sleep -Milliseconds 300
    [void][Rune.Win]::SendMessage($field, 0x0D, [IntPtr]$there.Capacity, $there)
    if ($there.ToString() -ceq $env:RUNE_TO) { break }
  }
  if ($there.ToString() -cne $env:RUNE_TO) { Stop-Here "The name did not get into the dialog: $there" }
  Send-Click '1'

  # "Replace it?" is asked in a window of its own; 6 stands for Yes, 7 for No.
  $number = if ($env:RUNE_OVER) { 6 } else { 7 }
  # Not by its kind: from outside, Windows calls these buttons panes.
  $isAnswer = New-Object Windows.Automation.OrCondition((Test-Is $A::AutomationIdProperty "CommandButton_$number"), (Find-All (Test-Is $A::AutomationIdProperty "$number") (Test-Is $A::ClassNameProperty 'Button')))
  $up = [Windows.Automation.TreeWalker]::ControlViewWalker
  $asked = $false
  foreach ($try in 1..40) {
    if (-not [Rune.Win]::IsWindow($window)) { break }
    $places = @($dialog)
    foreach ($id in $ids) {
      $places += @($A::RootElement.FindAll([Windows.Automation.TreeScope]::Children, (Find-All (Test-Is $A::ProcessIdProperty $id) (Test-Is $A::ClassNameProperty '#32770'))))
    }
    foreach ($place in $places) {
      try {
        $answer = $place.FindFirst($any, $isAnswer)
        if (-not $answer) { continue }
        $question = $answer
        while ($question -and $question.Current.ClassName -ne '#32770') { $question = $up.GetParent($question) }
        $handle = [IntPtr]$question.Current.NativeWindowHandle
        if ($handle -eq [IntPtr]::Zero -or $handle -eq $window) { continue }
        $asked = $true
        # Its own kind of window takes the number of a button; the older kind takes it as a command.
        [void][Rune.Win]::PostMessage($handle, 0x466, [IntPtr]$number, [IntPtr]::Zero)
        [void][Rune.Win]::PostMessage($handle, 0x111, [IntPtr]$number, [IntPtr]::Zero)
      } catch { }
      if ($asked) { break }
    }
    if ($asked) { break }
    Start-Sleep -Milliseconds 250
  }
  if ($asked -and -not $env:RUNE_OVER) {
    Start-Sleep -Milliseconds 500
    Stop-Here 'A file is there already. The answer was No.'
  }
  foreach ($try in 1..40) { if ([Rune.Win]::IsWindow($window)) { Start-Sleep -Milliseconds 250 } }
  if ([Rune.Win]::IsWindow($window)) { Stop-Here 'The dialog did not close.' }
  if ($env:RUNE_OVER -and -not $asked) { throw 'Windows did not ask whether to replace the file' }
`;

/**
 * Waits for the dialog and saves to that path in .tmp, or on a drive that the check made itself.
 * `over`: a file of this check is there, and Windows has to ask about it.
 */
export async function saveAs(exe, to, { over = false, drive } = {}) {
  const path = resolve(to);
  const mine = !/^(\.\.|[a-z]:)/i.test(relative(resolve(root, ".tmp"), path));
  if (!mine && (over || !drive || !path.startsWith(`${drive}:\\`)))
    throw new Error(`${path} is not a file of this check`);
  if (over !== existsSync(path)) throw new Error(`${path} is ${over ? "not " : ""}there`);
  // Only the copy of build:check starts its dialogs in the folder of the check.
  const everyday = id === "dev.rune.desktop";
  if (everyday && !process.env.CI) throw new Error("Use a copy of build:check, with --id");
  // Not execFileSync: while this script stands still, Playwright does not let new workers of the page
  // begin, and an export that needs one would never come to its dialog.
  const filling = spawn("powershell", ["-NoProfile", "-Command", FILL], {
    env: {
      ...process.env,
      RUNE_EXE: resolve(exe),
      RUNE_TO: path,
      RUNE_OVER: over ? "1" : "",
      RUNE_PROPOSED: everyday ? "" : process.env.RUNE_SAVE_IN,
    },
    stdio: ["ignore", "inherit", "inherit"],
    timeout: 120_000,
  });
  const code = await new Promise((ok, no) => filling.once("exit", ok).once("error", no));
  if (code !== 0) throw new Error("Windows' dialog was not filled in. The reason is above.");
}
