# Rune for Windows

Windows 10 or 11, 64-bit, 8 GB of memory. Nothing else has to be installed.

## Install

Open `Rune_<version>_x64-setup.exe` and choose **Install**, or **Change folder** first. It takes a few seconds, for your Windows account only, and needs no administrator. Rune then opens by itself; later from the Start menu, or by double-clicking a `.rune` file.

Rune draws its window with Microsoft Edge WebView2, which Windows 11 and nearly every Windows 10 have. If it is missing, the installer gets it from Microsoft. For a computer without internet, take `Rune_<version>_x64-offline-setup.exe`, which brings it along.

Until the installer carries a paid signature, Windows shows "Windows protected your PC". Check that the file comes from where you expect it, then choose **More info** and **Run anyway**.

## Update

When there is a newer version, **Update** appears on the start page. It fetches the new version, checks that it really comes from Rune, installs it and opens Rune again. Projects and settings stay. Nothing is installed until you choose it.

From 0.1.0-alpha.4 on, Rune fetches only the files that changed, usually a few megabytes. It checks the others first. If one is not as it was delivered, or your version is too old for a small update, it fetches the whole installer instead. The version you have is in the start page's "…" menu, **About Rune**.

To look for one, Rune asks GitHub for the number of the newest version when it starts. That request holds nothing about you or your projects; GitHub sees your internet address, as any website does. Switch it off under **Settings**, **Check when Rune starts**, and use **Check for updates** there instead.

Versions before 0.1.0-alpha.3 cannot do this yet: install that one once by hand, over the old one.

## Design

Projects are kept on this computer and saved while you work. [Keep your work safe](keeping-work.md) shows how to back them up, keep one in a file of its own, and work without the internet. **Export** makes websites, React projects, and PDF, PNG, JPEG, WebP and SVG files; a `.rune` file holds a whole project for another computer.

**History** shows earlier versions beside the design of today. Rune keeps one when a project opens and about every ten minutes while you work; give one a name to keep it for good. Bring back everything, one page, or a single deleted element. Restoring can be undone.

## Online AI (optional)

Off unless you switch it on under **Settings**, **Online AI**. Choose Anthropic, OpenAI, Ollama on this computer, or another compatible address, enter a key from your own account there, and choose a model. **Test** uses a few tokens. The service bills you; Rune adds no charge.

It drafts pages, rewrites, shortens and translates text, describes pictures, suggests colours and type, and changes what you selected. You see every suggestion beside the original before it is applied, and one undo takes it back.

Each request sends your words and the elements, texts or pictures it is about, never the whole project. The key is kept in the Windows Credential Manager; **Remove** deletes it.

## Clients, jobs, reviews and deliveries

**Sign in**, then **Use on this computer**. Rune starts a private workspace of its own: no account, no password, no server. It runs only while Rune is open and is reachable only from this computer. Its database has a random password of its own, so other programs and Windows accounts cannot read it.

Links for clients need a Rune server they can reach. To work with others, choose **Sign in** and enter the server's address; see [Deployment](deployment.md). Email, card payments and company sign-in also need a server. If your organisation signs in through its own provider, use Rune in the browser: the app cannot do that yet.

## Where things are

| | |
|---|---|
| Projects | `%LOCALAPPDATA%\dev.rune.desktop` |
| The key for online AI | Windows Credential Manager, `online-ai.dev.rune.desktop` |
| The workspace on this computer | `%LOCALAPPDATA%\dev.rune.desktop\service` |

**Backup…** saves your projects in one file, see [Keep your work safe](keeping-work.md). It leaves out the workspace on this computer, with its clients, jobs and deliveries. To save that too, close Rune and copy the folder `service`. Removing Rune leaves it in place unless you tick **Delete my projects too**.

## When something is wrong

- A damaged project opens from its last good copy; the damaged file is kept.
- **Error log** shows the problems Rune recorded. They are not sent anywhere.
- If the workspace does not start, `service\service.log` in the folder above says why. Your designs are not affected.
