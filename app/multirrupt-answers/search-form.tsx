import { answersPath } from "@/lib/answers";
import styles from "./reading.module.css";

export function AnswersSearchForm({ query = "" }: { query?: string }) {
  return (
    <form action={`${answersPath}/search`} method="get" role="search" className={styles.search}>
      <label htmlFor="answers-search">Search Multirrupt Answers</label>
      <div>
        <input id="answers-search" type="search" name="q" defaultValue={query} maxLength={120} required />
        <button type="submit">Search</button>
      </div>
    </form>
  );
}
