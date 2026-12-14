/** Renders the Markdown in /docs. The site and the repository show the same files. */
import { Marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";
import { navigate, to } from "./router";

export interface Page {
  slug: string;
  title: string;
  group: string;
  source: string;
}
const slugify = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const bare = (s: string) => s.replace(/[`*_]|\[([^\]]*)\]\([^)]*\)/g, "$1");

const WORDS = /\b(pub|fn|let|const|use|mut|struct|impl|import|from|export|await|async|new|return|if|else|for|of|in|type|interface)\b/g;
function paint(code: string, lang: string) {
  if (lang === "text" || lang === "sh" || lang === "") return escape(code).replace(/^(\s*#.*)$/gm, "<i>$1</i>");
  return code
    .split("\n")
    .map((line) => {
      const cut = /(^|\s)\/\/|^\s*#(?!\[)/.exec(line);
      const at = cut ? cut.index : line.length;
      const src = escape(line.slice(0, at));
      const note = escape(line.slice(at));
      const painted = src.replace(/(&quot;.*?&quot;)|([^&]+|&)/g, (_, str, rest) => (str ? `<u>${str}</u>` : rest.replace(WORDS, "<b>$1</b>")));
      return painted + (note && `<i>${note}</i>`);
    })
    .join("\n");
}

function render(md: string, slug: string) {
  const heads: { id: string; text: string; depth: number }[] = [];
  const m = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        const id = slugify(text);
        if (depth > 1) heads.push({ id, text: bare(text), depth });
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}${depth > 1 ? `<a class="anchor" href="/docs/${slug}#${id}" aria-label="Link to ${escape(bare(text))}">#</a>` : ""}</h${depth}>`;
      },
      code({ text, lang }) {
        return `<figure class="code"><button type="button" data-copy>Copy</button><pre tabindex="0"><code>${paint(text, lang ?? "")}</code></pre></figure>`;
      },
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const local = /^(?:\.\/)?([\w-]+)\.md(#.*)?$/.exec(href);
        if (local) return `<a href="/docs/${local[1]}${local[2] ?? ""}">${inner}</a>`;
        if (href.startsWith("#")) return `<a href="/docs/${slug}${href}">${inner}</a>`;
        return /^https?:/.test(href) ? `<a href="${href}" target="_blank" rel="noreferrer">${inner}</a>` : `<a href="${href}">${inner}</a>`;
      },
      table(t) {
        const cell = (c: (typeof t.header)[number]) => this.parser.parseInline(c.tokens);
        return `<div class="table" tabindex="0"><table><thead><tr>${t.header.map((c) => `<th>${cell(c)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${cell(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      },
    },
  });
  return { html: m.parse(md, { async: false }), heads };
}

interface Entry {
  href: string;
  page: string;
  heading: string;
  text: string;
}
function indexOf(pages: Page[]): Entry[] {
  return pages.flatMap((p) =>
    p.source.split(/\n(?=#{2,3} )/).map((part, i) => {
      const [first, ...rest] = part.split("\n");
      const heading = i ? bare(first.replace(/^#+ /, "")) : p.title;
      return { href: `/docs/${p.slug}${i ? `#${slugify(first.replace(/^#+ /, ""))}` : ""}`, page: p.title, heading, text: bare(rest.join(" ")).replace(/[|#>-]+|\s+/g, " ") };
    }),
  );
}
function find(entries: Entry[], q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return entries
    .map((e) => {
      const h = e.heading.toLowerCase();
      const t = e.text.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (h.includes(w)) score += 10;
        else if (t.includes(w)) score += 2 + Math.min(3, t.split(w).length - 1);
        else return { e, score: 0, line: "" };
      }
      const at = Math.max(0, t.indexOf(words[0]) - 40);
      return { e, score, line: e.text.slice(at, at + 120).trim() };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 7);
}

export function Docs({ pages, slug, foot }: { pages: Page[]; slug: string; foot?: React.ReactNode }) {
  const i = Math.max(0, pages.findIndex((p) => p.slug === slug));
  const page = pages[i];
  const { html, heads } = useMemo(() => render(page.source, page.slug), [page]);
  const entries = useMemo(() => indexOf(pages), [pages]);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(0);
  const [here, setHere] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const hits = useMemo(() => find(entries, q), [entries, q]);

  useEffect(() => {
    document.title = `${page.title} · ${document.title.split(" · ").at(-1)}`;
    const jump = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (id) document.getElementById(id)?.scrollIntoView();
    };
    jump();
    window.addEventListener("popstate", jump);
    return () => window.removeEventListener("popstate", jump);
  }, [page]);
  useEffect(() => {
    const seen = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setHere(e.target.id)), { rootMargin: "-15% 0px -75% 0px" });
    body.current?.querySelectorAll("h2[id], h3[id]").forEach((h) => seen.observe(h));
    return () => seen.disconnect();
  }, [html]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !/input|textarea/i.test(document.activeElement?.tagName ?? ""))) {
        e.preventDefault();
        box.current?.focus();
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const go = (href: string) => {
    setQ("");
    box.current?.blur();
    navigate(href);
  };
  const click = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const copy = t.closest<HTMLButtonElement>("[data-copy]");
    if (copy) {
      void navigator.clipboard.writeText(copy.parentElement!.querySelector("code")!.textContent ?? "").then(() => {
        copy.textContent = "Copied";
        setTimeout(() => (copy.textContent = "Copy"), 1400);
      });
      return;
    }
    const a = t.closest("a");
    const href = a?.getAttribute("href");
    if (href?.startsWith("/") && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      navigate(href);
    }
  };
  const groups = [...new Set(pages.map((p) => p.group))];
  return (
    <div className="docs">
      <aside className="docs-side">
        <div className="docs-search">
          <input
            ref={box}
            type="search"
            placeholder="Search the docs"
            aria-label="Search the docs"
            value={q}
            onChange={(e) => (setQ(e.target.value), setPick(0))}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setPick((p) => Math.min(hits.length - 1, p + 1)));
              if (e.key === "ArrowUp") (e.preventDefault(), setPick((p) => Math.max(0, p - 1)));
              if (e.key === "Enter" && hits[pick]) go(hits[pick].e.href);
              if (e.key === "Escape") (setQ(""), box.current?.blur());
            }}
          />
          <kbd>/</kbd>
          {q && (
            <ul className="docs-hits">
              {hits.map((h, n) => (
                <li key={h.e.href} data-on={n === pick || undefined}>
                  <a href={h.e.href} onMouseEnter={() => setPick(n)} onClick={(e) => (e.preventDefault(), go(h.e.href))}>
                    <b>{h.e.heading}</b>
                    <span>{h.line || h.e.page}</span>
                  </a>
                </li>
              ))}
              {!hits.length && <li className="none">Nothing for “{q}”.</li>}
            </ul>
          )}
        </div>
        <nav aria-label="Docs">
          {groups.map((g) => (
            <div key={g}>
              <h2>{g}</h2>
              {pages.filter((p) => p.group === g).map((p) => (
                <a key={p.slug} {...to(`/docs/${p.slug}`)} aria-current={p === page ? "page" : undefined}>{p.title}</a>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <main className="docs-main">
        <div ref={body} className="prose" onClick={click} dangerouslySetInnerHTML={{ __html: html }} />
        <nav className="docs-next" aria-label="More pages">
          {pages[i - 1] ? <a {...to(`/docs/${pages[i - 1].slug}`)}><span>Previous</span>{pages[i - 1].title}</a> : <span />}
          {pages[i + 1] && <a {...to(`/docs/${pages[i + 1].slug}`)}><span>Next</span>{pages[i + 1].title}</a>}
        </nav>
        {foot}
      </main>
      <aside className="docs-toc" aria-label="On this page">
        {heads.length > 1 && heads.filter((h) => h.depth < 4).map((h) => (
          <a key={h.id} href={`/docs/${page.slug}#${h.id}`} data-depth={h.depth} data-on={here === h.id || undefined} onClick={(e) => (e.preventDefault(), navigate(`/docs/${page.slug}#${h.id}`))}>{h.text}</a>
        ))}
      </aside>
    </div>
  );
}
