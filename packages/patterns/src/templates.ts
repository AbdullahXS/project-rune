import {
  commit,
  createDocument,
  createId,
  type IdFactory,
  type Operation,
  type RuneDocument,
  type VisualDNA,
} from "@rune/document";
import { getPattern } from "./index.ts";

export interface TemplatePage {
  name: string;
  /** "" is the home page. */
  slug: string;
  /** Pattern ids, top to bottom. */
  sections: readonly string[];
}

export interface SiteTemplate {
  id: string;
  name: string;
  description: string;
  kind: "website";
  pages: readonly TemplatePage[];
}

const NAV = "nav-header";
const FOOTER = "footer-columns";

const page = (name: string, slug: string, ...sections: string[]): TemplatePage => ({
  name,
  slug,
  sections: [NAV, ...sections, FOOTER],
});

/** Whole-site starting points. Each one only composes patterns from the library. */
export const TEMPLATES: readonly SiteTemplate[] = Object.freeze([
  {
    id: "saas-product",
    name: "SaaS product",
    description: "Launch a software product with features, social proof and pricing.",
    kind: "website",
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
    description: "Show services, results and client words for a creative team.",
    kind: "website",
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
    description: "A focused personal showcase with selected work and a way to get in touch.",
    kind: "website",
    pages: [
      page("Work", "", "hero-split", "feature-split", "features-grid", "testimonial-quote"),
      page("About", "about", "hero-split", "stats-row", "cta-band"),
      page("Contact", "contact", "contact-block"),
    ],
  },
  {
    id: "local-business",
    name: "Local business",
    description: "Services, reviews, opening questions and contact details for a shop or practice.",
    kind: "website",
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
    description: "One-page event site with highlights, tickets and answers to common questions.",
    kind: "website",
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
    description: "A single, simple page that introduces you and points people to what matters.",
    kind: "website",
    pages: [page("Home", "", "hero-centered", "cta-band")],
  },
]);

export function getTemplate(id: string): SiteTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

export interface CreateFromTemplateOptions {
  name: string;
  now?: string;
  ids?: IdFactory;
  dna?: VisualDNA;
}

/**
 * Builds a normal Rune document from a template. Pages and sections are created with real
 * operations in one transaction, so the result is valid and every later edit is undoable.
 */
export function createFromTemplate(
  templateId: string,
  options: CreateFromTemplateOptions,
): RuneDocument {
  const template = getTemplate(templateId);
  if (!template) throw new Error(`Unknown template "${templateId}"`);
  const ids = options.ids ?? createId;
  const base = createDocument({
    name: options.name,
    kind: template.kind,
    ids,
    ...(options.now !== undefined && { now: options.now }),
    ...(options.dna !== undefined && { dna: options.dna }),
  });

  const ops: Operation[] = [];
  template.pages.forEach((tp, i) => {
    let pageId = base.pageOrder[0] as string;
    let rootId = base.pages[pageId]?.rootId as string;
    if (i === 0) {
      ops.push({ type: "page.update", params: { pageId, name: tp.name, slug: tp.slug } });
    } else {
      pageId = ids("p");
      rootId = ids("n");
      ops.push({
        type: "page.add",
        params: { pageId, rootId, name: tp.name, slug: tp.slug },
      });
    }
    for (const patternId of tp.sections) {
      const pattern = getPattern(patternId);
      if (!pattern)
        throw new Error(`Template "${template.id}" uses unknown pattern "${patternId}"`);
      ops.push({
        type: "node.insert",
        params: { parentId: rootId, node: pattern.build({ dna: base.dna }) },
      });
    }
  });

  const result = commit(base, ops, { actor: "user", ids });
  if (!result.ok) {
    throw new Error(
      `Template "${template.id}" failed: ${result.error.code} ${result.error.message}`,
    );
  }
  return result.doc;
}
