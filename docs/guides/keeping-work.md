# Keep your work safe

Rune saves while you work. There is no Save button to forget. Your projects are on your device: in the Windows app in a folder of your account, in a browser in that browser's own storage. Nobody else has a copy unless you make one.

## Back up everything

Do this before you change computers, clear a browser or reinstall Windows, and now and then in between.

1. On the start page open the **…** menu and choose **Backup…**
2. Choose **Back up**. Rune packs everything into one file.
3. Choose **Save** and pick a place on another disk or a stick.

The file ends in `.runebackup`. It holds your projects with their earlier versions, brand kits, saved items and settings, and all pictures, fonts, films and sounds in use.

It leaves out:

- sign-ins and keys for online AI
- the workspace on this computer in the Windows app, with its clients, jobs and deliveries. See the next section
- what is on a server. Whoever runs the server backs it up

The file is not encrypted. Anyone who has it can open your projects.

## Bring a backup back

1. Open **Backup…** on the start page.
2. Under **Restore** choose **Choose file…** and pick the `.runebackup` file.

Restoring only adds. A project you already have stays as it is. If the one in the backup is different, it is put beside yours. At the end Rune lists what was added, what was here already and what could not be read. If the file is damaged, Rune says so and changes nothing.

You can restore on another computer, and from the browser into the Windows app or the other way round.

## Clients, jobs and deliveries on this computer

Only if you use the workspace on this computer in the Windows app. It is a database of its own, and no part of the backup file.

To save it:

1. Open **Backup…** and choose **Show folder**. The Explorer shows a folder named `service`.
2. **Close Rune.** A copy made while Rune is open can be useless.
3. Copy the whole `service` folder to another disk.

To bring it back, install the same version of Rune or a newer one and open it once. Close Rune, then put the folder in the same place, `%LOCALAPPDATA%\dev.rune.desktop\service`. If there is one already, rename it first: Rune uses one or the other and cannot join them.

Keep the copy as safe as the clients' files themselves. It is not encrypted, and it holds what opens the workspace.

An owner can also make an archive: in the settings of the organisation, **Take everything out**, **Make an archive**. It is for reading and handing on: the projects in it open in Rune, but clients, jobs, reviews and deliveries are lists and files. **Rune cannot read them back in.**

## Keep one project in a file

For Windows and Mac. Useful for a folder that another program copies to your other computers, or for a stick.

1. Open the project. In the **File** menu choose **Project file…**
2. Choose **Choose file…** and pick a folder and a name.

From then on Rune writes the project into that file by itself: about ten seconds after your last change, and when you close Rune. **Save now** does it at once. **Stop** ends it; the file stays where it is.

The project is still saved in Rune as well. The file is a copy, so nothing is lost when it cannot be written. Rune then says which file is not up to date and why:

| Rune says | What to do |
|---|---|
| Another program has this file open | Close it there, then **Try again** |
| The file or its folder is read-only | Allow writing, or choose **Another file…** |
| The file or its folder is not there | Put the stick back in, then **Try again** |
| There is not enough free space | Make room, then **Try again** |
| The file was changed outside Rune | Somebody else wrote it. To see their version first, open a copy of the file in Rune. **Replace it** overwrites their version with yours |

Two people cannot work on one file at the same time: Rune merges changes only in projects that are in the cloud (see "Working together"). A file can belong to one project only.

To give a project to somebody once, use **Export** instead.

## Working together

A project in a workspace of your organisation can be open with several people at once. The top bar says who is there.

- What others change comes into your design by itself, between two of your own steps. You never have to choose a version for it.
- Without a connection you go on working. When it is back, your work and theirs are put together.
- If two of you set the same value, the later one stays. Rune says "Changed by two" and puts the other version in the history (File, Version history).
- What one deletes while another works on it stays.
- Undo takes back your own steps, as long as nobody has changed the same place since.
- Rune asks only when it cannot put both together, for example when your changes break a rule of the design only in combination. Then you can keep both.

Who may change a project is set by the roles in Team. Whoever may only view gets a copy.

## Work without the internet

**The Windows app** needs no internet to design, save and export. All fonts for designs come with it.

**In a browser** open Rune once with the internet and open the project you want to take along. After that Rune starts, edits, saves and exports without it: websites, PDFs, pictures and films.

- Fonts you have already used on this device work. A font you choose for the first time needs the internet; until then the design shows another one.
- Your projects are in this browser only. Clearing its data deletes them, so make a backup first.

These always need the internet: signing in to a server, sharing links, publishing, online AI, the search for pictures and new downloads.
