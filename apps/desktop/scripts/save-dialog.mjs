/** Fills in Windows' own dialog of the running app, for the check scripts. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { id, root } from "./app-window.mjs";

/**
 * Windows' dialog "Save as" or "Open": the name goes into its field (1001 or 1148), and its first
 * button (1) is pressed.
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
  $name = $dialog.FindFirst($any, (Find-All (Test-Is $A::AutomationIdProperty $env:RUNE_FIELD) (Test-Is $A::ClassNameProperty 'Edit')))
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

/** Rune's own question before it goes away: reads it, and presses OK (1) or Cancel (2). */
const ANSWER = `
  $ErrorActionPreference = 'Stop'
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  Add-Type -Namespace Rune -Name Win -MemberDefinition '
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint what, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);'
  $A = [Windows.Automation.AutomationElement]
  $any = [Windows.Automation.TreeScope]::Descendants
  $ids = @(Get-Process rune | Where-Object Path -eq $env:RUNE_EXE | ForEach-Object Id)
  $isDialog = New-Object Windows.Automation.PropertyCondition($A::ClassNameProperty, '#32770')
  $box = $null
  foreach ($try in 1..60) {
    foreach ($id in $ids) {
      $mine = New-Object Windows.Automation.PropertyCondition($A::ProcessIdProperty, $id)
      foreach ($w in $A::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $mine)) {
        if ($w.Current.ClassName -eq '#32770') { $box = $w }
        else { $found = $w.FindFirst($any, $isDialog); if ($found) { $box = $found } }
      }
    }
    if ($box) { break }
    Start-Sleep -Milliseconds 250
  }
  if (-not $box) { throw 'No question came' }
  $box.FindAll($any, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name }
  $handle = [IntPtr]$box.Current.NativeWindowHandle
  # The newer kind of window takes the number of a button; the older kind takes it as a command.
  [void][Rune.Win]::PostMessage($handle, 0x466, [IntPtr][int]$env:RUNE_ANSWER, [IntPtr]::Zero)
  [void][Rune.Win]::PostMessage($handle, 0x111, [IntPtr][int]$env:RUNE_ANSWER, [IntPtr]::Zero)
  foreach ($try in 1..40) { if ([Rune.Win]::IsWindow($handle)) { Start-Sleep -Milliseconds 250 } }
  if ([Rune.Win]::IsWindow($handle)) { throw 'The question did not close' }
`;

/** Runs a script without standing still: a page needs Playwright to go on, for its workers. */
async function powershell(script, env) {
  const run = spawn("powershell", ["-NoProfile", "-Command", script], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "inherit"],
    timeout: 120_000,
  });
  let said = "";
  run.stdout.setEncoding("utf8").on("data", (text) => {
    said += text;
  });
  const code = await new Promise((ok, no) => run.once("close", ok).once("error", no));
  if (code !== 0) throw new Error("Windows' dialog was not as expected. The reason is above.");
  return said;
}

/** Waits for the question that contains `words`, and answers it. */
export async function answerQuestion(exe, words, yes) {
  const said = await powershell(ANSWER, { RUNE_EXE: resolve(exe), RUNE_ANSWER: yes ? "1" : "2" });
  if (!said.includes(words)) throw new Error(`Another question came: ${said}`);
}

/** Waits for the dialog and opens a file of this check in it. */
export async function openFrom(exe, from) {
  const path = resolve(from);
  if (/^(\.\.|[a-z]:)/i.test(relative(resolve(root, ".tmp"), path)) || !existsSync(path))
    throw new Error(`${path} is not a file of this check`);
  if (id === "dev.rune.desktop") throw new Error("Use a copy of build:check, with --id");
  await powershell(FILL, {
    RUNE_EXE: resolve(exe),
    RUNE_TO: path,
    RUNE_FIELD: "1148",
    RUNE_OVER: "",
    RUNE_PROPOSED: process.env.RUNE_SAVE_IN,
  });
}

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
  await powershell(FILL, {
    RUNE_EXE: resolve(exe),
    RUNE_TO: path,
    RUNE_FIELD: "1001",
    RUNE_OVER: over ? "1" : "",
    RUNE_PROPOSED: everyday ? "" : process.env.RUNE_SAVE_IN,
  });
}
