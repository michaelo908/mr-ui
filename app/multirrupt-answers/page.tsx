import type { Metadata } from "next";
import Link from "next/link";
import { answerCategories, answerPath, answers, answersOrigin, answersPath } from "@/lib/answers";
import { legacyBody, legacyIndex } from "./legacy";
import { AnswersSearchForm } from "./search-form";
import styles from "./reading.module.css";

export const metadata: Metadata = {
  title: "Multirrupt Answers",
  description: "An open reference on Multirrupt, commercial strategy and performance, and the principles and practical applications of Reader Side Intelligence.",
  alternates: { canonical: answersOrigin + answersPath },
};

const indexStart = legacyIndex.indexOf('<h2 id="answers-index"');

export default function Page() {
  return (
    <main>
      <div dangerouslySetInnerHTML={{ __html: legacyIndex.slice(0, indexStart) }} />
      <p>Reader Side Intelligence examines how narrative construction shapes understanding and commercial decisions. Multirrupt applies this discipline through its analytical tools and commercial practice. The ideas in Answers are freely accessible and can be applied independently.</p>
      <AnswersSearchForm />
      <div dangerouslySetInnerHTML={{ __html: legacyIndex.slice(indexStart) }} />
      <nav aria-label="New Answers subject areas" className={styles.categories}>
        {answerCategories.map(({ id, title }) => <a key={id} href={`#${id}`}>{title}</a>)}
      </nav>
      {answerCategories.map(({ id, title, prefix }) => (
        <section key={id} aria-labelledby={id} className={styles.category}>
          <h2 id={id}>{title}</h2>
          <ul>
            {answers.filter((answer) => answer.id.startsWith(prefix)).map((answer) => (
              <li key={answer.id}><Link href={answerPath(answer)}>{answer.question}</Link></li>
            ))}
          </ul>
        </section>
      ))}
      <div dangerouslySetInnerHTML={{ __html: legacyBody }} />
    </main>
  );
}
