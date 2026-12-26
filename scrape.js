import { mkdirSync, rmSync, writeFileSync, readFileSync } from "fs";
import { createHash } from "crypto";
import * as cheerio from "cheerio";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import OpenAI, { toFile } from "openai";
import "dotenv/config";

const openai = new OpenAI({ apiKey: process.env.API_KEY });

const API =
  "https://support.optisigns.com/api/v2/help_center/en-us/articles.json?per_page=100";
const OUT_DIR = "articles";
const MARK = "URLMARKER";
const LIMIT = 30;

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

function toMarkdown(article) {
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

function toSlug(url) {
  const last = url.split("/").pop() ?? "article";
  return decodeURIComponent(last)
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+$/, "")
    .slice(0, 120);
}

function getHash(content) {
  return createHash("sha256").update(content).digest("hex");
}

async function getStoreFiles(storeId) {
  const storeFiles = {};
  for await (const file of openai.vectorStores.files.list(storeId)) {
    const info = await openai.files.retrieve(file.id);
    const [articleId, hash] = info.filename.replace(".md", "").split("-");
    storeFiles[articleId] = { fileId: file.id, hash };
  }
  return storeFiles;
}

async function removeFile(storeId, fileId) {
  await openai.vectorStores.files.delete(fileId, { vector_store_id: storeId });
  await openai.files.delete(fileId);
}

async function uploadFile(storeId, article) {
  const name = `${article.id}-${article.hash}.md`;
  const file = await toFile(readFileSync(article.filePath), name);

  // 1. Upload file lên OpenAI Storage trước để lấy file_id
  const uploadedFile = await openai.files.create({
    file,
    purpose: "assistants",
  });

  // 2. Gắn vào Vector Store kèm custom chunking_strategy
  const result = await openai.vectorStores.files.createAndPoll(storeId, {
    file_id: uploadedFile.id,
    chunking_strategy: {
      type: "static",
      static: {
        max_chunk_size_tokens: 4096, // Tối đa 4096 tokens
        chunk_overlap_tokens: 400, // Không vượt quá 50% max_chunk_size_tokens
      },
    },
  });

  if (result.status !== "completed") {
    await removeFile(storeId, uploadedFile.id);
    throw new Error(`Upload failed: ${name}`);
  }

  return result;
}

export async function scrape() {
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });

  // step 1: scrape articles today
  let url = API;
  const articles = [];

  while (url && articles.length < LIMIT) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Zendesk API error ${res.status}`);
    const page = await res.json();

    for (const article of page.articles) {
      if (articles.length >= LIMIT) break;
      if (article.draft || !article.body) continue;
      const content = toMarkdown(article);
      const filePath = `${OUT_DIR}/${toSlug(article.html_url)}.md`;
      writeFileSync(filePath, content, "utf8");
      articles.push({ id: article.id, hash: getHash(content), filePath });
    }
    console.log(`[scrape] saved=${articles.length}`);
    url = page.next_page;
  }

  // step 2: fetch file names and file ids from vector store
  const storeId = process.env.VECTOR_STORE_ID;
  const storeFiles = await getStoreFiles(storeId);

  let added = 0;
  let updated = 0;
  let skipped = 0;
  const delta = [];

  // step 3: detect delta (new or updated articles)
  for (const article of articles) {
    const old = storeFiles[article.id]; // find by article id

    if (old === undefined) {
      delta.push(article); // new article
      added++;
      continue;
    }

    if (old.hash === article.hash) {
      skipped++; // not changed
      continue;
    }

    delta.push({ ...article, oldFileId: old.fileId }); // updated article
    updated++;
  }

  // step 4: upload delta one by one, delete the old file if updated
  for (const article of delta) {
    await uploadFile(storeId, article);
    if (article.oldFileId) await removeFile(storeId, article.oldFileId);
    console.log(`[upload] ${article.filePath}`);
  }
  console.log(`[sync] added=${added} updated=${updated} skipped=${skipped}`);
}
