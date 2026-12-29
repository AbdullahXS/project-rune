import { expect, it } from "vitest";
import { declarations, pruneCss } from "./prune-css.ts";

function used(html: string, families: string[] = [], width = 1280) {
  document.body.innerHTML = html;
  return {
    selector: (s: string) => document.querySelector(s) !== null,
    media: (q: string) => width <= Number(/max-width:\s*(\d+)/.exec(q)?.[1] ?? Infinity),
    families: new Set(families),
    markup: html,
  };
}

it("keeps only what the page uses", () => {
  const css = `
    :root{--color-brand:#112233;--color-secret:#ff00ff;--step:var(--unit);--unit:4px;--gone:var(--also);--also:1px;}
    .n-a{color:var(--color-brand);padding:var(--step);}
    .n-hidden{background:#ff00ff;}
    .n-a:hover{color:red;}
    @media (max-width: 600px){.n-a{color:#00ff00;}}
    @media (prefers-reduced-motion:reduce){*,*::before{transition:none !important}}
    @font-face{font-family:"Shown";src:url("blob:x");}
    @font-face{font-family:"Unseen";src:url("blob:y");}
    @keyframes away{from{opacity:0}to{opacity:1}}`;
  const out = pruneCss(css, used('<p class="n-a">Hello</p>', ["Shown"]));
  for (const gone of ["secret", "ff00ff", "00ff00", "Unseen", "blob:y", "away", "gone", "also"])
    expect(out).not.toContain(gone);
  for (const kept of ["--color-brand:#112233", "--unit:4px", ".n-a:hover", "Shown", "transition"])
    expect(out).toContain(kept);
});

it("keeps one of two selectors, and properties the markup names", () => {
  const out = pruneCss(
    ".a,.b{color:red;}:root{--x:1px;--y:2px;}",
    used('<i class="b" style="margin:var(--x)"></i>'),
  );
  expect(out).toContain(".b{color:red;}");
  expect(out).not.toContain(".a");
  expect(out).toContain("--x:1px");
  expect(out).not.toContain("--y");
});

it("is not confused by signs in strings and addresses", () => {
  const css = `.a::before{content:"}{;";color:red;}.b{background:url("data:image/svg+xml;utf8,<svg>{}</svg>");}`;
  const out = pruneCss(css, used('<i class="a"></i><i class="b"></i>'));
  expect(out).toContain('content:"}{;"');
  expect(out).toContain("{}</svg>");
  expect(declarations('a:url(x;y);b:"c;d"')).toEqual(["a:url(x;y)", 'b:"c;d"']);
});
