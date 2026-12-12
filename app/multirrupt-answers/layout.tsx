import { answersFooter, answersHeader, answersStyle } from "./legacy";

export default function AnswersLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: answersStyle }} />
      <div dangerouslySetInnerHTML={{ __html: answersHeader }} />
      {children}
      <div dangerouslySetInnerHTML={{ __html: answersFooter }} />
    </>
  );
}
