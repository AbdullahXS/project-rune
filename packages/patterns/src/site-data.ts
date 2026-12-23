/** The website templates as data: identity and which sections each page has. */
import { LOOKS } from "./looks.ts";
import type { Look } from "./theme.ts";

export interface TemplatePage {
  name: string;
  /** "" is the home page. */
  slug: string;
  /** Pattern ids, top to bottom. */
  sections: readonly string[];
}

export interface SiteMeta {
  id: string;
  name: string;
  description: string;
  category: string;
  keywords: string;
  look: Look;
  pages: readonly TemplatePage[];
}

const NAV = "nav-header";
const FOOTER = "footer-columns";

const page = (name: string, slug: string, ...sections: string[]): TemplatePage => ({
  name,
  slug,
  sections: [NAV, ...sections, FOOTER],
});

export const SITE_META: readonly SiteMeta[] = [
  {
    id: "saas-product",
    name: "SaaS product",
    category: "Business",
    keywords: "software startup app pricing",
    description: "Launch a software product with features, social proof and pricing.",
    look: LOOKS.ledger,
    pages: [
      page(
        "Home",
        "",
        "hero-split",
        "logos-strip",
        "features-grid",
        "feature-split",
        "stats-row",
        "testimonials-grid",
        "cta-band",
      ),
      page("Pricing", "pricing", "hero-centered", "pricing-tiers", "faq-list", "cta-band"),
      page("Contact", "contact", "contact-block", "faq-list"),
    ],
  },
  {
    id: "agency-studio",
    name: "Agency / studio",
    category: "Business",
    keywords: "creative services team",
    description: "Show services, results and client words for a creative team.",
    look: LOOKS.atelier,
    pages: [
      page(
        "Home",
        "",
        "hero-centered",
        "logos-strip",
        "features-grid",
        "testimonial-quote",
        "cta-band",
      ),
      page("About", "about", "hero-split", "stats-row", "testimonials-grid"),
      page("Contact", "contact", "contact-block"),
    ],
  },
  {
    id: "portfolio",
    name: "Portfolio",
    category: "Personal",
    keywords: "designer photographer work",
    description: "A focused personal showcase with selected work and a way to get in touch.",
    look: LOOKS.swiss,
    pages: [
      page("Work", "", "hero-split", "feature-split", "features-grid", "testimonial-quote"),
      page("About", "about", "hero-split", "stats-row", "cta-band"),
      page("Contact", "contact", "contact-block"),
    ],
  },
  {
    id: "local-business",
    name: "Local business",
    category: "Local",
    keywords: "shop practice clinic",
    description: "Services, reviews, opening questions and contact details for a shop or practice.",
    look: LOOKS.fern,
    pages: [
      page(
        "Home",
        "",
        "hero-split",
        "features-grid",
        "testimonials-grid",
        "faq-list",
        "contact-block",
      ),
      page("Services", "services", "hero-centered", "pricing-tiers", "faq-list"),
      page("Contact", "contact", "contact-block", "testimonial-quote"),
    ],
  },
  {
    id: "event",
    name: "Event",
    category: "Events",
    keywords: "conference festival tickets",
    description: "One-page event site with highlights, tickets and answers to common questions.",
    look: LOOKS.grape,
    pages: [
      page(
        "Event",
        "",
        "hero-centered",
        "stats-row",
        "features-grid",
        "pricing-tiers",
        "faq-list",
        "cta-band",
      ),
    ],
  },
  {
    id: "link-page",
    name: "Personal / link page",
    category: "Personal",
    keywords: "bio links creator",
    description: "A single, simple page that introduces you and points people to what matters.",
    look: LOOKS.orchid,
    pages: [page("Home", "", "hero-centered", "cta-band")],
  },
];
