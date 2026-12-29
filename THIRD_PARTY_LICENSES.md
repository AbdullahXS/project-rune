# Third-party licences

The Windows app also brings PostgreSQL, Python, fonts and Rust packages. Their licences are in the app's folder: `service/licences`, `service/python`, `service/site` and `fonts`. Those of the interface are in `licenses.md` of the built studio.

## AI models

Rune comes with no model. The optional ones are listed with maker, licence and page in `packages/local-ai/src/models.ts`; `scripts/models/fetch.mjs` puts the licence texts beside the files as `model-licences.txt`. ONNX Runtime Web, which runs them, is MIT (Microsoft).

## Lucide icons (via lucide-static)

Icon path data in `packages/graphics/src/icons.data.ts` is generated from Lucide (https://lucide.dev).

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## Phosphor Icons

The solid and two-tone icons in `packages/graphics/src/icons.solid.data.ts` are generated from Phosphor Icons (@phosphor-icons/core 2.1.1, https://phosphoricons.com).

```
MIT License

Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## three.js

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Mediabunny

Reads and writes video and sound files in `packages/render`. Used unchanged, under the Mozilla Public License 2.0: https://www.mozilla.org/MPL/2.0/. Its source code: https://github.com/Vanilagy/mediabunny.

## fflate

```
MIT License

Copyright (c) 2026 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## clipper2-ts

```
Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.

```

## bidi-js

The Unicode Bidirectional Algorithm, in `packages/graphics` (with `require-from-string`, MIT, Vsevolod Strukchinsky): needed where right-to-left text is placed piece by piece, which the browser cannot be asked for.

```
MIT License

Copyright (c) 2021 Jason Johnston

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## fontkit

```
MIT License

Copyright (c) 2014-present Devon Govett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## dcraw (tables and file formats)

`packages/raw` was written for Rune, but the colour matrices in `src/cameras.data.ts` (Adobe's, as
collected there), the Huffman trees and layouts of several makers' files and the X-Trans method of
Frank Markesteijn follow dcraw 9.28 by Dave Coffin (https://www.dechifro.org/dcraw/). Its notice:

    dcraw.c -- Dave Coffin's raw photo decoder
    Copyright 1997-2018 by Dave Coffin, dcoffin a cybercom o net

    This is a command-line ANSI C program to convert raw photos from
    any digital camera on any computer running any operating system.

    No license is required to download and use dcraw.c.  However,
    to lawfully redistribute dcraw, you must either (a) offer, at
    no extra charge, full source code* for all executable files
    containing RESTRICTED functions, (b) distribute this code under
    the GPL Version 2 or later, (c) remove all RESTRICTED functions,
    re-implement them, or copy them from an earlier, unrestricted
    Revision of dcraw.c, or (d) purchase a license from the author.

    The functions that process Foveon images have been RESTRICTED
    since Revision 1.237.  All other code remains free for all uses.

Nothing of the Foveon functions was used.

## Hyphenation patterns

The files in `packages/compiler/src/editorial/patterns` come unchanged from https://github.com/hyphenation/tex-hyphen. Each one begins with its full copyright notice and licence, which stay in the built app because the files are used as they are.

| File | Copyright | Licence |
|---|---|---|
| `hyph-en-us.tex` | 1990, 2004, 2005 Gerard D.C. Kuiken | Copying permitted with the notice kept |
| `hyph-en-gb.tex` | 1992, 1996, 2005, 2016 Dominik Wujastyk, Graham Toal | MIT |
| `hyph-de-1996.tex` | 2013-2024 Stephan Hennig, Werner Lemberg, Günter Milde, Sander van Geloven, Georg Pfeiffer, Gisbert W. Selke, Tobias Wendorf, Keno Wehr | MIT |
| `hyph-fr.tex` | 1994-2002 Daniel Flipo, Bernard Gaulle, 2016 Arthur Reutenauer | MIT |
| `hyph-es.tex` | 1993, 1997, 2001-2019 Javier Bezos, CervanTeX | MIT |
| `hyph-it.tex` | 2008-2011 Claudio Beccari | MIT (chosen from LPPL or MIT) |
| `hyph-nl.tex` | 1996 Piet Tutelaers | MIT |
| `hyph-pt.tex` | 1987, 1994, 1996, 2015 Pedro J. de Rezende, 1996, 2015 J. Joao Dias Almeida, 2024 Leonardo Araujo and Aline Benevides | BSD-3-Clause |
| `hyph-pl.tex` | 1987-1995 Hanna Kołodziejska, Bogusław Jackowski, Marek Ryćko | MIT |

## Noto Sans Arabic and Hebrew

Used only by the tests of `packages/print` (`@fontsource/noto-sans-arabic`, `@fontsource/noto-sans-hebrew`), not shipped. SIL Open Font License 1.1.

## Pictures in the templates

In `apps/studio/public/pictures`, made smaller; each one carries the same record in the project it is used in.

<!-- pictures -->
| Picture | By | Licence | Source |
|---|---|---|---|
| Cup of tea (`tea.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-03-24_(Unsplash).jpg> |
| Conifers from above (`forest.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Aerial_view_of_pine_woods_(Unsplash).jpg> |
| Basket of apples (`apples.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-08-15_(Unsplash).jpg> |
| Lilac in a jug (`lilac.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-07-14_(Unsplash).jpg> |
| Orange rose (`rose.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-06-09_(Unsplash).jpg> |
| Succulents from above (`succulents.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-03-28_(Unsplash).jpg> |
| Cactus on pink (`cactus.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-03-31_(Unsplash).jpg> |
| Clay pots on shelves (`pots.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-09-21_(Unsplash).jpg> |
| Stoneware mug (`mug.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2017-05-18_(Unsplash).jpg> |
| White lily (`lily.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2017-02-03_(Unsplash).jpg> |
| Orange parasols (`parasols.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Cocoa_Beach,_United_States_(Unsplash_3bh3elC0D7M).jpg> |
| Tree in fog (`coast.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Foggy_Beach_(Unsplash).jpg> |
| Eucalyptus (`eucalyptus.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Eucalyptus_photo_(Unsplash).jpg> |
| Lemon cake (`cake.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Lemon_and_lavender_Bread_(Unsplash).jpg> |
| Empty road (`road.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Iceland_(Unsplash_5goafrTSY94).jpg> |
| Curved beach (`bay.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Scilly_Isles_(NE-bound),_United_Kingdom_(Unsplash).jpg> |
| Mug and jug (`jug.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Time_for_a_cuppa_(Unsplash).jpg> |
| Daisy on black (`daisy.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:White_gerbera_on_black_(Unsplash).jpg> |
| Agave (`agave.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Succulent_(Unsplash).jpg> |
| Jetty on a lake (`jetty.webp`) | Aaron Burden | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Aaron_Burden_2015-08-08_(Unsplash).jpg> |
| Pen and notebook (`notebook.webp`) | Aaron Burden | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Aaron_Burden_2016-08-13_(Unsplash_xG8IQMqMITM).jpg> |
| Surf from above (`surf.webp`) | Aaron Burden | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Gulf_Breeze,_United_States_(Unsplash).jpg> |
| Kayak at sunrise (`kayak.webp`) | Aaron Burden | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Yellow_kayak_lake_(Unsplash).jpg> |
| Snowy mountains (`peaks.webp`) | Scott Webb | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Peaceful_mountain_town_(Unsplash).jpg> |
| Kale from above (`kale.webp`) | Scott Webb | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Royal_Botanical_Gardens,_Burlington,_Canada_(Unsplash_4yNeDDMcJJM).jpg> |
| Pineapple (`pineapple.webp`) | Pineapple Supply Co. | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Scott_Webb_Photography,_London,_Canada_(Unsplash_GygMSKhyjLw).jpg> |
| Small pumpkins on black (`pumpkins.webp`) | Scott Webb | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Scott_Webb_Photography_pumpkin_(Unsplash).jpg> |
| Palm fronds (`palms.webp`) | Scott Webb | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Royal_Botanical_Gardens,_Burlington,_Canada_(Unsplash_9vWcVqVJZFo).jpg> |
| Bicycle by a pink house (`bicycle.webp`) | Chris Barbalis | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Chris_Barbalis_2016-09-12_(Unsplash).jpg> |
| Shutters on an orange wall (`shutters.webp`) | Chris Barbalis | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annecy,_France_(Unsplash).jpg> |
| Mountain ridges at dawn (`ridges.webp`) | Chris Barbalis | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Piani_dei_Resinelli,_Provincia_di_Lecco,_Italy_(Unsplash).jpg> |
| Ripples in sand (`dunes.webp`) | Chris Barbalis | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Province_of_Ravenna,_Italy_(Unsplash_uZAuwQJJ-4s).jpg> |
| Red balloon (`balloon.webp`) | Aaron Burden | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Red_and_orange_hot_air_balloon_(Unsplash).jpg> |
| Campfire (`fire.webp`) | Noah Silliman | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Campfire_(Unsplash).jpg> |
| Watermelon on a striped towel (`melon.webp`) | Scott Webb | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Beach_Picnic_(Unsplash).jpg> |
| Green shutters on pink (`pinkwall.webp`) | Chris Barbalis | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Chris_Barbalis_2017-03-14_(Unsplash).jpg> |
| Tropical leaves on black (`tropics.webp`) | Scott Webb | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Royal_Botanical_Gardens,_Burlington,_Canada_(Unsplash_zfBjeJR8yRk).jpg> |
| Red maple leaves (`leaves.webp`) | Annie Spratt | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Annie_Spratt_2016-10-14_(Unsplash).jpg> |
| Stars (`stars.webp`) | Noah Silliman | CC0-1.0 | <https://commons.wikimedia.org/wiki/File:Noah_Silliman_2017-02-05_(Unsplash).jpg> |
| Magnolia (`magnolia.webp`) | Pierre-Joseph Redouté | Public domain. Plate 104 of Choix des plus belles fleurs, Paris 1827. The painter died in 1840. | <https://commons.wikimedia.org/wiki/File:Choix_des_plus_belles_fleurs_(Plate_104)_(7851491138).jpg> |
| Strawberries (`strawberries.webp`) | Pierre-Joseph Redouté | Public domain. Plate 103 of Choix des plus belles fleurs, Paris 1827. The painter died in 1840. | <https://commons.wikimedia.org/wiki/File:Choix_des_plus_belles_fleurs_(Plate_103)_(7851489988).jpg> |
| Blue iris (`iris.webp`) | Pierre-Joseph Redouté | Public domain. Plate 101 of Choix des plus belles fleurs, Paris 1827. The painter died in 1840. | <https://commons.wikimedia.org/wiki/File:Choix_des_plus_belles_fleurs_(Plate_101)_(7851488402).jpg> |
| Tulip (`tulip.webp`) | Pierre-Joseph Redouté | Public domain. Plate 10 of Choix des plus belles fleurs, Paris 1827. The painter died in 1840. | <https://commons.wikimedia.org/wiki/File:Choix_des_plus_belles_fleurs_(Plate_10)_(7851405394).jpg> |
| Apple (`peach.webp`) | Pierre-Joseph Redouté | Public domain. Plate 138 of Choix des plus belles fleurs, Paris 1827. The painter died in 1840. | <https://commons.wikimedia.org/wiki/File:Choix_des_plus_belles_fleurs_(Plate_138)_(7851519144).jpg> |
| Hydrangea (`hydrangea.webp`) | Pierre-Joseph Redouté | Public domain. Plate 117 of Choix des plus belles fleurs, Paris 1827. The painter died in 1840. | <https://commons.wikimedia.org/wiki/File:Choix_des_plus_belles_fleurs_(Plate_117)_(7851502442).jpg> |
| Fern-leaved peony (`peony.webp`) | Pierre-Joseph Redouté | Public domain. Plate 134 of Choix des plus belles fleurs, Paris 1827. The painter died in 1840. | <https://commons.wikimedia.org/wiki/File:Choix_des_plus_belles_fleurs_(Plate_134)_(7851516250).jpg> |
| Green algae, wheels (`algae.webp`) | Ernst Haeckel | Public domain. Plate 34 of Kunstformen der Natur, Leipzig and Vienna 1904. The author died in 1919. | <https://commons.wikimedia.org/wiki/File:Haeckel_Melethallia.jpg> |
| Blue jellyfish (`medusae.webp`) | Ernst Haeckel | Public domain. Plate 36 of Kunstformen der Natur, Leipzig and Vienna 1904. The author died in 1919. | <https://commons.wikimedia.org/wiki/File:Haeckel_Leptomedusae.jpg> |
| Foraminifera, shells (`shells.webp`) | Ernst Haeckel | Public domain. Plate 81 of Kunstformen der Natur, Leipzig and Vienna 1904. The author died in 1919. | <https://commons.wikimedia.org/wiki/File:Haeckel_Thalamophora_81.jpg> |
<!-- /pictures -->
