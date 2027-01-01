# Rune guide

Rune is a design program. You can make web pages, app screens, pictures, motion, video and 3D with it. It can also look after the client work around them.

You do not need to know anything about design to start. Words you may not know are in the [Glossary](#glossary).

Rune is in beta. Expect faults and changes. Keep copies of work that matters.

## Install on Windows

You need Windows 10 or 11 (64-bit) and 8 GB of memory.

1. Download the file whose name ends in `x64-setup.exe` from the [Releases page](https://github.com/AbdullahXS/project-rune/releases).
2. Open it. Choose **Install**, or **Change folder** first.
3. Rune opens by itself. Later, open it from the Start menu.

It installs for your Windows account only. It does not need an administrator.

The installer is not signed yet. Windows may say "Windows protected your PC". If the file came from the Releases page, choose **More info**, then **Run anyway**.

Rune draws its window with Microsoft Edge WebView2. Nearly every Windows 10 and 11 computer has it. If yours does not, the installer gets it from Microsoft. For a computer without internet, download the file ending in `x64-offline-setup.exe`.

You can double-click a `.rune` file to open it in Rune.

### Updating

When there is a newer version, an **Update** button appears on the start page. Nothing is installed until you press it. Your projects and settings stay.

## Run in the browser

You can run Rune from its source code. You need [Node.js 24](https://nodejs.org) and pnpm. Type these in a terminal:

```
git clone https://github.com/AbdullahXS/project-rune.git
cd project-rune
corepack enable
pnpm install
pnpm dev
```

Then open `http://localhost:5173` in your browser.

The editor works on its own. Accounts, clients, reviews and deliveries also need the server. It needs Python 3.12 and [uv](https://docs.astral.sh/uv/). Start it in a second terminal:

```
cd backend
uv sync
cd ..
pnpm api:dev
```

## Your first project in five minutes

This makes a simple web page.

1. On the start page, press **New project**.
2. Choose **Website** at the top of the list of types.
3. Pick a template. A template is a ready-made start. Or pick **Blank**.
4. On the right, you can change the colours and fonts.
5. Type a name, then press **Create**.
6. To add a part to the page, press **Insert** in the top bar and pick one.
7. Double-click some words on the page and type your own.
8. Click something on the page. Change how it looks in the panel on the right.
9. Press **Preview** (the play triangle below the page) to try your page.
10. Made a mistake? Press `Ctrl+Z` to undo.

Rune saves as you work. To get files out, see [Exporting](#exporting).

## The start page

The start page lists your projects.

- **Search** finds a project by name.
- You can filter by type, sort by **Last edited** or **Name**, and switch between **Grid** and **List**.
- Each project has a **…** menu with **Rename**, **Duplicate** and **Delete**. If you are signed in, it may also have **Upload**.
- The **…** menu at the top has **Import .rune**, **Organisations**, **Settings**, **Error log** and **Help**.
- **Which file?** in the same menu tells you where a file came from. Drop a picture, PDF, website or film you saved with Rune: it names the project, the page and the day, and says whether the design has changed since. A file that another program has changed or made smaller is not known, and neither is one saved with an older Rune.
- The sun or moon button switches between the light and dark theme.
- The account button signs you in.

### Starting a new project

There are three types: **Website**, **UI design** (app screens) and **Graphic** (posters, slides, social posts and print pieces).

Choose a category, or type in the search box. **Design from your words** lets you type your title and text first, then pick from layouts made for them. It works on your computer and needs no AI service. It is shown when **Generate** is on in **Settings**.

## Kinds of work

Rune groups work into the kinds below. A kind of work is called a workspace. The design underneath is the same in all of them.

This is not the same as the workspaces of an organisation, which are folders for a team. See [Business hub](#business-hub).

### Web and apps

| Workspace | For |
|---|---|
| Website | Responsive pages |
| App and UI | Screens and prototypes |
| Email | Newsletters and mailings |

### Brand and marketing

| Workspace | For |
|---|---|
| Logo and brand | Marks, colours, brand sheets |
| Social media | Posts, stories, covers |
| Ads and banners | Campaign sizes |

### Picture, film and motion

| Workspace | For |
|---|---|
| Photo editing | Retouch, grade, cut out |
| Illustration | Drawing and vector art |
| Video | Cut, grade, titles, sound |
| Motion graphics | Animated titles and effects |
| 3D | Solid type, products, scenes |
| Pattern and texture | Backgrounds and repeats |

### Print and documents

| Workspace | For |
|---|---|
| Presentation | Slides and pitch decks |
| Print | Posters, flyers, cards |
| Document | Reports, menus, invoices |
| Packaging | Labels, boxes, wraps |

## Workspace tools

Choose a kind of work on the start page or in **New project**. Rune then opens the right place: a canvas, the drawing editor, the photo editor, a film or a 3D scene.

**Tools.** The column on the left puts the tools for this kind of work first. Everything else is under **All tools**. **Show names** and **Hide names** switch the labels. In a narrow window the names start hidden.

**Change the workspace.** Use the workspace button in the top bar. Nothing in the design is deleted, and one undo takes it back.

**Arrange the panels.** Use **Arrange panels** in the top bar to put the side panels where you want them, or hide them. Drag the edge of a panel to resize it. Each workspace remembers its own arrangement, and **Reset** brings back the usual one.

Some workspaces have tools of their own:

- **Presentation**: **Speaker view** shows the next slide, your notes and a timer. **Audience window** opens a second window with the slides only.
- **Social media** and **Video**: **Safe areas** shows where an app may cover the picture.
- **Pattern and texture**: **Repeat preview** shows the tile side by side with itself.

## The editor

The editor has these parts.

- **Top bar**: back to projects, the name, the **Guided** and **Advanced** switch, **Insert**, screen sizes, undo and redo, and buttons for history, quality and export.
- **Left panel**: your pages, then **Layers**, **Assets** and **Components**. The **Design system** button is at the bottom.
- **Canvas**: the middle, where your design is.
- **Tools**: the column of buttons beside the canvas.
- **Inspector**: the right panel. It shows settings for what you have selected.

You can drag the edges of the side panels to make them wider. `Ctrl+\` hides or shows both panels.

In narrow windows some buttons move into the **More** menu in the top bar, and the panels open as drawers.

### Pages and frames

A project holds one or more pages or frames. A frame is one screen, poster or slide. Use **Add page** in the left panel. The menu of a page has **Rename and settings**, **Duplicate page**, **Move up**, **Move down** and **Delete page**.

Websites have a **Page** and **All pages** switch below the canvas. **Desktop**, **Tablet** and **Mobile** in the top bar show a web page at each width.

The panel display button above the pages offers **Comfortable** or **Compact** spacing, and switches for **Page pictures** and **Layer colours**.

### Selecting and moving

- Click to select. Hold `Ctrl` and click to select the deepest thing under the pointer.
- Drag to move. Drag a handle to resize.
- Right-click for a menu: cut, copy, paste, duplicate, repeat, group, order, align, flip, hide, lock and more.
- A small bar of actions also appears near what you select.
- Press `Ctrl+K` to open **Commands**. Type the name of almost any action and press `Enter`.
- In **Commands** you can also type a change: "make all headings 48", "h2 bold", "buttons radius 8", "text colour #333". The first line says what will change; `Enter` does it. Name headings (or `h1` to `h6`), text, buttons, links, images, sections or frames, or name nothing to change what is selected. Add "everywhere" to reach the other pages. It knows size, weight, bold, colour, background, radius, opacity, gap, left, center and right.

### Find and replace

Press `Ctrl+F`, or choose **Edit**, then **Find and replace**. It looks on every page, in components, tables, forms and films. Untick what should stay, then press **Replace**. Click a line to go to its place. One `Ctrl+Z` takes everything back.

### Words

Double-click words to type in them, or select them and press `Enter`. While typing, a text bar offers bold, italic, underline, colour, alignment and links.

Right-click words for two more things:

- **Set on a curve:** puts them on an arc. Under **Text on a curve** on the right you change the words, the bend, the size, the spacing and the font. A bend of 100% is a full circle, and a negative one bends the other way. If you change the font of the project later, change something here too, and the words follow.
- **Turn into outlines:** makes a shape of every letter. The words can then no longer be typed.

**Text around a picture.** Lay a picture or shape over a text that is placed freely, select it and turn on **Wrap text** under **Arrange** (Advanced). **Distance to text** sets the room between them, and a phone can have it off. The box of the picture counts, not its outline. Text in the layout of a web page does not run around pictures.

## Tools and keys

Press the letter to pick a tool. After picking a shape or frame tool, click on the canvas for a normal size, or drag to choose the size. Double-click a tool to keep it in your hand. Press `Esc` to go back to **Select**.

| Tool | Key | What it does |
|---|---|---|
| Select | `V` | Pick and move things |
| Scale | `K` | Resize something with its contents |
| Hand | `H` | Drag the view around |
| Zoom | `Z` | Look closer |
| Frame | `F` | A new frame or box |
| Section | `Shift+S` | A part of a web page or app screen |
| Rectangle | `R` | A box |
| Ellipse | `O` | A circle or oval |
| Line | `L` | A straight line |
| Arrow | `Shift+L` | A line with a head |
| Polygon | `Y` | A shape with several equal sides |
| Star | `S` | A star |
| Pen | `P` | Opens a new drawing with the pen |
| Pencil | `Shift+P` | Draw freehand |
| Text | `T` | Words |
| Image | `I` | A picture from your computer |
| Button | `B` | A button |
| Divider | `D` | A dividing line |
| Eyedropper | `E` | Take a colour from what you see |

**Button** and **Divider** are not in Graphic projects. **Section** is not offered on a free frame, such as a poster, or inside a component.

The tool column also has **Shapes and icons**, a searchable library, and **Commands**. The small arrow beside a tool shows more tools like it.

While drawing: `Shift` keeps a shape square, or a line at fixed angles. `Alt` draws from the centre. `Space` moves the shape before you let go. `Ctrl` turns snapping off. You can type a number for an exact size.

## Guided and Advanced

The switch in the top bar changes how much you see. Rune starts in **Guided**.

- **Guided** leads you through clear steps. See [Guided steps](#guided-steps). For web pages and app screens, the layers list can show **Sections** or **Everything**.
- **Advanced** shows every value: arrange, layout, text, fill, stroke, effects and states. It also shows rulers.

Both change the same design. You can switch at any time.

## Guided steps

Select something, or nothing to work on the whole page. Guided shows only the steps that fit: **Look**, **Words**, **Colour**, **Shape**, **Space**, **Arrange**, **Picture**, **Movement** and **Phone**. The choices are shown on your own element, so you see the result before you choose.

- **Reset step** takes back what you changed in this step.
- **Surprise me** proposes a variation. One undo takes it back.
- **Same for all like this** applies the step to similar elements.
- The line that starts with **Changed** lists what differs from the start.

Exact values are in **Advanced**.

## Files from other programs

If Rune does not understand everything in a file, it brings in what it can and a report names what was changed and what was left out. Your original file is only read and never changed.

Drop an SVG, Photoshop, PDF or Illustrator file on a project, paste it, or choose **File**, then **Import file**. On the start page the file becomes a project of its own. **Show** in the report leads to what came in. If a file cannot be read at all, Rune says why, and nothing in your project changes.

A font that is not on your device is replaced by the closest one. The report names both.

### SVG

- **Kept:** shapes, words, groups, embedded pictures, gradients, patterns and cut-outs.
- **Left out:** scripts, links, animations, embedded web pages, files on the internet, soft masks, filter effects other than a plain shadow or blur, and style rules with complex selectors.
- **Changed:** words on a path or standing upright are set straight. Repeating gradients are drawn once. A gradient with more than 8 colours is simplified.
- **Size:** up to 24 MB.

### Photoshop (PSD, PSB)

- **Kept:** groups, words, shapes, pictures, masks, blend modes and drop shadows. You can still change the masks and adjustments of a picture in the photo editor.
- **Left out on a page:** inner shadows, inner glows, bevels, satin, patterns laid over a layer, masks on words and shapes, a second shadow, and outlines or gradients laid over a picture.
- **Changed:** smart objects become pictures. Bent, leaning or upright words are set straight. Words with several fonts keep the main one. Blend modes that Rune does not have become the closest one. CMYK and Lab become RGB. A page shows 8 bits a channel, the photo editor has all 16.
- **In the photo editor:** smart objects, words, shadow, glow and outline stay, one of each effect to a layer.
- **Size:** up to 100 million pixels a page.

### PDF and Illustrator

Choose the pages, then how they come in. **Editable** gives words, shapes and pictures to work with. **Pictures** keeps the exact look, with words that can be searched.

- **Kept as objects:** words, shapes, pictures, gradients, cut-outs, transparency, and spot colours as they look on the screen.
- **Left out:** scripts, links, form actions, attached files and hidden layers. Form fields and comments stay as they are drawn.
- **Changed:** each line or paragraph is a text of its own. Colour meshes and parts that fade out, such as soft shadows, become pictures. Patterns on words and outlines get one colour. Upright words are set from left to right. CMYK becomes RGB.
- **Pictures that cannot be read:** a picture that is damaged or packed in a way Rune cannot read is missing, and the report says so.
- **Illustrator:** save the file with a PDF inside (**Create PDF Compatible File**). Others cannot be opened.
- **Password:** Rune asks for it and does not keep it.
- **Size:** up to 300 MB.

## Pictures

Press `I`, drag a picture file onto the canvas, or paste one. You can also use **Assets**, then **Images**. Rune accepts PNG, JPEG, GIF, WebP and AVIF pictures.

Select a picture to change it in the inspector:

- **Crop**, with ratios and straighten. **Uncrop** brings the whole picture back. Files you export do not hold the part you cut off, nor the place, date and camera noted in a photo. The photographer's copyright line can stay. A `.rune` file keeps everything. A picture that only runs past the edge of its frame can still be whole in the file: to really take something out, crop it or paint it out.
- Flip it or turn it right.
- **Looks**: ready-made styles, with a strength slider.
- **Light and colour**, such as brightness, warmth and two colours.
- **Cut to shape**: show the picture inside a shape.
- **Remove background** and **Remove a colour**. These work by colour, so plain backgrounds work best.
- **Focal point**: the part that stays in view when the picture is trimmed to fit.
- The menu for the picture has **Replace…**, **Reduce file size…** and **Reset**.

**Hold to see the original** shows the picture before your changes.

### A film on a page

Drop an MP4 or WebM file onto a web page. It is placed as a picture, and in the exported website the film plays there. PDF, images, slides and mail show the picture.

In the inspector, under **Film**:

- **By itself** or **When pressed**. A film that starts by itself has no sound: browsers do not allow it. Turn on **Pause button** if it runs longer than a few seconds, so that people can stop it.
- **Repeat**.
- **Use this moment as the picture**: stop the player where you like it.

People who asked their device for less motion see the picture of a film that would start by itself. The place and the device noted in an MP4 are taken out of the website; notes in a WebM file stay. A film for a website can have up to 200 MB.

A film in another format goes into a composition first (see Video), and out of it as MP4.

On web pages, also give each picture **Alt text**: a short description for people who cannot see it. Or mark it **Decorative**.

In **Assets**, **Where used** shows every place a picture is used, and can replace it everywhere.

## Photo editor

Double-click a picture on the canvas, or select it and choose **Edit photo**. In the **Photo editing** workspace, a photo you choose opens here by itself and keeps its full size, up to 100 megapixels. Pictures added elsewhere are made smaller if a side is longer than 4096 pixels.

Tools are on the left. The settings of the tool, the layers and a histogram are on the right.

- **Select** by rectangle, ellipse, lasso, magic wand, colour or subject. While something is selected, tools change only that part.
- **Repair** with the healing brush, spot heal, clone stamp and red eye.
- **Paint** with the brush, eraser, gradient and bucket.
- **Adjust** adds levels, curves, colour balance and more as layers. You can change or remove them at any time.
- **Filter** adds blur, sharpening, noise reduction and more, which also stay editable.
- **Crop** and **Transform** change the shape of the picture, with straighten and perspective.

Choose **Done** to put the picture back in your design. The layers are kept, so you can go on later. A large photo can take some time to finish. The cross closes the editor without saving.

The original is always kept. You can go back to it from the **Picture** menu, which also opens and saves layered Photoshop files (`.psd`). Rune tells you if it had to simplify something.

## Vectors

A vector drawing is made of lines and curves. It stays sharp at any size.

Press `P` to start a drawing. Or double-click a shape or icon, or choose **Edit shape**. You can import an SVG file with **Assets**, then **SVG**. The SVG file must be 1 MB or smaller.

The drawing editor has its own tools and keys.

| Tool | Key |
|---|---|
| Select | `V` |
| Edit points | `A` |
| Pen | `P` |
| Pencil | `B` |
| Cut | `C` |
| Rectangle | `R` |
| Ellipse | `O` |
| Polygon | `Y` |
| Star | `T` |
| Line | `L` |
| Arrow | `W` |
| Pan | `H` |

- With the pen, click to add points and drag to make curves. Press `Enter` to finish.
- Drag an edge to bend it. Double-click an edge to add a point.
- Combine shapes with **Union**, **Subtract**, **Intersect**, **Exclude** or **Divide**.
- The side panel sets size, position, fill, line, repeats and colours.
- **Keyboard shortcuts** in the editor lists its keys.
- Press **Done** to go back to your design.

## Motion

There are two kinds of motion.

### Motion on a page

Select something. In the inspector, open **Motion**. Choose how it appears, how it reacts and how long it takes. **Preview motion** plays it on the canvas. **In the whole project** sets all motion to **Off**, **Subtle** or **Expressive**.

### Compositions

A composition is a moving design with a timeline, for titles, animations and videos. In the left panel, press **New composition**. Set the name, size, frame rate and length, then **Create**.

The composition screen has a stage (the picture), a timeline (time runs left to right) and an inspector.

- Press **Add** to add text, shapes, pictures, drawings, footage, sound, particles, smoke and fire, other compositions, pages, adjustment layers and controllers.
- A keyframe stores a value at one moment. Rune moves smoothly between keyframes. Press the **Animate** button beside a value to start.
- **Curve editor** changes how fast a change happens.
- The inspector also has effects, masks, motion blur and text animators. **Presets** saves and reuses setups.
- A layer can have a blend mode, a track matte and a parent.
- Press `Space` to play or stop.

To get a video out, use **Export** above the stage.

## Video

Video work uses compositions. Make a new composition, then **Add**, **Footage…** or **Sound…**. Rune accepts MP4, MOV, WebM and MKV video, and common sound files such as MP3, WAV, M4A, OGG and FLAC. Whether a file plays also depends on how it was encoded.

- Move a layer on the timeline with the mouse, or trim its ends.
- Cut a layer in two at the current time with `Ctrl+Shift+D`.
- In the inspector you can set **Speed**, **Loop**, **Fade in**, **Fade out** and **Mute**. **Balance** moves a sound to the left or right, and can change over time like the volume.

## 3D

In a composition, press **Add**, then **3D text**, **3D shape**, **3D logo…** or **3D model…**. This makes a 3D layer. A 3D layer holds objects: solid text and shapes, planes, logos from SVG files, and models in GLB format.

- The object list adds objects, lights and cameras, and groups them.
- Use the **Move**, **Rotate** and **Scale** buttons on the stage, or the keys `W`, `E` and `Y`.
- Hold `Alt` and drag to look around freely. **Set camera to view** keeps that view.
- The inspector sets depth, bevel (rounded edges), materials, copies and shadows.
- **Environment** sets the surrounding light, background, floor and haze. You can import an HDRI light file (`.hdr` or `.exr`).

3D needs more from your computer. **Settings**, **Effects**, **Reduced** can help.

## Create panel

**Create** in the top bar makes artwork by rule: patterns, shapes, decoration, scenes, logo marks and textures. No AI is used, and it works offline.

1. Choose a kind on the left.
2. Choose one of the **Variations**, or change the settings on the right.
3. Set the colours yourself, or take them from the project or from a picture. **Readable pairs** lists colours that can be read on each other.
4. Choose a size, and place the artwork in your design.

The artwork remembers how it was made. Select it and choose **Edit in Create** to change it again. Textures are pictures; the other kinds are shapes you can edit.

## Stock search

**Find** in the top bar holds ready-made material: illustrations, icons, textures, gradients, shapes, sounds, colour looks and 3D light. It is built in and works offline.

Type a word to search. **Search online** also asks free collections on the internet, and sends them only the words you typed: Wikimedia Commons, The Met, Iconify and Fontsource. The Windows app also asks Poly Haven, and tells it that the request comes from Rune.

Each online result shows its licence. Rune keeps the licence, the author and the source with everything you use. **Copy credits** copies a list of them for the whole project. Check the licence before you use something in paid work.

## Design system

The design system keeps your colours, fonts and sizes in one place. Change one here and everything that uses it changes too.

Press **Design system** at the bottom of the left panel.

- **Colours**, with contrast checks that tell you if text can be read.
- **Typography**: fonts and text styles. You can use Google Fonts, system fonts or your own font files (WOFF2, WOFF, TTF or OTF). A variable font has sliders for its axes, such as an exact weight, width or softness: select a text and open "More type settings" under Typography. Websites, SVG and print keep them.
- **Scales**: spacing, corner radius, shadows, easing and timing.
- **Presets**: ready-made palettes, type pairings and scales. You can also make a palette from one brand colour.
- **Brand kits**: save your design system and use it in another project. **Apply** shows what will change first.
- **Styles**: restyle one frame or all of them. You can switch this off in **Settings**.

## Components

A component is a part you make once and use many times. Change the main one, and the copies change too.

1. Select something on the canvas.
2. Right-click and choose **Create component**.
3. Open **Components** in the left panel and choose **Insert instance** to add a copy.

A copy is called an instance. You can change its words, links and pictures, and show or hide parts. **Edit component** changes the main one. **Detach instance** turns a copy back into ordinary parts.

A component can keep a place open for elements of your own:

1. Open the main one with **Edit component** and select the frame that should stay open.
2. Under **Component**, choose **Add property**, then **Slot for elements**.
3. Select a copy. Press the plus beside the name of the slot to add an element, or drag one into it.

A copy that puts nothing there shows what the component has in that place. **Reset** brings it back.

## Prototype

A prototype lets you click through your design like a real app or website.

1. Select a button or link.
2. In the inspector, set **Leads to** and choose a screen by its name. **Address…** is for a link to the outside. On a website the field is called **Link address**, and pages are in the list shown.
3. Or, in the all pages view, switch on **Prototype links** below the canvas. Then drag the round handle from the button to another frame.
4. Press **Preview**. Click your links. Use **Previous screen** and **Restart**. Press `Esc` to close.

Under **Interactions** in the inspector you can also choose:

- **On hover**: what happens when the pointer reaches the element. On a touch screen a tap does it.
- **Transition**, on **Go to page** and **Open**: slide, push or dissolve. Going back plays it the other way round.
- **Stay while scrolling**: the element keeps its place while the screen scrolls, like a bar at the bottom.

With nothing selected, the inspector shows the page. **Starting screen** makes the preview and the published site begin there. **After a delay** leads on by itself. To preview another page, choose **View**, then **Preview this screen**.

In the preview, **Device** shows every screen at the size of a phone, tablet or computer. What is longer scrolls. If your system asks for less movement, screens change at once.

## Languages

One design can speak several languages. Choose **Edit**, then **Languages**.

1. Set the **Language of the design**. Browsers, screen readers and hyphenation follow it.
2. Under **Add a language**, choose another one. The list shows every text that is still to do.
3. Write the translation beside each text. Numbers in brackets such as `<1>now</1>` keep a word bold or linked.

For a translator, press **Save for translator**: CSV opens in spreadsheets, XLIFF in translation programs. **Read file** puts the finished file back. A text you change later is marked **Out of date** until you translate it again or press **Still right**.

The button with the language below the canvas switches what you see. What you type there goes into that language; colours, sizes and places are the same for all. Pages in Arabic, Hebrew and other languages written from the right run from right to left.

While you write on the canvas, words that are not known are underlined. Right-click one for suggestions. Your browser does the checking: Firefox follows the language of the design; Chrome and Edge use the languages chosen in their own settings, so add the language there. Rune sends your words nowhere for this. Some browsers have an "enhanced" spelling check that you can switch on in their settings; it sends what you type to the maker of the browser, and Rune cannot see or stop that. To switch off the check in Rune, use **Settings**, **Check spelling**.

**Add links for visitors** puts a link to each language on the open page of a website. A link you write yourself, such as `/de/about`, does the same.

For days and amounts, add a field from **Text flow**: `{{date: 2027-03-14}}`, `{{number: 1200.5}}` or `{{price: 1200 EUR}}`. Each language writes it in its own way. A language can have its own currency; Rune does not convert the amount.

A website is exported and published with all its languages. For other formats, tick the languages in **Export**; each gets its own folder.

Text in films is not translated yet.

## Checks and history

### Quality

The **Quality** button (a shield) checks your design: for example, weak contrast, small text, small buttons, missing picture descriptions, broken links and screens without a way out. **Licences** lists files whose licence is unknown, has ended or ends soon. Choose a problem to see where it is. Some have a **Fix** button. Checks run on your computer. You can switch them off in **Settings**.

### History

The **History** button keeps earlier versions. Rune keeps one when a project opens, and about every ten minutes while you work. Type a name and press **Keep** to keep a version for good. You can restore everything, one page, or bring back one deleted element.

If the project is in the cloud, choose **Cloud** at the top of the panel. There you see the versions of everyone who works on it. Restoring one makes it the newest version; what was there before is kept as **Before restoring**.

## Work in a team

Everyone needs an account on the same Rune server and has to be a member of the same organisation. Whoever starts makes the organisation and a workspace in it, and sends the others an invitation from **Team**. See [Business hub](#business-hub).

**Share a project.** Open it and press **Share** at the top, or choose **Share with your team…** in the **File** menu. Pick the workspace and press **Share**. Everyone who can see that workspace now finds the project. It stops being yours alone, and can't be moved back.

**Send a link.** Press **Share** again. **Copy link** leads a colleague straight into the project, on request to the page you are on. The link opens nothing for people who may not see the project. For clients, use a review instead.

**Find what others share.** On the start page, choose your organisation in the list on the left; on a small window it is in the **…** menu. The list says when each project was changed and by whom.

**Work at the same time.** What the others change appears by itself, and you see what they have selected.

**Talk about the design.** Press **Comments**, or right-click an element and choose **Comment on this…** With one element selected the comment belongs to that element, otherwise to the page. Type `@` and pick a name to call a colleague; `Ctrl+Enter` sends. A mark on the canvas shows where something is open. Press **Answer** to reply and **Done** when it is settled. An answer opens it again. Clients and guests never see these comments.

**Hear about it.** The bell on the start page and in the editor counts what is new. Press a notice to go to the comment. In your account you choose which notices arrive, in the app and by email.

**Go back.** Under **History**, **Cloud**, each version says whose work it is. Look at it beside the design of today, and bring all or part of it back.

## Business hub

The business hub is for client work. Open it with **Organisations** in the **…** menu on the start page. You need to sign in.

On Windows, choose **On this computer** on the start page, then **Open**. Rune then runs a private workspace on your computer, with no password and no outside server. Clients on other computers cannot reach it. To work with others, connect to a Rune server.

An organisation has these areas. Which ones you see depends on your role.

| Area | What it is for |
|---|---|
| Home | What needs attention, and recent work |
| Production | Requests and jobs |
| Reviews | Approvals and comments |
| Deliveries | Sending final files |
| Projects | Shared projects, in workspaces |
| Resources | The shared library |
| Clients | Client records |
| Team | People, invitations and teams |
| Integrations | Extensions and links to other services |
| Settings | The organisation itself |

The roles are **Owner**, **Admin**, **Manager**, **Creator**, **Viewer** and **Guest**. A guest sees only what is shared with them.

Press `Ctrl+K` in the business hub to search. The bell shows notifications.

## Production desk

**Production** holds the work to be done.

- **Requests**: someone asks for work. A request can have a brief (what is wanted and why) and attached files. It can be accepted or declined.
- **Queue**: the list of jobs, with priority, due date and who is doing it.
- **Board**: the same jobs as cards in columns.
- **Workload**: who has how much to do.
- **Recurring**: jobs that repeat every day, week or month.

A job has a checklist, a team discussion, a linked project, reviews and deliveries. People without staff access see only **Requests**.

## Library

**Resources** is the shared library for pictures, vectors, fonts and documents. You can sort files into folders and collections, and add a description, tags and licence. It shows which projects use a file.

In the editor, when you are signed in, **Assets** also has **From library**.

## Review and client links

A review asks people to approve a design, and collects comments.

1. Put the project in an organisation workspace: **Share** in the editor.
2. In the editor, press **Request review**. You must be signed in to see it.
3. Choose who reviews. For clients, type one per line, such as `Name <email>`.
4. Choose whether every reviewer must approve, or one is enough. You can set a date to answer by and how long links work.

Reviewers can pin a comment on a spot in the design, reply, and choose **Approve** or **Request changes**.

A client does not need an account. They open a secure link. You can add a passcode and an end date to a link, and **Revoke** it later. Links need a Rune server that the client can reach.

## Deliveries

A delivery is a set of final files sent to someone.

1. In **Deliveries**, press **New delivery**.
2. Add files. Rune makes them from a project in any format of the export window, or you take them from your computer. Rune leaves out where and with what device your photos and films were taken, unless you keep that.
3. Press **Mark ready**, then **Send…**.

If a file is not approved, or a licence in it is unknown or has ended, Rune asks why you are sending it anyway. A sent delivery cannot be changed. The recipient can download the files and confirm receipt. The delivery keeps a record of when it was sent and downloaded.

## Extensions

Extensions add features made with the Rune extension kit. An admin of an organisation adds them in **Integrations**, **Extensions**. Before installing, Rune lists what the extension will be able to do. Nothing is installed until you accept. You can turn an extension off or remove it.

Admins also find **Connections** (such as Slack, Microsoft Teams, Discord and single sign-on), **API keys** and **Webhooks** there.

## Settings and accessibility

Open **Settings** from the **…** menu on the start page.

- **Effects**: **Automatic**, **Full** or **Reduced**.
- **Quality checks**, **Generate** and **Styles**: switch each on or off.
- On Windows: **Check for updates**, and **Check when Rune starts**.

To help you see and use Rune:

- Light and dark themes. Rune follows your system until you choose.
- You can use the keyboard. `Tab` moves between controls. In the editor, `Ctrl+K` finds actions by name.
- Press `Enter` on a frame name to zoom to it, or `F2` to rename it.
- On touch screens, controls are larger.
- If your system asks for reduced motion, motion previews stay still.
- **Compact** and **Comfortable** change the space in the side panels.

Press `?` in the editor to see the shortcuts.

## Offline and backup

Your projects are saved on your computer, in the Windows app or in your browser. No internet or AI service is needed to design.

The built web version works offline after one visit. The copy you run with `pnpm dev` does not make an offline copy. The Windows app works offline. Fonts from Google need the internet the first time.

### Backing up

A `.rune` file holds a whole project.

- In the editor, press **Export .rune** (the down arrow button) in the top bar.
- To bring it back, on the start page choose **…**, then **Import .rune**.

Keep these files somewhere safe, such as another drive. A browser can delete its stored data. If Rune warns "This browser may delete your projects.", press **Keep them**.

In one `.rune` file, each picture or font can be up to 50 MB, and the design itself up to 64 MB.

On Windows, projects are in `%LOCALAPPDATA%\dev.rune.desktop`. Close Rune before you copy that folder.

### Cloud copies

If you sign in to a server, you can **Upload** a project and Rune keeps it in step. If it changed in two places, Rune asks what to keep: the cloud version, both, or your changes discarded.

To delete a cloud project, open its **…** menu on the start page and choose **Delete**. If a copy is also on this device, tick **Delete the cloud copy too**. A published site goes offline with it. You can bring the cloud copy back from **Recently deleted** in your account, or in the organisation it belongs to.

## Exporting

Open **Export** in the editor's top bar. The formats that suit your kind of work come first, under **Suggested**; the rest are grouped by what they are for, and you can search them. Only the settings that the chosen format really uses are shown.

- **Frames** or **Pages**: tick the ones you want, or write a range such as `1-3, 5`.
- **Check size** makes the files without saving them and shows how large they are.
- **Export file** saves. Several files arrive as one ZIP. **Cancel export** stops a long one.
- **Also export as** adds further formats to the same ZIP.
- **Advanced** sets the screen width that web pages are laid out for, and how files are named. You can use `{project}`, `{page}`, `{n}`, `{scale}`, `{width}`, `{height}`, `{format}` and `{date}`; a `/` makes a folder.
- **Save settings** keeps your choices under a name, as a button at the top of the dialog.

### Which format to use

| Format | Use it when |
|---|---|
| PNG | you want a sharp picture, or one with see-through parts |
| JPEG | you want a small file of a photo |
| WebP | the picture goes on a website and should be small |
| AVIF | you want it smaller still; offered only where your browser can write it |
| PDF | someone should read or print the pages as they look on screen |
| Website | you want to put the site online: HTML, CSS and fonts in one ZIP |
| Email HTML | the design goes into an email program |
| SVG | a logo or drawing should stay sharp at any size (frames only) |
| Icon set | you need a favicon and app icons from one frame |
| Print PDF | a printing firm will print it |
| TIFF | a printer or archive asks for a picture without loss |
| PowerPoint | someone needs to change the words in PowerPoint |
| Contact sheet | you want every page at a glance on one picture |
| React project | a developer will build on it |
| Design tokens | a developer needs your colours and sizes (CSS, SCSS, Tailwind, JSON) |
| Sprite sheet | a game or app needs many small pictures in one file, with their positions |
| BMP | an old Windows program asks for it |
| Rune project | you want to keep everything and edit it again |

There is no EPS. EPS cannot describe see-through colours, so shadows would print wrongly. Printers accept PDF and drawing programs accept SVG.

### Picture settings

Choose sizes of 1x, 2x or 3x, or type a width or height. Depending on the format you can set the quality, the background (as designed, see-through or a colour), dots per inch, colour depth and interlacing (PNG), colour detail and progressive loading (JPEG), and the colour mode (TIFF).

### Printing

Choose **Print PDF**.

- **Pixels per inch** decides how large the page is on paper; the size is shown in millimetres, centimetres, inches or points.
- **Bleed** is extra picture beyond the cut, so that no white edge shows. 3 mm is usual. Shapes and pictures that touch the edge are stretched into it.
- **Crop marks** and **Registration marks** help the printer cut and line up. **Slug** is room around the page for a note.
- **Layout**: one page a sheet, facing pages, several on a sheet (cards), or a folded booklet.
- **Inks**: screen colours, or four inks (CMYK). With four inks you can set the most ink, let black text overprint and add colour bars. If your printer gives you an ICC profile, load it; without one Rune uses a simple conversion, so ask for a printed proof when colour matters.

Rune does not claim PDF/X conformance. Ask your printer whether an ordinary PDF with bleed is enough.

**Before you send it** lists what could go wrong: pictures too small for their size, missing bleed, text close to the cut, very thin lines, screen effects, too much ink, missing fonts, faint text and links that lead nowhere. Press a finding to go to the elements. Some have a button that puts them right; **Undo** reverses it.

### PowerPoint and email

In **PowerPoint** each frame is a slide. Text and plain shapes stay editable; what PowerPoint cannot draw arrives as a picture. The computer that opens the file uses its own fonts.

**Email HTML** is built from tables, which mail programs understand. Pictures come in an `images` folder: put them on a web server and use those addresses before you send. Send yourself a test first.

### Exporting a composition

In a composition, press **Export** above the stage and choose **Export as**:

| Choice | What you get |
|---|---|
| Video | MP4 or WebM. The list shows what your computer can encode. Set the quality or your own bitrate. Video has no see-through. |
| Animated picture | GIF, animated PNG or animated WebP, for short loops without sound. GIF has at most 256 colours. |
| Still frame | the frame at the playhead as PNG, JPEG or WebP |
| Picture sequence | every frame as a numbered picture in a ZIP |
| Sound | a WAV file at 44.1, 48 or 96 kHz, 16, 24 or 32-bit |
| Lottie | a small animation file for websites and apps |

You can also set the size, the frames a second and the part of the time to export.

Lottie holds shapes, pictures, masks, mattes and their motion. Text, video, sound, 3D, particles and effects cannot go into it: the dialog lists what is missing before you save.

## Shortcuts

On a Mac, use `Cmd` where this says `Ctrl`.

Tools and commands can have other keys. Press `?`, click the keys of a command and press the new ones. If they belong to something else, Rune says so first; that command is then without keys. `Delete` leaves a command without keys, and "Usual keys" brings everything back. Your keys are kept on this device. Undo, copying, saving, moving and zooming always keep theirs.

### Editing

| Keys | Action |
|---|---|
| `Ctrl+K` or `Ctrl+/` | Commands |
| `Ctrl+F` | Find and replace |
| `Ctrl+S` | Save now |
| `Ctrl+Shift+S` | Save a `.rune` copy |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` or `Ctrl+Y` | Redo |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+V` | Copy, cut, paste |
| `Ctrl+Shift+V` | Paste in place |
| `Ctrl+D` | Duplicate |
| `Ctrl+Alt+C`, `Ctrl+Alt+V` | Copy style, paste style |
| `Ctrl+G` | Group |
| `Ctrl+Shift+G` | Ungroup |
| `Shift+A` | Auto layout |
| `Shift+H`, `Shift+V` | Flip across, flip down |
| `]`, `[` | To front, to back |
| `Ctrl+]`, `Ctrl+[` | Forward one, backward one |
| `Alt+Up`, `Alt+Down` | Move earlier or later among its neighbours |
| `Ctrl+Shift+H` | Hide or show |
| `Ctrl+Shift+L` | Lock or unlock |
| `Delete` or `Backspace` | Delete |

### Selecting and viewing

| Keys | Action |
|---|---|
| `Ctrl+A` | Select all |
| `Enter` | Go inside, or edit words |
| `Shift+Enter` or `Esc` | Go out to the parent |
| `Tab`, `Shift+Tab` | Next, previous |
| Arrow keys | Nudge by 1. With `Shift`, by 10 |
| `Space` and drag | Move the view |
| `Ctrl` and mouse wheel | Zoom |
| `Ctrl+=`, `Ctrl+-` | Zoom in, zoom out |
| `Ctrl+0` | Zoom to fit |
| `Ctrl+1` | Zoom to 100% |
| `Shift+1`, `Shift+2` | See all frames, see the selected frame |
| `N`, `Shift+N` | Next, previous frame |
| `Shift+G` | Layout grid |
| `Alt` held | Measure distances |
| `Ctrl+\` | Side panels |
| `?` | Shortcuts |

`Shift+1`, `Shift+2` and `N` work when all pages are shown.

### Compositions

| Keys | Action |
|---|---|
| `Space` | Play or stop |
| `Home`, `End` | Start, end |
| `PageUp`, `PageDown` | One frame back, forward. With `Shift`, ten |
| `J`, `K` | Previous, next keyframe |
| `I`, `O` | Go to the start, end of the layer |
| `P`, `S`, `R`, `T`, `A` | Show position, scale, rotation, opacity, anchor |
| `U` | Show animated values |
| `[`, `]` | Move the layer to start or end at the current time |
| `Alt+[`, `Alt+]` | Trim the start or end to the current time |
| `Ctrl+D` | Duplicate |
| `Ctrl+Shift+D` | Split |
| `Ctrl+]`, `Ctrl+[` | Layer up, down |
| `F9` | Easy ease |
| `Shift+F9` | Ease in |
| `B`, `N` | Set the start, end of the work area |
| `Shift+F3` | Curve editor |
| `=`, `-`, `0` | Zoom timeline in, out, fit |
| `W`, `E`, `Y` | Move, rotate, scale |
| `Ctrl+A` | Select all |
| `Ctrl+C`, `Ctrl+V` | Copy, paste |
| `Delete` | Delete |
| `Esc` | Deselect |
| `Ctrl+Z`, `Ctrl+Shift+Z` | Undo, redo |
| Arrow keys | Nudge by 1. With `Shift`, by 10 |

## Troubleshooting

**Windows says it protected my PC.** The installer is not signed yet. If the file came from the Releases page, choose **More info**, then **Run anyway**.

**A letter key does nothing.** You may be typing in a box. Click on the canvas first. Drawings and compositions have their own keys.

**I cannot move or change something.** It may be locked. Press `Ctrl+Shift+L`, or right-click and choose **Unlock**.

**Something has disappeared.** It may be hidden, or deleted. Look in **Layers**. Press `Ctrl+Z`, or use **History**.

**I am lost on the canvas.** Press `Ctrl+0`.

**The save mark shows "Save failed".** Press **Retry**. If your storage is full, press **Download** to keep a `.rune` file.

**A project is damaged.** The Windows app opens it from its last good copy.

**Request review says it is not ready.** Put the project in an organisation workspace first, and wait for the latest changes to sync.

**Offline or cloud projects are hidden.** Check your internet connection and that your server is running. Projects on your computer still work.

**Something else went wrong.** On the start page, choose **…**, then **Error log**. **Save as file** to share it. The log is not sent anywhere by itself. You can report a fault on the [issues page](https://github.com/AbdullahXS/project-rune/issues).

## Glossary

| Word | Meaning |
|---|---|
| Artboard or frame | One screen, poster or slide on the canvas |
| Asset | A file in your project, such as a picture or font |
| Auto layout | Rune places the items in a row or column and keeps the spacing |
| Brand kit | A saved set of colours and fonts |
| Canvas | The area where you design |
| Component | A part you make once and use many times |
| Composition | A moving design with a timeline |
| Contrast | How different two colours are. Low contrast is hard to read |
| Element or layer | One thing in your design |
| Export | Make files that other programs can use |
| Fill | The colour or picture inside a shape |
| Inspector | The right panel with settings |
| Instance | A copy of a component |
| Keyframe | A value stored at one moment in time |
| Opacity | How solid something is |
| Prototype | A design you can click through |
| Stroke | The line around a shape |
| Template | A ready-made start |
| Token | A named colour, font or size in the design system |
| Vector | A drawing made of lines and curves that stays sharp |
| Viewport | The screen width you are looking at |
