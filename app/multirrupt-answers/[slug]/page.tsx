import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  answers, answersOrigin, answersPath, answerPath, answerCategories, answerParagraphParts, relatedAnswers,
} from "@/lib/answers";
import styles from "../reading.module.css";

type RouteProps = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return answers.map(({ slug }) => ({ slug }));
}

function findAnswer(slug: string) {
  const answer = answers.find((item) => item.slug === slug);
  if (!answer) notFound();
  return answer;
}

function describe(paragraph: string) {
  const text = answerParagraphParts(paragraph).map((part) => part.text).join("");
  return text.length <= 165 ? text : `${text.slice(0, 162).replace(/\s+\S*$/, "")}…`;
}

export async function generateMetadata({ params }: RouteProps): Promise<Metadata> {
  const answer = findAnswer((await params).slug);
  const canonical = answersOrigin + answerPath(answer);
  const title = `${answer.question} | Multirrupt Answers`;
  const description = describe(answer.paragraphs[0]);
  return {
    title, description,
    alternates: { canonical },
    openGraph: { type: "article", url: canonical, title, description, siteName: "Multirrupt Answers" },
  };
}

export default async function AnswerPage({ params }: RouteProps) {
  const answer = findAnswer((await params).slug);
  const category = answerCategories.find(({ prefix }) => answer.id.startsWith(prefix))!;
  const canonical = answersOrigin + answerPath(answer);
  const structured = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: answer.question,
    description: describe(answer.paragraphs[0]),
    mainEntityOfPage: canonical,
    inLanguage: "en-AU",
    articleSection: category.title,
    publisher: { "@type": "Organization", name: "Multirrupt", url: answersOrigin },
  };
  return (
    <main>
      <article className={styles.article}>
        <nav aria-label="Answers breadcrumb" className={styles.breadcrumb}>
          <Link href={answersPath}>Answers</Link>
          <Link href={`${answersPath}#${category.id}`}>{category.title}</Link>
        </nav>
        <h1>{answer.question}</h1>
        {answer.paragraphs.map((paragraph, index) => (
          <p key={index}>
            {answerParagraphParts(paragraph).map((part, partIndex) => (
              part.href ? <Link key={partIndex} href={part.href}>{part.text}</Link> : part.text
            ))}
          </p>
        ))}
        <aside aria-labelledby="related-answers">
          <h2 id="related-answers">Related answers</h2>
          <ul>{relatedAnswers(answer).map((item) => <li key={item.id}><Link href={answerPath(item)}>{item.question}</Link></li>)}</ul>
          <p><Link href={`${answersPath}#what-is-reader-side-analysis`}>What is reader-side analysis?</Link></p>
          {category.prefix === "A" ? <p><Link href="/commercial">Multirrupt Commercial</Link></p> : null}
          {category.prefix === "C" ? <p><Link href="/reader-side">Reader Side by Multirrupt</Link></p> : null}
        </aside>
      </article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }} />
    </main>
  );
}
