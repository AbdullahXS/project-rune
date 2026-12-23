import { connect } from "../../src/bridge.ts";
import { all } from "../../src/client.ts";
import { offBrand, parsePalette } from "./check.ts";

const root = document.getElementById("app") as HTMLElement;

function element(tag: string, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text; // never innerHTML: names and documents are other people's text
  if (className) node.className = className;
  return node;
}

function swatch(colour: string) {
  const node = element("span", colour, "swatch");
  node.style.setProperty("--colour", colour);
  return node;
}

async function main() {
  const rune = await connect();
  const palette = parsePalette(String(rune.config.brandColours ?? ""));
  if (!palette.length) {
    root.replaceChildren(element("p", "Add your brand colours in this extension's settings."));
    return;
  }
  const projects = await all((query) => rune.api.projects.list(query));
  if (!projects.length) {
    root.replaceChildren(element("p", "There are no projects to check yet."));
    return;
  }
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Project to check");
  select.append(...projects.map((p) => new Option(p.name, p.id)));
  const button = element("button", "Check colours");
  const results = element("div");
  results.setAttribute("aria-live", "polite");
  button.addEventListener("click", async () => {
    results.replaceChildren(element("p", "Checking…"));
    const { document: doc } = await rune.api.projects.document(select.value);
    const found = offBrand(doc, palette);
    if (!found.length) {
      results.replaceChildren(element("p", "Every colour is in your brand palette."));
      return;
    }
    const list = element("ul");
    for (const item of found) {
      const row = element("li");
      row.append(swatch(item.colour), element("span", `used ${item.uses}×, closest`));
      if (item.suggestion) row.append(swatch(item.suggestion));
      list.append(row);
    }
    results.replaceChildren(element("p", `${found.length} colours are off brand.`), list);
  });
  root.replaceChildren(select, button, results);
}

main().catch((error: Error) => root.replaceChildren(element("p", error.message)));
