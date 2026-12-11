// The research assistant (roadmap Idea 5, POST /api/assist/chat). The answer
// streams as newline-delimited JSON events: start, status, tool, ping,
// answer, error, done. Everything here is pure or takes its I/O as
// arguments, so it is tested without a browser.

export const ASSISTANT_PATH = "/api/assist/chat";
export const MAX_MESSAGE_CHARS = 1500;
const MAX_HISTORY = 4;

export const EXAMPLE_QUESTIONS = [
  "I want the effective phonon frequency of a defect from a configuration coordinate diagram. Which records did this, and which scripts did they use?",
  "Which records used WEST for GW calculations, and where are their input files?",
  "I need to converge a Qbox ground state for a large supercell. Show me curated inputs I can adapt.",
  "Which curated scripts plot a band structure, and what data do they read?",
];

export const RECORD_QUESTIONS = [
  "Summarize what this record contains and how its figures were produced.",
  "Which script produced each figure, and what data did it read?",
  "Walk me through the workflow so I can reproduce the main result.",
];

// One id per conversation, made in the browser; the server logs token
// counts under it (never the text) and caps its length.
export const newConversationId = () => {
  const random =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, "")
      : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  return `c-${random.slice(0, 30)}`;
};

// Earlier turns sent as context: the question and the answer's summary only.
export const historyFromTurns = (turns = []) =>
  turns
    .filter((t) => t && t.result && t.result.answer)
    .slice(-MAX_HISTORY)
    .map((t) => ({ question: t.question, answer: t.result.answer }));

export const buildChatBody = ({ message, conversationId, turns = [], recordId = "", includePrivate = false }) => {
  const body = {
    consent: true,
    message: String(message || "").trim().slice(0, MAX_MESSAGE_CHARS),
    conversation_id: conversationId,
    history: historyFromTurns(turns),
  };
  if (recordId) body.record_id = recordId;
  if (includePrivate) body.include_private = true;
  return body;
};

// Complete lines become events; a partial last line is kept for the next chunk.
export const parseNdjson = (buffer) => {
  const lines = String(buffer || "").split("\n");
  const rest = lines.pop();
  const events = [];
  lines.forEach((line) => {
    if (!line.trim()) return;
    try {
      events.push(JSON.parse(line));
    } catch (e) {
      // A garbled line is skipped; the stream goes on.
    }
  });
  return { events, rest };
};

export const chatError = (status, reason) => {
  if (status === 401) return "Sign in to use the research assistant.";
  if (status === 403) return reason || "Your session expired. Reload the page and try again.";
  if (status === 404 && reason) return reason;
  if (status === 404) return "This Qresp server does not offer the research assistant yet.";
  if (status === 429) return reason || "You have reached today's AI limit. Please try again tomorrow.";
  if (status === 503) return reason || "The research assistant is not available on this server right now.";
  if (status === 504) return reason || "The assistant took too long. Try a narrower question.";
  return reason || "The assistant could not answer. Please try again.";
};

// POST the question and call onEvent for every event as it arrives.
// Resolves when the stream ends; rejects with {status, message, limitReached}
// when the server refuses before streaming.
export const streamChat = async ({ body, csrfToken, onEvent, fetchImpl, signal }) => {
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(ASSISTANT_PATH, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/x-ndjson",
      ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    let data = {};
    try {
      data = await res.json();
    } catch (e) {
      data = {};
    }
    const error = new Error(chatError(res.status, data.error));
    error.status = res.status;
    error.limitReached = Boolean(data.limit_reached);
    throw error;
  }
  if (!res.body || !res.body.getReader) {
    // No streaming support: read it all at once.
    const { events, rest } = parseNdjson(`${await res.text()}\n`);
    events.forEach(onEvent);
    return rest;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseNdjson(buffer);
    buffer = parsed.rest;
    parsed.events.forEach(onEvent);
  }
  const { events } = parseNdjson(`${buffer}\n`);
  events.forEach(onEvent);
  return "";
};

// What a Source line shows: record | artifact | file.
export const sourceParts = (citation) =>
  [citation.record_title || "Untitled record", citation.artifact_label, citation.path].filter(Boolean);

export const citationsFor = (refs, citations) =>
  (refs || []).map((ref) => (citations || []).find((c) => c.ref === ref)).filter(Boolean);

// Tool calls shown while the answer is being written, without repeats.
export const addProgress = (progress, event) => {
  if (!event || (event.type !== "tool" && event.type !== "status")) return progress;
  const text = event.type === "tool" ? event.label : event.text;
  if (!text || progress[progress.length - 1] === text) return progress;
  return [...progress, text].slice(-12);
};

export const tokensLabel = (usage) => {
  if (!usage || !usage.conversation_limit) return "";
  const pct = Math.min(100, Math.round((100 * usage.conversation_tokens) / usage.conversation_limit));
  return `${pct}% of this conversation's length limit used`;
};

// Link from a record page; the title is only shown until the server's own
// title arrives with the first answer.
export const assistantHref = (recordId, title) => {
  const params = new URLSearchParams({ record: String(recordId || "") });
  const t = String(title || "").replace(/\s+/g, " ").trim().slice(0, 160);
  if (t) params.set("title", t);
  return `/assistant?${params.toString()}`;
};
