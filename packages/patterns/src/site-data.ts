/** The website templates as data: identity, which sections each page has, and what they say. */

import {
  arches,
  avatar,
  bauhaus,
  blobs,
  bowl,
  chair,
  codeWindow,
  concentric,
  cup,
  dashboardMock,
  house,
  plant,
  produce,
  sunWaves,
} from "./art.ts";
import { LOOKS } from "./looks.ts";
import { avenue, mountains, quay, tableByWindow } from "./scenery.ts";
import type { Look } from "./theme.ts";
import type { SectionContent } from "./types.ts";

export interface TemplatePage {
  name: string;
  /** "" is the home page. */
  slug: string;
  /** Pattern ids, top to bottom. */
  sections: readonly string[];
  /** Words for sections of this page only, by pattern id. */
  content?: Readonly<Record<string, SectionContent>>;
}

export interface SiteMeta {
  id: string;
  name: string;
  description: string;
  category: string;
  keywords: string;
  look: Look;
  /** The invented name the sample site goes by. */
  brand: string;
  /** Label of the main button when a section does not say otherwise. */
  action: string;
  /** Words for every page, by pattern id. */
  content?: Readonly<Record<string, SectionContent>>;
  pages: readonly TemplatePage[];
}

const NAV = "nav-header";

const page = (
  name: string,
  slug: string,
  sections: readonly string[],
  footer: string,
  content?: TemplatePage["content"],
): TemplatePage => ({
  name,
  slug,
  sections: [NAV, ...sections, footer],
  ...(content && { content }),
});

/** Ways to reach a business: label, what stands there, and where it leads. */
const reach = (
  title: string,
  body: string,
  items: readonly (readonly [string, string, string])[],
) => ({
  "contact-block": { title, body, items },
});

const faces = [1, 2, 3, 4].map((i) => () => avatar(i));

const saas: SiteMeta = {
  id: "saas-product",
  name: "SaaS product",
  category: "Business",
  keywords: "software startup app pricing",
  description: "Launch a software product with features, social proof and pricing.",
  look: LOOKS.ledger,
  brand: "Tallyline",
  action: "Start free",
  content: {
    "footer-columns": { body: "Books that close themselves, for small firms." },
    "logos-strip": {
      title: "Firms that close their books with us",
      items: [
        ["Brindlecote Dental"],
        ["Gurnard"],
        ["Velanda Studio"],
        ["Sallowfield Farms"],
        ["Brackenhob"],
      ],
    },
    "cta-band": {
      title: "Close this month in an afternoon",
      body: "Free for 30 days. Import from a spreadsheet and keep your history.",
      primary: ["Start free", "@pricing"],
      secondary: ["Ask a question", "@contact"],
    },
    "faq-list": {
      title: "Before you switch",
      items: [
        ["Can I import old records?", "Yes. Upload a spreadsheet and match the columns once."],
        ["Does my accountant need a seat?", "No. Accountants get read access at no cost."],
        ["Where is the data kept?", "In the European Union, encrypted, and yours to export."],
      ],
    },
  },
  pages: [
    page(
      "Home",
      "",
      [
        "hero-split",
        "logos-strip",
        "features-grid",
        "feature-split",
        "comparison-table",
        "stats-row",
        "testimonials-grid",
        "cta-band",
      ],
      "footer-columns",
      {
        "hero-split": {
          eyebrow: "Bookkeeping for small firms",
          title: "Know where the money went, every morning",
          body: "Tallyline matches bank lines to invoices overnight and shows what still needs you.",
          primary: ["Start free", "@pricing"],
          secondary: ["Talk to us", "@contact"],
          art: () => dashboardMock(),
        },
        "features-grid": {
          eyebrow: "What it does",
          title: "Three jobs you stop doing by hand",
          items: [
            ["Matching", "Payments find their invoices without spreadsheets.", "check-check"],
            ["Chasing", "Polite reminders go out when an invoice is late.", "send"],
            ["Reporting", "A plain cash view, ready before your coffee.", "chart-column"],
          ],
        },
        "feature-split": {
          items: [
            [
              "It learns your odd habits once",
              "The landlord who rounds up, the client who pays two bills at once: sort a line by hand and the next one like it sorts itself.",
              "Rules you can read as sentences",
              "Nothing is booked without a trace",
              "Undo reaches back to the first day",
            ],
            [
              "One page before breakfast",
              "What came in, what went out, and how many weeks the rest will last. No chart you have to explain to anyone.",
              "Sent at seven, or whenever you wake",
              "Late invoices by name, not by age group",
              "The same figures your accountant sees",
            ],
          ],
          arts: [() => codeWindow(), () => dashboardMock()],
        },
        "comparison-table": {
          title: "A month end, both ways",
          items: [
            ["Once a month", "Tallyline", "Folders and a spreadsheet"],
            ["Matching payments", "Overnight", "A long Sunday"],
            ["A missing receipt", "Asked for the same day", "Found in April"],
            ["Your accountant", "Reads along", "Gets a parcel"],
          ],
        },
        "testimonials-grid": {
          title: "Heard after the first quarter",
          items: [
            ["I found out in March what I used to find out in November.", "Owner, Velanda Studio"],
            [
              "The reminders are more polite than I am. They also work better.",
              "Office, Brindlecote Dental",
            ],
            [
              "Our accountant asked whether something was wrong. Everything was there.",
              "Partner, Sallowfield Farms",
            ],
          ],
        },
        "stats-row": {
          title: "What changes in the first quarter",
          items: [
            ["9 h", "saved each month"],
            ["14 days", "faster to get paid"],
            ["0", "files to email around"],
            ["2,300", "firms on board"],
          ],
        },
      },
    ),
    page(
      "Pricing",
      "pricing",
      ["hero-centered", "pricing-tiers", "faq-list", "cta-band"],
      "footer-columns",
      {
        "hero-centered": {
          eyebrow: "Pricing",
          title: "One price for the whole firm",
          body: "No charge for each person. Change or cancel whenever you like.",
          primary: ["Start free", "@contact"],
          art: () => sunWaves(960, 540),
        },
        "pricing-tiers": {
          title: "Counted in bank accounts, not in people",
          body: "Everybody in the firm may look, whichever you take.",
          items: [
            [
              "One",
              "€0",
              "for good",
              "For somebody who works alone.",
              "Start free",
              "1 bank account",
              "50 lines a month",
              "The morning page",
            ],
            [
              "Firm",
              "€29",
              "per month",
              "For most of the firms we know.",
              "Try it for 30 days",
              "5 bank accounts",
              "As many lines as you like",
              "Reminders for late invoices",
              "Your accountant reads along",
            ],
            [
              "Several",
              "€79",
              "per month",
              "For more than one set of books.",
              "Ask us",
              "20 bank accounts",
              "Separate books, one sign-in",
              "Somebody moves your old records",
            ],
          ],
        },
      },
    ),
    page(
      "Contact",
      "contact",
      ["contact-block", "faq-list"],
      "footer-columns",
      reach(
        "Ask Ilse or Bram",
        "Both have kept books for a living. They answer before four on working days.",
        [
          ["Questions", "help@tallyline.example", "mailto:help@tallyline.example"],
          ["Telephone", "+49 30 23125 114", "tel:+493023125114"],
          ["Bills", "billing@tallyline.example", "mailto:billing@tallyline.example"],
        ],
      ),
    ),
  ],
};

const agency: SiteMeta = {
  id: "agency-studio",
  name: "Agency / studio",
  category: "Business",
  keywords: "creative services team",
  description: "Show services, results and client words for a creative team.",
  look: LOOKS.atelier,
  brand: "Kinsel Press",
  action: "Start a project",
  content: {
    "footer-statement": { title: "Have something worth saying? Let us help you say it." },
  },
  pages: [
    page(
      "Home",
      "",
      ["hero-poster", "gallery-grid", "icon-list", "testimonial-quote"],
      "footer-statement",
      {
        "hero-poster": {
          title: "Identity for people who make real things",
          body: "A studio of five in Antwerp. We name, draw and print brands for makers, growers and builders.",
          primary: ["Start a project", "@contact"],
          art: () => bauhaus(1260, 540, 21),
        },
        "gallery-grid": {
          eyebrow: "Selected work",
          title: "Recent launches",
          items: [
            ["Orchard & Sons", "Packaging for a cider press"],
            ["Ferry Line 9", "Signs and tickets"],
            ["Ostrel Glass", "Catalogue and website"],
          ],
          arts: [() => arches(400, 300), () => concentric(400, 6), () => bauhaus(400, 300, 8)],
        },
        "icon-list": {
          eyebrow: "Services",
          title: "What we take on",
          items: [
            [
              "Naming and identity",
              "A name, a mark and the rules that keep them steady.",
              "pen-tool",
            ],
            ["Packaging and print", "Labels, boxes and the paper they are printed on.", "package"],
            ["Websites", "Small, fast sites your team can change itself.", "globe"],
          ],
        },
        "testimonial-quote": {
          body: "They asked better questions than we did, then drew something we are still proud of three years on.",
          eyebrow: "Marta Ruiz, Orchard & Sons",
        },
      },
    ),
    page("About", "about", ["hero-editorial", "team-grid", "timeline"], "footer-statement", {
      "hero-editorial": {
        eyebrow: "The studio",
        title: "Small on purpose",
        body: "You work with the people doing the drawing. We take six projects a year.",
        primary: ["Write to us", "@contact"],
        art: () => quay(900, 600),
      },
      "team-grid": {
        title: "Five of us",
        items: [
          ["Ines Duarte", "Creative director"],
          ["Ravi Menon", "Typography"],
          ["Lena Fischer", "Production"],
          ["Theo Martin", "Web"],
        ],
        arts: faces,
      },
      timeline: {
        title: "Twelve years, briefly",
        items: [
          ["2015", "Two desks", "We start above a bicycle shop."],
          ["2019", "Print room", "A proofing press arrives."],
          ["2026", "Five people", "Still one long table."],
        ],
      },
    }),
    page(
      "Contact",
      "contact",
      ["contact-block"],
      "footer-statement",
      reach(
        "Send us the thing itself",
        "A jar, a photograph, a page of notes. We ring you within three days and say honestly whether we are the right people.",
        [
          ["New work", "work@kinselpress.example", "mailto:work@kinselpress.example"],
          ["Print room", "+49 30 23125 141", "tel:+493023125141"],
          ["Come by", "Thursdays, 14 to 18", "mailto:work@kinselpress.example?subject=Visit"],
        ],
      ),
    ),
  ],
};

const portfolio: SiteMeta = {
  id: "portfolio",
  name: "Portfolio",
  category: "Personal",
  keywords: "designer photographer work",
  description: "A focused personal showcase with selected work and a way to get in touch.",
  look: LOOKS.swiss,
  brand: "Jo Laurent",
  action: "Get in touch",
  pages: [
    page("Work", "", ["hero-editorial", "gallery-grid", "testimonial-quote"], "footer-simple", {
      "hero-editorial": {
        eyebrow: "Product and spatial designer",
        title: "I design things people use without reading the manual",
        body: "Ten years across wayfinding, furniture and apps. Based in Ghent, working anywhere.",
        primary: ["See about me", "@about"],
        secondary: ["Get in touch", "@contact"],
        art: () => chair(),
      },
      "gallery-grid": {
        eyebrow: "Work",
        title: "Six projects",
        items: [
          ["Pier signage", "Wayfinding, 2026"],
          ["Stack stool", "Furniture, 2025"],
          ["Seed library", "Service design, 2025"],
          ["Night tram", "Interface, 2024"],
          ["Glass house", "Exhibition, 2023"],
          ["Field kit", "Product, 2022"],
        ],
        arts: [
          () => concentric(400, 7),
          () => chair(),
          () => plant(),
          () => bauhaus(400, 300, 2),
          () => house(),
          () => mountains(400, 300),
        ],
      },
      "testimonial-quote": {
        body: "Jo removed half the signs and nobody has asked for directions since.",
        eyebrow: "Operations lead, Halden Ferries",
      },
    }),
    page("About", "about", ["hero-profile", "timeline", "stats-row"], "footer-simple", {
      "hero-profile": {
        title: "Hello, I am Jo",
        body: "I like plain words, good joints and drawings you can build from.",
        links: [
          ["See the work", "@home"],
          ["Write to me", "@contact"],
        ],
        art: () => avatar(3),
      },
      timeline: {
        title: "Where I have been",
        items: [
          ["2022 to now", "Independent", "Studios, councils and one ferry line."],
          ["2018", "Design lead", "A furniture maker in Kortrijk."],
          ["2015", "Graduated", "Industrial design, Delft."],
        ],
      },
      "stats-row": {
        title: "In numbers",
        items: [
          ["41", "projects shipped"],
          ["3", "awards, one of them deserved"],
          ["12", "cities with my signs"],
          ["1", "very good workshop"],
        ],
      },
    }),
    page(
      "Contact",
      "contact",
      ["contact-block"],
      "footer-simple",
      reach(
        "Say what is in the way",
        "Two sentences are enough. I take on four projects a year; the next place is free in May.",
        [
          ["Write", "jo@jolaurent.example", "mailto:jo@jolaurent.example"],
          ["Ring", "+49 30 23125 172", "tel:+493023125172"],
          ["Workshop", "Ghent, by the old port", "mailto:jo@jolaurent.example?subject=Visit"],
        ],
      ),
    ),
  ],
};

const local: SiteMeta = {
  id: "local-business",
  name: "Local business",
  category: "Local",
  keywords: "shop practice clinic",
  description: "Services, reviews, opening questions and contact details for a shop or practice.",
  look: LOOKS.fern,
  brand: "Spade & Sorrel",
  action: "Book a visit",
  content: {
    "footer-columns": { body: "Garden care and planting in and around Leeds." },
    ...reach(
      "Have us look over the fence",
      "The first visit is free and takes half an hour. Bring tea if you like.",
      [
        ["Write", "dig@spadesorrel.example", "mailto:dig@spadesorrel.example"],
        ["Ring", "+44 113 496 0142", "tel:+441134960142"],
        ["Hours", "Monday to Friday, 8 to 16", "mailto:dig@spadesorrel.example?subject=Visit"],
      ],
    ),
    "testimonials-grid": {
      title: "What neighbours say",
      items: [
        ["They turned a bare yard into the place we eat.", "Homeowner, Headingley"],
        ["On time every fortnight, even in February.", "Cafe owner, Chapel Allerton"],
        ["They explain what they cut and why.", "Allotment holder"],
      ],
    },
    "testimonial-quote": {
      body: "The first spring after they replanted, the whole street stopped to look.",
      eyebrow: "Homeowner, Roundhay",
    },
    "faq-list": {
      title: "Good to know",
      items: [
        ["Do you work in small gardens?", "Yes, yards and balconies too."],
        ["Do you take green waste away?", "Always, and it is composted."],
        ["How far do you travel?", "About twenty miles from Headingley."],
      ],
    },
  },
  pages: [
    page(
      "Home",
      "",
      ["hero-visual", "icon-list", "testimonials-grid", "faq-list", "contact-block"],
      "footer-columns",
      {
        "hero-visual": {
          eyebrow: "Gardeners since 2009",
          title: "A garden that looks after you back",
          body: "Planting, pruning and seasonal care by people who turn up when they said they would.",
          primary: ["Book a visit", "@contact"],
          secondary: ["See services", "@services"],
          art: () => plant(),
        },
        "icon-list": {
          eyebrow: "How we work",
          title: "Care through the year",
          items: [
            ["Spring start", "Beds cleared, soil fed, plan agreed.", "sprout"],
            ["Summer upkeep", "A visit every fortnight while things grow.", "sun"],
            ["Winter pruning", "Trees and shrubs shaped while they rest.", "trees"],
          ],
        },
      },
    ),
    page("Services", "services", ["hero-centered", "menu-list", "faq-list"], "footer-columns", {
      "hero-centered": {
        eyebrow: "Services",
        title: "Clear prices, written down",
        body: "Every job gets a fixed quote after a free look round.",
        primary: ["Ask for a quote", "@contact"],
        art: () => mountains(960, 540),
      },
      "menu-list": {
        title: "Usual jobs",
        items: [
          ["Tidy visit", "Two people, two hours", "£80"],
          ["Seasonal care", "Fortnightly, March to October", "£110"],
          ["Planting plan", "Drawing and plant list", "£240"],
          ["Hedge cutting", "Per half day", "£160"],
        ],
      },
    }),
    page("Contact", "contact", ["contact-block", "testimonial-quote"], "footer-columns"),
  ],
};

const event: SiteMeta = {
  id: "event",
  name: "Event",
  category: "Events",
  keywords: "conference festival tickets",
  description: "One-page event site with highlights, tickets and answers to common questions.",
  look: LOOKS.grape,
  brand: "Hum & Thunder",
  action: "Get tickets",
  pages: [
    page(
      "Event",
      "",
      [
        "hero-poster",
        "stats-row",
        "timeline",
        "team-grid",
        "pricing-tiers",
        "faq-list",
        "cta-band",
      ],
      "footer-simple",
      {
        "hero-poster": {
          title: "Two days of small talks and big speakers",
          body: "A festival about sound in cities. Rotterdam, 12 and 13 June.",
          art: () => concentric(1200, 14),
        },
        "stats-row": {
          title: "This year",
          items: [
            ["2", "days"],
            ["24", "talks and walks"],
            ["3", "stages by the water"],
            ["600", "places"],
          ],
        },
        timeline: {
          title: "Programme highlights",
          eyebrow: "Schedule",
          items: [
            ["Fri 10:00", "Opening listening walk", "Meet at the tram depot."],
            ["Fri 21:00", "Night concert", "On the floating stage."],
            ["Sat 14:00", "City noise clinic", "Bring a recording of your street."],
          ],
        },
        "team-grid": {
          title: "Speakers",
          items: [
            ["Amara Cole", "Acoustic engineer"],
            ["Jonas Weber", "Composer"],
            ["Deniz Kaya", "City planner"],
            ["Sofia Marek", "Radio maker"],
          ],
          arts: faces,
        },
        "faq-list": {
          title: "Before you book",
          body: "Still unsure? Write to us and a person answers.",
          items: [
            ["Where is it?", "The old tram depot and two stages on the quay."],
            ["Is it step-free?", "All three stages are. The listening walk has a shorter route."],
            ["Can I get a refund?", "Until two weeks before, in full."],
            ["May I record?", "Sound walks yes, talks only if the speaker agrees."],
          ],
        },
        "cta-band": {
          title: "Six hundred places, then we close the door",
          body: "Tickets are sold here and at the depot.",
          primary: ["Get tickets", "mailto:tickets@humandthunder.example?subject=Tickets"],
          secondary: ["Ask us", "mailto:tickets@humandthunder.example"],
        },
        "pricing-tiers": {
          title: "Tickets",
          body: "Every ticket includes both evenings.",
          items: [
            [
              "Day",
              "€45",
              "one day",
              "Pick Friday or Saturday.",
              "Buy a day",
              "All talks that day",
              "Evening concert",
            ],
            [
              "Weekend",
              "€75",
              "both days",
              "The whole programme.",
              "Buy the weekend",
              "All talks and walks",
              "Both concerts",
              "Printed guide",
            ],
            [
              "Supporter",
              "€140",
              "both days",
              "Pays for a student place.",
              "Support us",
              "Everything in Weekend",
              "Front row seats",
            ],
          ],
        },
      },
    ),
  ],
};

const links: SiteMeta = {
  id: "link-page",
  name: "Personal / link page",
  category: "Personal",
  keywords: "bio links creator",
  description: "A single, simple page that introduces you and points people to what matters.",
  look: LOOKS.orchid,
  brand: "Sam Okafor",
  action: "Say hello",
  pages: [
    page("Home", "", ["hero-profile", "newsletter"], "footer-simple", {
      "hero-profile": {
        title: "Sam Okafor",
        body: "I bake, write about baking and teach Saturday classes.",
        links: [
          ["This week's recipe", "mailto:sam@example.com?subject=Recipe"],
          ["Book a Saturday class", "mailto:sam@example.com?subject=Class"],
          ["Listen to the podcast", "mailto:sam@example.com?subject=Podcast"],
          ["Say hello", "mailto:sam@example.com"],
        ],
        art: () => avatar(5),
      },
      newsletter: {
        title: "Sunday dough letter",
        body: "One recipe and one honest failure, every other week.",
        primary: ["Subscribe by email", "mailto:sam@example.com?subject=Subscribe"],
      },
    }),
  ],
};

const restaurant: SiteMeta = {
  id: "restaurant",
  name: "Restaurant",
  category: "Local",
  keywords: "cafe food menu booking dinner",
  description: "Menu, story and table booking for a place that serves food.",
  look: LOOKS.ember,
  brand: "Salt Barn",
  action: "Book a table",
  content: { "footer-statement": { title: "The fire is lit from five. Come hungry." } },
  pages: [
    page(
      "Home",
      "",
      ["hero-visual", "gallery-grid", "testimonial-quote", "contact-block"],
      "footer-statement",
      {
        "hero-visual": {
          eyebrow: "Wood fire, short menu",
          title: "Supper from within an hour of the oven",
          body: "A twelve-table room by the old grain dock. We cook what the growers bring.",
          primary: ["Book a table", "@visit"],
          secondary: ["Read the menu", "@menu"],
          art: () => tableByWindow(960, 720),
        },
        "gallery-grid": {
          eyebrow: "Today",
          title: "What came in",
          items: [
            ["From the field", "Beetroot, chard, early squash"],
            ["From the fire", "Flatbreads and slow lamb"],
            ["From the bar", "Cider and cold brew"],
          ],
          arts: [() => produce(), () => bowl(), () => cup()],
        },
        "testimonial-quote": {
          body: "The sort of meal you think about on the way home and again on Tuesday.",
          eyebrow: "City food column",
        },
        "contact-block": {
          title: "Find us",
          body: "Wednesday to Sunday, 17:00 to 23:00.",
          items: [
            ["Book", "030 23125 136", "tel:+493023125136"],
            ["Write", "table@saltbarn.example", "mailto:table@saltbarn.example"],
            ["Visit", "Grain Dock 4", "mailto:table@saltbarn.example?subject=Directions"],
          ],
        },
      },
    ),
    page("Menu", "menu", ["hero-editorial", "menu-list", "cta-band"], "footer-statement", {
      "hero-editorial": {
        eyebrow: "The menu",
        title: "Seven plates, changed often",
        body: "Order three or four between two.",
        primary: ["Book a table", "@visit"],
        art: () => produce(),
      },
      "menu-list": {
        title: "This week",
        items: [
          ["Flatbread, smoked butter", "From the hearth", "€7"],
          ["Charred leeks", "Hazelnut, aged cheese", "€11"],
          ["Beetroot and curd", "Dill, rye crumb", "€12"],
          ["Slow lamb shoulder", "White beans, green sauce", "€26"],
          ["Whole bream", "Brown butter, capers", "€29"],
          ["Burnt honey tart", "Sour cream", "€9"],
        ],
      },
      "cta-band": {
        title: "Bringing more than eight?",
        body: "We cook one long menu for the whole table.",
        primary: ["Ask us", "@visit"],
        secondary: ["Back to start", "@home"],
      },
    }),
    page("Visit", "visit", ["contact-block", "faq-list"], "footer-statement", {
      ...reach(
        "Come to the barn",
        "Tram 3 to the last stop, then follow the smoke. Kitchen from 17:00, last orders 21:45.",
        [
          ["Book", "030 23125 136", "tel:+493023125136"],
          ["Ten or more", "long@saltbarn.example", "mailto:long@saltbarn.example"],
          ["Door", "Grain Dock 4", "mailto:table@saltbarn.example?subject=Directions"],
        ],
      ),
      "faq-list": {
        title: "Before you come",
        items: [
          ["Can you cook without gluten?", "Most plates, yes. Tell us when you book."],
          ["Do you keep walk-in seats?", "Four at the bar, every night."],
          ["Is there step-free access?", "Yes, through the dock entrance."],
        ],
      },
    }),
  ],
};

const shop: SiteMeta = {
  id: "online-shop",
  name: "Online shop",
  category: "Commerce",
  keywords: "store products ecommerce maker",
  description: "A small maker's shop window with products, prices and ordering by email.",
  look: LOOKS.blush,
  brand: "Loam & Clay",
  action: "Order by email",
  content: {
    newsletter: {
      title: "Hear about the next firing",
      body: "One letter for each kiln load, about every five weeks, a day before it goes on sale.",
      primary: ["Subscribe by email", "mailto:hello@loamandclay.example?subject=Subscribe"],
    },
    "footer-columns": { body: "Tableware thrown and glazed in small batches." },
  },
  pages: [
    page("Shop", "", ["hero-split", "product-grid", "icon-list", "newsletter"], "footer-columns", {
      "hero-split": {
        eyebrow: "Winter batch",
        title: "Cups that fit the hand that holds them",
        body: "Forty pieces per firing. When they are gone, the next glaze is different.",
        primary: ["See the making", "@making"],
        secondary: ["Order by email", "@orders"],
        art: () => cup(),
      },
      "product-grid": {
        title: "Ready to send",
        items: [
          ["Morning cup", "€28"],
          ["Deep bowl", "€34"],
          ["Herb planter", "€42"],
          ["Stool, oak", "€120"],
        ],
        arts: [() => cup(), () => bowl(), () => plant(), () => chair()],
        primary: ["Order", "mailto:orders@loamandclay.example"],
      },
      "icon-list": {
        eyebrow: "Buying",
        title: "Simple terms",
        items: [
          ["Packed by hand", "Straw and card, no plastic.", "package"],
          ["Sent within three days", "Tracked, across Europe.", "truck"],
          ["Chips happen", "Send a photo and we replace it.", "heart"],
        ],
      },
    }),
    page("Making", "making", ["hero-editorial", "timeline"], "footer-columns", {
      "hero-editorial": {
        eyebrow: "The workshop",
        title: "One kiln, two people",
        body: "We dig nothing ourselves, but we know who does.",
        primary: ["Back to the shop", "@home"],
        art: () => arches(900, 600),
      },
      timeline: {
        title: "From lump to shelf",
        items: [
          ["Day 1", "Thrown", "Each piece is shaped on the wheel."],
          ["Day 9", "Glazed", "Dipped by hand, so no two edges match."],
          ["Day 14", "Fired", "A long slow firing to 1240°C."],
        ],
      },
    }),
    page("Orders", "orders", ["contact-block", "faq-list"], "footer-columns", {
      "contact-block": {
        title: "Order by email",
        body: "Tell us the pieces and your address. We reply with a total and a payment link.",
        items: [
          ["Orders", "orders@loamandclay.example", "mailto:orders@loamandclay.example"],
          ["Trade", "trade@loamandclay.example", "mailto:trade@loamandclay.example"],
          ["Studio", "Saturdays, 10 to 14", "mailto:orders@loamandclay.example?subject=Visit"],
        ],
      },
      "faq-list": {
        title: "Delivery and returns",
        items: [
          ["What does delivery cost?", "€7 in Europe, free above €90."],
          ["Can I return a piece?", "Within 30 days, unused."],
        ],
      },
    }),
  ],
};

const docs: SiteMeta = {
  id: "documentation",
  name: "Documentation",
  category: "Business",
  keywords: "docs help guide reference developer manual",
  description: "A help site with topics, step-by-step articles and common questions.",
  look: LOOKS.iris,
  brand: "Tovelin Docs",
  action: "Get help",
  content: {
    "docs-article": {
      links: [
        ["Getting started", "@home"],
        ["Guides", "@guides"],
        ["Questions", "@help"],
      ],
    },
  },
  pages: [
    page("Start", "", ["hero-editorial", "features-grid", "docs-article"], "footer-simple", {
      "hero-editorial": {
        eyebrow: "Documentation",
        title: "Send your first message in five minutes",
        body: "Everything you need to connect Tovelin to your own tools.",
        primary: ["Read the guides", "@guides"],
        art: () => codeWindow(),
      },
      "features-grid": {
        eyebrow: "Browse",
        title: "Where to go next",
        items: [
          ["Quickstart", "Install, sign in and send one message.", "zap"],
          ["Guides", "Recipes for the jobs people do most.", "book-open"],
          ["Troubleshooting", "What the error messages mean.", "life-buoy"],
        ],
      },
      "docs-article": {
        title: "Getting started",
        body: "You need a Tovelin account and a terminal.",
        items: [
          ["Install the tool", "Download the package for your system and run the installer."],
          ["Sign in", "Run tovelin login and follow the link it prints."],
          ["Send a message", "Run tovelin send with a channel name and your text."],
        ],
      },
    }),
    page("Guides", "guides", ["docs-article", "cta-band"], "footer-simple", {
      "docs-article": {
        title: "Schedule a message",
        body: "Send something later without keeping your computer on.",
        items: [
          ["Choose a time", "Pass a date and time in your own time zone."],
          ["Check the queue", "List what is waiting and when it will leave."],
          ["Cancel", "Remove an entry by its short id."],
        ],
      },
      "cta-band": {
        title: "Missing a guide?",
        body: "Tell us what you were trying to do.",
        primary: ["Ask for one", "@help"],
        secondary: ["Back to start", "@home"],
      },
    }),
    page("Help", "help", ["faq-list", "contact-block"], "footer-simple", {
      ...reach(
        "Still stuck?",
        "Paste the last ten lines from your terminal. Whoever answers also writes the code.",
        [
          ["Support", "help@tovelin.example", "mailto:help@tovelin.example"],
          ["Security", "keys@tovelin.example", "mailto:keys@tovelin.example"],
          ["Status", "All systems running", "mailto:help@tovelin.example?subject=Status"],
        ],
      ),
      "faq-list": {
        title: "Common questions",
        items: [
          ["Is there a free plan?", "Yes, for up to 500 messages a month."],
          ["Which systems are supported?", "Windows, macOS and Linux."],
          ["How do I rotate a key?", "Create a new one, then revoke the old one in settings."],
        ],
      },
    }),
  ],
};

const nonprofit: SiteMeta = {
  id: "non-profit",
  name: "Non-profit",
  category: "Community",
  keywords: "charity volunteer donate cause community",
  description: "Explain a cause, show what gifts achieve and invite people to join.",
  look: LOOKS.pine,
  brand: "The Long Hedge",
  action: "Volunteer",
  content: {
    newsletter: {
      title: "Planting news",
      body: "The next streets, the next Saturdays, and how last year's trees are doing.",
      primary: ["Subscribe by email", "mailto:news@thelonghedge.example?subject=Subscribe"],
    },
    "footer-statement": { title: "One tree on your street is a start." },
  },
  pages: [
    page(
      "Home",
      "",
      ["hero-poster", "stats-row", "icon-list", "testimonials-grid", "newsletter"],
      "footer-statement",
      {
        "hero-poster": {
          title: "A shaded walk to every school in the city",
          body: "Neighbours planting and caring for street trees, one route at a time.",
          primary: ["Join a planting day", "@join"],
          art: () => avenue(1260, 540),
        },
        "stats-row": {
          title: "Since 2021",
          items: [
            ["3,180", "trees planted"],
            ["91%", "alive after two summers"],
            ["14", "school routes"],
            ["460", "volunteers"],
          ],
        },
        "icon-list": {
          eyebrow: "What a gift does",
          title: "Small sums, real trees",
          items: [
            ["€15", "A watering bag and a summer of checks.", "droplet"],
            ["€60", "One young tree with stake and soil.", "sprout"],
            ["€400", "A whole pavement bed, dug and planted.", "trees"],
          ],
        },
        "testimonials-grid": {
          title: "From the streets",
          items: [
            ["The walk to school is ten degrees kinder in July.", "Parent, Lark Road"],
            ["I met more neighbours in one morning than in four years.", "Volunteer"],
            ["The children name the trees. They check on them.", "Teacher, Canal School"],
          ],
        },
      },
    ),
    page("Our work", "work", ["hero-editorial", "timeline", "team-grid"], "footer-statement", {
      "hero-editorial": {
        eyebrow: "Our work",
        title: "Plant less, keep more alive",
        body: "A tree is only planted when someone has promised to water it.",
        primary: ["Join us", "@join"],
        art: () => blobs(),
      },
      timeline: {
        title: "A planting year",
        items: [
          ["Autumn", "Plant", "Roots settle while the soil is warm."],
          ["Spring", "Check", "Every tree is visited and recorded."],
          ["Summer", "Water", "Rotas run street by street."],
        ],
      },
      "team-grid": {
        title: "Coordinators",
        items: [
          ["Amal Farouk", "Routes"],
          ["Peder Aas", "Schools"],
          ["Lucia Ferrand", "Volunteers"],
          ["Omar Haddad", "Nursery"],
        ],
        arts: faces,
      },
    }),
    page("Join", "join", ["menu-list", "contact-block"], "footer-statement", {
      "menu-list": {
        title: "Ways to help",
        items: [
          ["Planting day", "A Saturday morning, tools provided", "Free"],
          ["Water a tree", "Ten minutes a week in summer", "Free"],
          ["Monthly friend", "Pays for care and tools", "€5"],
          ["Sponsor a bed", "Your street, your name on the map", "€400"],
        ],
      },
      "contact-block": {
        title: "Say you are coming",
        body: "We send the meeting point the week before.",
        items: [
          ["Volunteer", "join@thelonghedge.example", "mailto:join@thelonghedge.example"],
          ["Give", "give@thelonghedge.example", "mailto:give@thelonghedge.example"],
          ["Schools", "schools@thelonghedge.example", "mailto:schools@thelonghedge.example"],
        ],
      },
    }),
  ],
};

const guesthouse: SiteMeta = {
  id: "guest-house",
  name: "Guest house",
  category: "Hospitality",
  keywords: "hotel rooms holiday travel booking stay sea",
  description: "Rooms with prices, the house and its story, and how to get there.",
  look: LOOKS.harbourRooms,
  brand: "Ropewalk House",
  action: "Ask for a room",
  content: {
    "footer-simple": { body: "Seven rooms above the old rope works." },
    "nav-header": { primary: ["Ask for a room", "@arrive"] },
  },
  pages: [
    page(
      "House",
      "",
      ["hero-photo", "photo-cards", "photo-story", "testimonial-quote"],
      "footer-simple",
      {
        "hero-photo": {
          eyebrow: "Seven rooms, one long table",
          title: "The sea does the talking here",
          body: "A guest house at the end of a road that most people turn around on. Breakfast until the last one is up.",
          primary: ["See the rooms", "@rooms"],
          secondary: ["How to get here", "@arrive"],
          items: [["The bay below the house in the morning"]],
          photos: ["bay"],
        },
        "photo-cards": {
          title: "Three of the seven",
          body: "Prices are for the room, not for each person, and breakfast is part of it.",
          items: [
            ["Tar room", "Orange walls, blue shutters, first sun of the house.", "€96"],
            ["Jetty room", "Its own steps down to the water.", "€128"],
            ["Pink room", "The small one. Everybody asks for it again.", "€84"],
          ],
          photos: ["shutters", "jetty", "pinkwall"],
        },
        "photo-story": {
          eyebrow: "The road that ends at the house",
          title: "They made rope here until 1968",
          body: "The building is ninety metres long because rope is. We kept the length, took out the machines and put a table where the winch stood.",
          items: [
            ["1911", "Two brothers build the longest shed on the coast."],
            ["1968", "The last rope goes to a ferry that still runs."],
            ["Today", "Seven rooms, one cook and a dog called Knot."],
          ],
          photos: ["parasols"],
        },
        "testimonial-quote": {
          body: "We came for two nights and phoned the office on the third.",
          eyebrow: "Marta and Ilse, Tar room, in September",
        },
      },
    ),
    page("Rooms", "rooms", ["photo-wall", "menu-list", "faq-list"], "footer-simple", {
      "photo-wall": {
        title: "Look around first",
        body: "No room has a television. All of them have a window that opens to the sound of water.",
        items: [
          ["A long empty beach"],
          ["Surf seen from the cliff"],
          ["Breakfast tea"],
          ["A bicycle for guests"],
          ["Palms behind the house"],
        ],
        photos: ["coast", "surf", "tea", "bicycle", "palms"],
      },
      "menu-list": {
        title: "All seven",
        items: [
          ["Tar room", "Double, east, orange walls", "€96"],
          ["Jetty room", "Double, steps to the water", "€128"],
          ["Pink room", "Single, garden side", "€84"],
          ["Winch room", "Family, four beds, under the roof", "€148"],
          ["Knot, Splice and Twine", "Three doubles on the quiet side", "€90"],
        ],
      },
      "faq-list": {
        title: "Asked every week",
        items: [
          ["Can we bring a dog?", "Yes, if it gets on with Knot. Most do."],
          ["Is there a lift?", "No. Two rooms are on the ground floor and have no steps."],
          [
            "When can we arrive?",
            "From three in the afternoon, or leave your bags in the hall before.",
          ],
        ],
      },
    }),
    page("Arrive", "arrive", ["hero-editorial", "contact-block"], "footer-simple", {
      "hero-editorial": {
        eyebrow: "Getting here",
        title: "Drive until the road gives up",
        body: "The last bus leaves the station at 18.40. After that, call and somebody comes with the van.",
        primary: ["Ask for a room", "mailto:rooms@ropewalkhouse.example?subject=Room"],
        art: () => sunWaves(900, 600),
      },
      "contact-block": {
        title: "Write or ring",
        body: "Tell us the nights and how many you are. A person answers, usually the same evening.",
        items: [
          ["Rooms", "rooms@ropewalkhouse.example", "mailto:rooms@ropewalkhouse.example"],
          ["Kitchen", "table@ropewalkhouse.example", "mailto:table@ropewalkhouse.example"],
          ["House", "+49 30 23125 137", "tel:+493023125137"],
        ],
      },
    }),
  ],
};

const observatory: SiteMeta = {
  id: "observatory",
  name: "Evening course",
  category: "Events",
  keywords: "course class evening dates booking astronomy workshop night",
  description: "Dates to choose from, what happens on an evening, and who leads it.",
  look: LOOKS.darkHours,
  brand: "Dark Hours",
  action: "Take a seat",
  content: {
    "footer-simple": { body: "Evenings under the sky since 2019. Cancelled only by clouds." },
  },
  pages: [
    page("Evenings", "", ["photo-story", "menu-list", "timeline", "cta-band"], "footer-simple", {
      "photo-story": {
        eyebrow: "The sky above the hut",
        title: "Learn the night sky without an app",
        body: "Twelve people, one hill, no torches. After three evenings you find your way home by Cassiopeia.",
        items: [
          ["12", "seats for each evening, never more"],
          ["40 min", "until your eyes are used to the dark"],
          ["0", "screens on the hill"],
        ],
        photos: ["stars"],
      },
      "menu-list": {
        title: "This winter",
        items: [
          ["Friday 16 January", "Orion and what hangs from the belt", "€24"],
          ["Friday 13 February", "Jupiter with four of its moons", "€24"],
          ["Tuesday 17 February", "New moon, the longest evening", "€32"],
          ["Friday 20 March", "The last of the winter sky", "€24"],
        ],
      },
      timeline: {
        title: "How an evening goes",
        items: [
          ["19.00", "Tea in the hut", "We put the phones in a basket."],
          ["19.40", "Up the hill", "Slowly, in single file, without lamps."],
          ["20.20", "The first hour", "Naked eye only. You will be surprised."],
          ["21.30", "Two telescopes", "One for planets, one for everything else."],
        ],
      },
      "cta-band": {
        title: "Clouds? You keep your seat",
        body: "We decide at four in the afternoon and write to everybody.",
        primary: ["Take a seat", "@seats"],
        secondary: ["Who we are", "@people"],
      },
    }),
    page("People", "people", ["hero-photo", "team-grid"], "footer-simple", {
      "hero-photo": {
        eyebrow: "Two people and a hut",
        title: "We used to do this alone",
        body: "Then somebody asked whether they could come along.",
        primary: ["See the dates", "@home"],
        items: [["The ridge at first light"]],
        photos: ["ridges"],
      },
      "team-grid": {
        title: "On the hill",
        items: [
          ["Noor Aalbers", "Finds things without looking at a map"],
          ["Tomas Ek", "Builds the telescopes"],
          ["Ines Maro", "Tea, blankets, stories"],
          ["Bram Loos", "Decides about the clouds"],
        ],
        arts: faces,
      },
    }),
    page("Seats", "seats", ["contact-block", "faq-list"], "footer-simple", {
      "contact-block": {
        title: "Take a seat",
        body: "Write the date and how many you are. You pay on the evening.",
        items: [
          ["Seats", "seats@darkhours.example", "mailto:seats@darkhours.example"],
          ["Schools", "schools@darkhours.example", "mailto:schools@darkhours.example"],
          ["On the day", "+49 30 23125 162", "tel:+493023125162"],
        ],
      },
      "faq-list": {
        title: "Before you come",
        items: [
          ["How cold is it?", "Colder than you think. Bring one more layer than you want to."],
          ["Can children come?", "From ten years, with somebody who carries them down again."],
          ["Do I need a telescope?", "No. Bring your eyes and patience."],
        ],
      },
    }),
  ],
};

export const SITE_META: readonly SiteMeta[] = [
  saas,
  agency,
  portfolio,
  local,
  event,
  links,
  restaurant,
  shop,
  docs,
  nonprofit,
  guesthouse,
  observatory,
];
