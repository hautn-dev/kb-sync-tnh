import { mkdir, rm, writeFile } from "node:fs/promises";
import * as cheerio from "cheerio";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

const API =
  "https://support.optisigns.com/api/v2/help_center/en-us/articles.json?per_page=100";
const OUT_DIR = "articles";
const MARK = "URLMARKER";

const LIMIT = 50;

type Article = {
  title: string;
  body: string | null;
  html_url: string;
  draft: boolean;
};

type Page = { articles: Article[]; next_page: string | null };

const turndown = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
});
turndown.use(gfm);
turndown.addRule("pre", {
  filter: "pre",
  replacement: (_content, node) => {
    const code = (node.textContent ?? "").replace(/\n+$/, "");
    return `\n\n\`\`\`\n${code}\n\`\`\`\n\n`;
  },
});

function toMarkdown(article: Article): string {
  const $ = cheerio.load(article.body ?? "", null, false);
  $("script, style, nav").remove();
  $("pre br").replaceWith("\n");
  $("iframe").each((_, el) => {
    const src = $(el).attr("src");
    if (src) $(el).replaceWith(`<p><a href="${src}">Video</a></p>`);
  });
  $("h1, h2, h3").after(`<p>${MARK}</p>`);

  const urlLine = `Article URL: ${article.html_url}`;
  const body = turndown.turndown($.html()).replaceAll(MARK, () => urlLine);
  return `# ${article.title}\n\n${urlLine}\n\n${body.trim()}\n`;
}

function toSlug(url: string): string {
  const last = url.split("/").pop() ?? "article";
  return decodeURIComponent(last)
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+$/, "")
    .slice(0, 120);
}

export async function scrape(): Promise<void> {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  let url: string | null = API;
  let saved = 0;

  while (url && saved < LIMIT) {
    const res: Response = await fetch(url);
    if (!res.ok) throw new Error(`Zendesk API error ${res.status}`);
    const page = (await res.json()) as Page;

    for (const article of page.articles) {
      if (saved >= LIMIT) break;
      if (article.draft || !article.body) continue;
      const file = `${OUT_DIR}/${toSlug(article.html_url)}.md`;
      await writeFile(file, toMarkdown(article), "utf8");
      saved++;
    }
    console.log(`[scrape] saved=${saved}`);
    url = page.next_page;
  }
}
