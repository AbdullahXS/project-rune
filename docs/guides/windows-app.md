# Rune for Windows

Windows 10 or 11, 64-bit, 8 GB of memory. Nothing else has to be installed, and no internet is needed.

## Install

Open `Rune_<version>_x64-setup.exe`. It installs for your Windows account only and needs no administrator. Rune then opens from the Start menu, and by double-clicking a `.rune` file.

Until the installer carries a paid signature, Windows shows "Windows protected your PC". Check that the file comes from where you expect it, then choose **More info** and **Run anyway**.

## Design

Projects are kept on this computer and saved while you work. **Export** makes websites, React projects, and PDF, PNG, JPEG, WebP and SVG files; a `.rune` file holds a whole project for another computer.

**History** shows earlier versions beside the design of today. Rune keeps one when a project opens and about every ten minutes while you work; give one a name to keep it for good. Bring back everything, one page, or a single deleted element. Restoring can be undone.

## Clients, jobs, reviews and deliveries

**Sign in**, then **Use on this computer**. Rune starts a private workspace of its own: no account, no password, no server. It runs only while Rune is open and is reachable only from this computer. Its database has a random password of its own, so other programs and Windows accounts cannot read it.

Links for clients need a Rune server they can reach. To work with others, choose **Sign in** and enter the server's address; see [Deployment](deployment.md). Email, card payments and company sign-in also need a server.

## Where things are

| | |
|---|---|
| Projects | `%LOCALAPPDATA%\dev.rune.desktop` |
| The workspace on this computer | `%LOCALAPPDATA%\dev.rune.desktop\service` |

To back up, close Rune and copy the whole folder. Uninstalling leaves it in place unless you tick **Delete the application data**.

## When something is wrong

- A damaged project opens from its last good copy; the damaged file is kept.
- **Settings** shows the problems Rune recorded. Nothing is sent anywhere.
- If the workspace does not start, `service\service.log` in the folder above says why. Your designs are not affected.
