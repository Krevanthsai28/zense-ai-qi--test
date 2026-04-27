/**
 * RIA Feedback Service
 * Stores user feedback (thumbs up/down + optional correction) in localStorage.
 * Provides recent negative feedback as context for future RIA requests.
 */

const STORAGE_KEY = "zenseai_ria_feedback";
const MAX_FEEDBACK = 200;

export type FeedbackRating = "positive" | "negative";

export interface RiaFeedback {
  id: string;
  rating: FeedbackRating;
  /** The user's original question */
  userMessage: string;
  /** RIA's response that was rated */
  assistantMessage: string;
  /** Optional correction / suggestion from the user */
  correction?: string;
  /** Page context when feedback was given */
  pageContext?: string;
  timestamp: string;
}

function generateId(): string {
  return `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Get all stored feedback */
export function getAllFeedback(): RiaFeedback[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/** Save a feedback entry */
export function saveFeedback(
  rating: FeedbackRating,
  userMessage: string,
  assistantMessage: string,
  correction?: string,
  pageContext?: string,
): RiaFeedback {
  const entry: RiaFeedback = {
    id: generateId(),
    rating,
    userMessage,
    assistantMessage,
    correction: correction?.trim() || undefined,
    pageContext,
    timestamp: new Date().toISOString(),
  };

  const all = getAllFeedback();
  all.push(entry);

  // Keep only the most recent entries
  const trimmed = all.slice(-MAX_FEEDBACK);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));

  return entry;
}

/** Update the correction text on an existing feedback entry */
export function updateFeedbackCorrection(id: string, correction: string): void {
  const all = getAllFeedback();
  const entry = all.find((f) => f.id === id);
  if (entry) {
    entry.correction = correction.trim() || undefined;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  }
}

/**
 * Get recent negative feedback as context hints for RIA.
 * Returns a compact summary string to inject into the system prompt.
 */
export function getRecentCorrections(limit = 5): string {
  const all = getAllFeedback();
  const negatives = all
    .filter((f) => f.rating === "negative" && f.correction)
    .slice(-limit);

  if (negatives.length === 0) return "";

  const lines = negatives.map(
    (f) =>
      `- When asked "${f.userMessage.slice(0, 80)}", user corrected: "${f.correction!.slice(0, 150)}"`,
  );

  return `\n\nUser feedback from previous conversations (use to improve your responses):\n${lines.join("\n")}`;
}

/** Get feedback stats */
export function getFeedbackStats(): { total: number; positive: number; negative: number } {
  const all = getAllFeedback();
  return {
    total: all.length,
    positive: all.filter((f) => f.rating === "positive").length,
    negative: all.filter((f) => f.rating === "negative").length,
  };
}
