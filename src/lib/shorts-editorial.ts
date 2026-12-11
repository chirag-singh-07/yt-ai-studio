export const MIN_SHORT_SECONDS = 15;
export const MAX_SHORT_SECONDS = 50;

export const editorialStyles = {
  motivation: { label: "Motivation", direction: "Write a direct, encouraging reminder with an earned, memorable payoff." },
  love: { label: "Love", direction: "Write warmly about care, patience, or connection, grounded in a small human detail." },
  success: { label: "Success", direction: "Explore progress or achievement through a concrete habit or choice." },
  "hard-work": { label: "Hard work", direction: "Celebrate consistency and unseen effort, with room for rest and perspective." },
  discipline: { label: "Discipline", direction: "Focus on keeping a small promise to yourself, even when motivation fades." },
  mindset: { label: "Mindset", direction: "Offer a thoughtful shift in perspective on confidence, setbacks, or resilience." },
  general: { label: "General / educational", direction: "Explain the subject simply through a clear hook and useful takeaway." },
};

export type EditorialStyle = keyof typeof editorialStyles;

export function isEditorialStyle(value: unknown): value is EditorialStyle {
  return typeof value === "string" && Object.hasOwn(editorialStyles, value);
}

export function inferEditorialStyle(category: string, title: string): EditorialStyle {
  const categoryKey = category.trim().toLowerCase().replace(/\s+/g, "-");
  if (isEditorialStyle(categoryKey)) return categoryKey;
  const subject = `${category} ${title}`.toLowerCase();
  if (/\b(love|relationships?|heartbreak|self-love)\b/.test(subject)) return "love";
  if (/\b(hard[ -]?work|effort|work ethic|persistence)\b/.test(subject)) return "hard-work";
  if (/\b(success|achievement|ambition|goals)\b/.test(subject)) return "success";
  if (/\b(discipline|consistency|habits|self-control)\b/.test(subject)) return "discipline";
  if (/\b(mindset|confidence|resilience|self-worth|growth)\b/.test(subject)) return "mindset";
  if (/\b(motivation|motivational|inspiration|inspirational|encouragement)\b/.test(subject)) return "motivation";
  return "general";
}
