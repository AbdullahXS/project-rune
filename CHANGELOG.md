# Changelog

All notable changes to Project Rune. Format based on Keep a Changelog; versions follow SemVer once releases begin.

## [0.5.0-beta.3]
In development, not released yet.

### Changed
- For developers: the test of the start page waits longer on computers without a graphics card.

## [0.5.0-beta.2]
**Rune for Android, Mac, iPhone and iPad.** The same Rune as on Windows, as an app for each of them. How to install each one is in the guide "Rune on Android, Mac and iPhone".

### New
- **Android.** An app for phones and tablets with Android 8 or later.
- **Mac.** One app for Apple silicon and Intel, from macOS 13.3.
- **iPhone and iPad.** An app file for iOS 16.4 or later. Apple lets no iPhone open it directly: you sign it with your own Apple ID first.

### Mended
- Dragging from the bar with a tool's settings no longer selects the words of the whole window.

### Good to know
- These three are new and have been tried by automatic tests only, not by hand on real devices. Keep copies of work that matters.
- The local service of the Windows app is not part of them.

## [0.5.0-beta.1]
**From one design to all of them, and from Rune straight to the web.** Every kind of work now has an editor of its own, a design can live in many sizes at once, a finished site gets an address without leaving Rune, and Rune in the browser works with fingers and pen. This is the first beta.

### Please read before you update
- **Print PDFs of artboards had wrong colours.** With "Print PDF", greys and dark colours came out white or much too light. This is mended. If you made such a file with 0.2.0-alpha.1 or 0.3.0-alpha.1, export it again before it goes to a printer.
- **Pictures were missing in some files.** In PowerPoint and email every placed picture was blank, and background pictures and uploaded fonts were missing in images and PDFs. Mended: export such files again.
- **Private parts of pictures stay with you.** What you crop away, and where and when a photo was taken, is no longer in any export or published page. Publish sites with cropped pictures or photos again; until then the old files stay on the web.
- **Review links show only the pages you choose.** Until now such a link answered with the whole project, hidden layers included. Links you sent before wait until your team opens Rune once; it prepares them by itself.
- **Deleted work is now really erased, after 30 days.** Projects, library files and organisations wait in "Recently deleted" and can be brought back until then. What was deleted before this update gets 30 days from the day of the update. If you run your own server, make a backup first; `DELETED_KEEP_DAYS` changes the days, and 0 switches the erasing off.
- **Ray-traced pictures come out clean.** Grain stayed however long you let them compute; now every further ray takes some of it away. Export important ones again.

### The big things
- **Work together in one project.** Open it at the same time as others of your organisation: what they change appears in your design by itself, and you see what they have selected, with their name. Nobody has to choose a version any more. Work without a connection and it comes together when you are back. If two of you change the same thing, Rune says so, keeps the later one and puts the other in the history. What one deletes while another works on it stays. This also holds for two tabs of your own, and guests see that somebody is there, but no names.
- **Share and talk without leaving the editor.** Press Share to give a project to your team and copy a link that leads colleagues to the very page. Comment on an element, call somebody with @, answer and mark it done. The bell on the start page and in the editor takes you to the comment. Clients never see any of it.
- **Your team's projects on the start page.** Choose your organisation there and see who changed each project last. The versions in the cloud say whose work they are.
- **Open what the client sent.** Drop an SVG, Photoshop, PDF or Illustrator file on Rune and go on working with live words, groups, masks and pictures.
- **My assets.** Every file of all your projects in one place, with tags, collections, search, licences and where it is used. Save your own templates, and collect everything for a hand-over.
- **Mock-ups.** Put a page on a phone, a book, a box, a shirt or a billboard, as a 3D scene that follows your page.
- **Films under review.** Your client plays the film on any phone without an account and comments on a moment. The next round shows what they asked and what changed.
- **Change it once.** A phone number changed? Rune finds every delivered file that still shows the old one, makes the new versions, shows both side by side with the change marked, and sends them in one go. Your client opens them under the same link and sees which files are new.
- **Publish to the web.** Give a website or an interactive prototype its own address, with a password if you like. Publish again, go back to an earlier version, or take it down. Your own server needs a second domain for this.
- **Prototypes that feel like the finished thing.** Link screens, choose how one moves to the next, let something happen on hover or after a moment, and keep a menu in place while the page changes behind it. Walk through it in Rune or at its own address.
- **Hear from your visitors.** Put a contact form on a published site and read the messages in Rune. Count how often each page is opened, if you switch it on, without cookies or anything about who came. Check at any time whether the site answers and its links work.
- **One design, every size.** Make it once and keep the post, the story, the banner and the poster in step. Change the master and the others follow; what you adjusted by hand in one size stays. Export them all together.
- **16 editors, each with its own set-up.** Tools, panels, material and parts fit the work at hand: price tags for ads, invoice lines for documents, nutrition tables for packaging. 111 new parts are ready to insert, and everything else is still one step away.
- **A 3D editor you can simply use.** Click anything to pick it, then move, turn or scale it with clear handles and live numbers. Orbit, pan and zoom through the scene, or click an axis for front, side and top. New objects land beside the others, lights point where you drag them, and "Edit shape" pulls a side out of a box.
- **One design in several languages.** Translate in a list beside the design, or hand a file to your translator and read it back. Each language is exported and published as its own page, with links between them, dates, numbers and prices written its way.
- **3D shapes joined, cut and dropped.** Join two bodies, cut one out of the other or let them fall, also in the Windows app and on your own server.
- **Arabic, Hebrew and Urdu.** Right-to-left and mixed text runs correctly on pages, in films, and in website, SVG, PDF, PowerPoint and email files.
- **A second monitor.** Move layers, inspector, timeline or a full preview into a window of their own.
- **Fingers and pen.** The canvases for pages, drawings, films, 3D and photos answer to touch, and the whole editor fits a tablet or a phone.

### On tablets, phones and other browsers
- **Fingers:** tap to pick, drag to move, hold for the menu. Two fingers move and zoom the view; a tap with two undoes, with three redoes.
- **Pen:** draw with pressure. Once a pen is in use, one finger moves the view while you draw, and a resting hand is ignored.
- **A layout for small screens:** on a phone the tools lie below the canvas and panels open as sheets. Every tool is still there. In 3D, the buttons beside the view no longer lie over the arrows that move an object.
- **Technical drawings on a phone** use the whole width: tools above, settings below.
- **Narrow phones:** every button of the top bar fits on 360 px, also when you can request a review. Where there is no room for the bell, you find it on the start page.
- **Without a connection** the canvas shows the fonts of your design, not a stand-in.
- **Rune on the home screen:** add it from your browser, and it opens like an app and works without a connection.
- **Large photos and background pictures are in every file you export from Safari**, on a Mac, an iPhone or an iPad. They could be missing without a word. If you exported there before, look at those files again.
- **Exported pictures are solid up to the edge.** At some sizes the outermost rows of pixels were slightly see-through. See-through BMP files now also open on a Mac.
- **A click on a new picture always counts.** Pressed in the moment its preview appeared, a picture just uploaded was not placed. The same could happen to "New project" right after the first start.
- **Safari and Firefox:** where a browser cannot write a kind of picture, sound or film, Rune uses the nearest one that works, or says so before you export. Saving goes on after the browser has put a tab to sleep. Where it cannot draw films and 3D at all, Rune now says so instead of "Something went wrong."

### Files that print and read well
- **PDF with real text** and working links, and PDFs that can be read aloud.
- **Hundreds of designs from Excel**, each row checked for missing pictures and text that does not fit.
- **Outlined words are there in Firefox too.** Letters with an outline in another colour were missing from PDFs opened there. Export such PDFs again.
- **Hebrew and Arabic can be searched in every PDF**, also where the words had to become a picture.
- **Arabic copied from a PDF is spelt right.** Letters that look alike in the middle of a word could be mixed up. Brackets beside Hebrew are read in their place. Export such PDFs again.
- **Dotted lines** are dotted in PDFs. They came out as one solid line. Export such PDFs again.
- **Links without a type size of their own** are as large in PDF and SVG files as on the page, and stay text instead of becoming a picture.
- **The photographer's name stays** in the pictures of PowerPoint and email files, as in the other files.
- **Print preview** on coated or uncoated paper or with your printer's profile, and colours with an ink of their own.
- **Design tokens** in the W3C format, in and out.

### Film
- **Speed:** let a clip change its speed, stand still or run backwards.
- **Exports go on in the background**, one after another, and long films need no more memory than short ones.
- **Music made on your device**, written to the length of your film.
- **Cut between several cameras.** Clips line up by their sound; watch them side by side and cut with a click or a number key.
- **Steady shaky footage**, as strongly as you like, without empty edges.
- **Find works in films:** sounds, colour looks, pictures and icons, straight into the film.
- **Buttons beside a clip have room for their words:** Split, Freeze, Reverse and Reset no longer run into each other, nor Import and Save as under subtitles.

### Find the right thing faster
- **Best fit first.** With a picture frame selected, results are ordered by how well they suit it and how readable your text stays.
- **Fonts by the slider.** Where a font has them, set width, softness, optical size or an exact weight, on the canvas, in websites and in print.
- **Try before you place.** Step through pictures inside your own design with the arrow keys.
- **Never the same picture twice by accident.** Rune tells you when you already used one in another project.
- **Missing a font?** See the open font that moves your lines least, and switch in one step.
- **From a link:** bring in a picture or a published spreadsheet. Credits are collected for you, to copy or to add as a page.

### Fewer mistakes
- **Layout check** finds overlapping, covered or cut-off text and logos before your client does.
- **Rules instead of locks:** let others change a text, but only within the type sizes, lines and colours you allow.
- **Try longer text** to see whether a page survives a longer language or real data.
- **Import report:** what was kept, changed or dropped from an SVG, PSD or DXF file.
- **A project in a file of your choice**, in the Windows app: pick a folder or a USB stick under File, "Project file…", and Rune keeps the file up to date. If somebody else changed it, Rune asks before it replaces it.

### Working with clients
- **Live:** reviews, comments and deliveries appear as they happen, and you see who else has a project open.
- **Deliveries that stay current:** see when a design has moved on and what changed, and send the new version. Old links can lead to it.
- **Find any delivered file** by the words, colours, pictures and fonts in it. A file you send again counts on (`_v2`, `_v3`); an unchanged one keeps its name.
- **Take everything out:** projects, library, delivered files and records of an organisation in one archive.
- **See who did what:** a log of important changes for the organisation, and your own recent sign-ins, refused ones included.
- **Know what a file is made of.** Every delivery lists its pictures, fonts and sounds with source and licence. The list goes to the recipient too.
- **"Which file is this?"** Drop any file on Rune and see whether, when and to whom you delivered it. **Make again** rebuilds an earlier delivery as a new draft.
- **Earlier comments** in a new review round show whether their part of the design has changed since. A client reads "Not changed" only when Rune knows what they saw before.
- **Invitation links** open in front, also in a tab where somebody is signing in.
- **QR codes** for links, on screen or saved for print.

### Easier on the eye
- Choose your own keyboard shortcuts. Rune warns when one is taken, and shows Mac signs on a Mac.
- Spelling is checked while you write, with a switch in Settings.
- Choose the picture that chat apps and social networks show for a link to your site.
- On websites, a button with a link keeps its words in the middle. Until now they slipped to the top left as soon as the button had a fixed size.
- Words and icons stand on one line in every button, list and menu.
- Dropdowns, search fields, switches, tick boxes and windows look the same everywhere.

### Faster
- **Saving a large design to the server** takes a moment instead of seconds, and no longer holds up everyone else who works there.
- **Smoother 3D bodies** by subdivision appear in less than half the time.

## [0.3.0-alpha.1]
### Added
- **RAW photos:** open DNG and the files of common cameras, develop them and change your mind at any time.
- **Film editing:** ripple, roll, slip and slide, transitions, subtitles, colour looks and scopes, sound effects, tracking and formulas.
- **3D modelling:** edit bodies by their points, edges and faces, add modifiers, lay textures flat, let things fall, and make ray-traced pictures.
- **Interfaces:** component variants, light, dark and other modes, variables, interactions, overlays, and a code view.
- **Documents:** parent pages, text that flows from box to box, tables, a baseline grid, contents, hyphenation and pages filled from data.
- **Vector:** lines of varying width, a shape builder, brushes along a line and blends between shapes.
- **Technical drawing** at true scale, with dimensions, snapping, and DXF in and out.
- **Charts** from a table, **packaging** cut and fold lines with a 3D view, and **sprite sheets**.
- **Online AI, off by default:** use your own key for drafts and translations. Rune does everything else without it.

### Fixed on 2026-12-28
- **The installer starts on every computer.** On some it stopped with "vcruntime140.dll was not found". If you saw this, download the installer again. An installed Rune is not affected.

## [0.2.0-alpha.1]
### Added
- **A new look:** a menu bar with every command, a calmer toolbar, and roomy tools on both sides. Rune now has colours of its own: verdigris on black or white, with a mineral colour for each kind of tool.
- **Workspaces:** 16 kinds of work, from websites to packaging, each with its own tools, sizes and templates.
- **Photo editor:** layers, masks, selections, brushes, healing, clone, curves and other adjustments that stay editable. Opens and saves PSD.
- **More exports:** print PDF with bleed, marks and CMYK, plus TIFF, GIF, AVIF, ICO, PowerPoint and more.
- **Guided mode** for every kind of element, and a user guide inside the app.
- **Appearance settings:** interface size, density, higher contrast, colour-blind-safe colours, larger targets, names on icons.
- **Create:** make patterns, shapes, scenes, logo marks and textures by rule. Change them live, compare 12 variations, and open them again later with their settings.
- **Find:** built-in gradients, textures, drawings, icons, shapes, sounds, colour looks and 3D light, all offline.
- Search Wikimedia Commons, The Met, Iconify and Fontsource when you ask for it. The Windows app also searches Poly Haven for textures, 3D light and models, and tells it only that Rune is asking. Licences and credits stay with what you use, and a credits list can be copied.

## [0.1.0-alpha.4] - 2026-12-24
### Added
- **Small updates:** from this version on, Rune fetches only what changed, a few megabytes instead of the whole installer. Every other file is checked first; if one is not as delivered, nothing is changed and Rune fetches the whole installer instead.
- **About Rune** in the start page's menu: the version, what is new in each version, and details to copy when you ask for help.
- **Where used, replace** in the menu of a picture or drawing under Assets: every place it appears, drawn as it looks on its page. Choose another one, see it in each place first, and replace it in all of them or only some, in one step that can be undone. For fonts it lists the places.
- The export dialog says beforehand what the chosen format loses (motion, hover effects, links, background blur), shows the elements, and offers a format that keeps it. It also names files missing on this device, and sizes too large to draw.

## [0.1.0-alpha.3] - 2026-12-23
### Added
- Phase 0 planning document and architecture decision records.
- `@rune/document` v1: document schema, operations, transactions, undo/redo, validation, migrations, JSON Schemas.
- `@rune/compiler` v0: Visual DNA and style compilation to CSS.
- Backend foundation: authentication, projects with revisions and snapshots.
- CI workflow and contributor documentation.
- Rune Studio editor shell: projects home, local autosave, `.rune` import/export, canvas, layer tree, inspector.
- `node.updateProps` accepts `unset` to remove optional props.
- Property-based and fuzz test suite for `@rune/document`.
- One-command local API (`pnpm api:dev`) with an embedded Postgres; OpenAPI contract with drift test.
- Studio sign-in and cloud sync with revision conflicts resolved by the user.
- Style inspector, drag-and-drop layer tree, inline text editing, structural shortcuts.
- `@rune/patterns` section library (14 responsive sections) in the Insert menu.

- Six site templates and a new-project gallery with live previews.
- Additive style props: text wrapping, lists, grid tracks, order, per-side borders, per-corner radius, transforms, transitions (reduced-motion aware), nav/aside landmarks.
- `@rune/presets`: curated palettes, type pairings, scales, brand-colour palettes, DNA diff.
- Design system drawer and brand kits (`.runekit`).
- Playwright end-to-end suite and CI job.
- Studio is now at `/studio`, and every earlier link still works.
- Compositions: a timeline and compositor in Studio for motion graphics. Layers, keyframes and curves, motion paths, parenting, masks and mattes, motion blur, 40 effects, nested compositions, pages as layers.
- Text animators, text on a path, shape operators and 55 editable presets; own presets are kept and shared as `.runepreset`.
- Footage and sound in compositions: import, waveforms, trim and split, volume with keyframes, playback that follows the sound.
- 3D in compositions: solid text and logos with bevels, shapes, `.glb` models, glass, metal and other physically based materials, lights with soft shadows, environments, several cameras with lens blur, letter animators in space. Handles, picking and a free view on the stage; 37 presets for arrivals, camera moves, lighting and materials.
- Particles, smoke, fire, ink and fog as layers, haze with beams of light in 3D scenes, and presets that turn words to dust, sparks, flames or drops while they stay words.
- The Windows app updates itself: **Update** on the start page, or Settings. 0.1.0-alpha.1 and alpha.2 cannot do this yet: install alpha.3 once by hand, over the old version.
- A new Windows installer: seconds instead of most of a minute, and 61 MB instead of 330 MB; a second one brings everything for computers without internet.
- Export to MP4 and WebM with sound, PNG, PNG sequence and WAV, computed on the device.

### Changed
- AI is optional and scheduled last; CI guards that nothing depends on an AI SDK.

### Fixed
- AI actors could change locked elements through `token.delete` with `reassignTo`.
- A migration returning a non-object made `loadDocument` throw instead of reporting `migration-failed`.
- Protocol-relative URLs (`//host`, `/\host`) were accepted as site-relative links.
- Font tokens pointing at missing assets passed validation.
- Hidden elements could reappear at tablet/mobile sizes when a breakpoint set `display`.
- Buttons rendered as links inherited the link underline.
