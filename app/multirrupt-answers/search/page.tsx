import type { Metadata } from "next";
import Link from "next/link";
import { answers, answerPath, answersPath, answerCategories, answerParagraphParts } from "@/lib/answers";
import { legacyBody } from "../legacy";
import { AnswersSearchForm } from "../search-form";
import styles from "../reading.module.css";

export const metadata: Metadata = { title: "Search | Multirrupt Answers", robots: { index: false, follow: true } };

function plainText(html: string) {
  return html.replace(/<[^>]*>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function terms(text: string) {
  return text.toLocaleLowerCase("en-AU").replace(/['’]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
}

const legacyEntries = [...legacyBody.matchAll(/<h([23])(?: id="([^"]+)")?[^>]*>([\s\S]*?)<\/h[23]>([\s\S]*?)(?=<h[23](?:\s|>)|$)/g)];
let section = "Multirrupt Answers";
let sectionId = "answers-index";
const documents = legacyEntries.flatMap(([, level, id, heading, body]) => {
  if (level === "2") {
    section = plainText(heading);
    sectionId = id || sectionId;
    return [];
  }
  return [{ title: plainText(heading), body: plainText(body), path: `${answersPath}#${id || sectionId}`, section }];
}).concat(answers.map((answer) => ({
  title: answer.question,
  body: answer.paragraphs.map((paragraph) => answerParagraphParts(paragraph).map((part) => part.text).join("")).join(" "),
  path: answerPath(answer),
  section: answerCategories.find(({ prefix }) => answer.id.startsWith(prefix))!.title,
})));

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const supplied = (await searchParams).q;
  const query = typeof supplied === "string" ? supplied.trim().slice(0, 120) : "";
  const words = [...new Set(terms(query))];
  const results = words.length ? documents.flatMap((document) => {
    const title = terms(document.title).join(" ");
    const content = `${title} ${terms(document.body).join(" ")} ${terms(document.section).join(" ")}`;
    const matches = words.every((word) => content.includes(word));
    const score = words.filter((word) => title.includes(word)).length;
    return matches ? [{ ...document, score }] : [];
  }).sort((a, b) => b.score - a.score) : [];
  return (
    <main>
      <div className={styles.article}>
        <p><Link href={answersPath}>Back to Answers</Link></p>
        <h1>Search Multirrupt Answers</h1>
        <AnswersSearchForm query={query} />
        {query ? <p>{results.length} {results.length === 1 ? "result" : "results"} for “{query}”</p> : null}
        <ol>{results.map((result) => (
          <li key={result.path + result.title}><Link href={result.path}>{result.title}</Link> <small>· {result.section}</small></li>
        ))}</ol>
      </div>
    </main>
  );
}
