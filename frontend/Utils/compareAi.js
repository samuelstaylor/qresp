// Claude on the Compare page (POST /api/assist/compare-records): an overview
// of how the records differ, then questions answered per record.

export const EXAMPLE_QUESTIONS = [
  "What SCF energy convergence threshold did each calculation use?",
  "Which k-point sampling and plane-wave cutoff did each use?",
  "How large were the supercells, and how many atoms?",
  "Which exchange-correlation functional and pseudopotentials were used?",
];

export const MAX_QUESTION_CHARS = 500;
const MAX_HISTORY = 3;

// The request: the ids, and for a question the last few turns as context.
export const buildCompareBody = (ids, question, thread = []) => {
  const body = { consent: true, ids: [...ids] };
  const q = String(question || "").replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION_CHARS);
  if (q) {
    body.question = q;
    body.history = thread
      .filter((turn) => turn && turn.result)
      .slice(-MAX_HISTORY)
      .map((turn) => ({ question: turn.question, answer: turn.result.answer || "" }));
  }
  return body;
};

export const compareAiError = (err) => {
  const res = err && err.response;
  const status = res && res.status;
  const reason = res && res.data && res.data.error;
  if (status === 401) return "Sign in to ask Claude about these records.";
  if (status === 404) return "This Qresp server does not offer AI comparison yet. If it was just updated, the backend needs a restart.";
  if (status === 429) return reason || "You have reached today's AI limit. Please try again tomorrow.";
  if (status === 503) return reason || "Claude is not available on this server right now.";
  return reason || "Claude could not answer. Please try again.";
};

// One overview per set of records per browser session: reopening the same
// comparison does not spend another AI request.
const cacheKey = (ids) => `qresp:compareAi:overview:${[...ids].sort().join(",")}`;

export const readCachedOverview = (ids) => {
  try {
    const raw = window.sessionStorage.getItem(cacheKey(ids));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
};

export const saveCachedOverview = (ids, overview) => {
  try {
    window.sessionStorage.setItem(cacheKey(ids), JSON.stringify(overview));
  } catch (e) {
    // No storage: the overview is asked for again next time.
  }
};
