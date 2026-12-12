import entries from "./commercial-answers.json";

export const answersPath = "/multirrupt-answers";
export const answersOrigin = "https://www.multirrupt.ai";

export const answerCategories = [
  { prefix: "A", id: "multirrupt-commercial", title: "Multirrupt Commercial" },
  { prefix: "B", id: "commercial-strategy-and-performance", title: "Commercial Strategy and Performance" },
  { prefix: "C", id: "reader-side-intelligence", title: "Reader Side Intelligence" },
] as const;

export const answers = entries;
export type Answer = (typeof answers)[number];

export function answerPath(answer: Answer) {
  return `${answersPath}/${answer.slug}`;
}

const relatedIds: Record<string, string[]> = {
  A1: ["C1", "B5", "B6"], A2: ["B6", "B9", "A5"], A3: ["A1", "B4", "B10"],
  A4: ["A2", "A3", "A5"], A5: ["A2", "A3", "B6"],
  B1: ["B2", "B6", "C1"], B2: ["B3", "B4", "C4"], B3: ["B2", "B6", "B10"],
  B4: ["B3", "B6", "B10"], B5: ["C1", "A1", "C4"], B6: ["B1", "B4", "B9", "B10"],
  B7: ["B8", "C3", "C4", "C5"], B8: ["B7", "C1", "C3"], B9: ["B6", "A2", "C2"],
  B10: ["B3", "B4", "B6"], C1: ["A1", "B5", "B6", "C4", "B8"],
  C2: ["B6", "B9", "A1", "B4"], C3: ["B7", "C4", "C5"], C4: ["B7", "C1", "C3"],
  C5: ["B7", "C3", "C4"],
};

export function relatedAnswers(answer: Answer) {
  return (relatedIds[answer.id] ?? []).flatMap((id) => {
    const related = answers.find((candidate) => candidate.id === id);
    return related ? [related] : [];
  });
}

const links = {
  "https://www.multirrupt.ai/commercial": "/commercial",
  "https://www.multirrupt.ai/reader-side": "/reader-side",
};

export function answerParagraphParts(paragraph: string) {
  return paragraph.split(/(\[[^\]]+\]\(https:\/\/www\.multirrupt\.ai\/(?:commercial|reader-side)\))/g)
    .filter(Boolean)
    .map((text) => {
      const match = text.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      return match ? { text: match[1], href: links[match[2] as keyof typeof links] } : { text };
    });
}
