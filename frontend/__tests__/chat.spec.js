/**
 * Research assistant (roadmap Idea 5): request body, NDJSON stream parsing,
 * errors and the small helpers the chat panel uses.
 */
import {
  addProgress,
  assistantHref,
  buildChatBody,
  chatError,
  citationsFor,
  historyFromTurns,
  newConversationId,
  parseNdjson,
  sourceParts,
  streamChat,
  tokensLabel,
} from "../Utils/chat";

// jsdom has no TextDecoder: chunks are strings here and "decoding" returns them.
class FakeDecoder {
  decode(value) {
    return value || "";
  }
}

const streamingResponse = (chunks) => {
  let i = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length ? { value: chunks[i++], done: false } : { value: undefined, done: true }),
      }),
    },
  };
};

describe("chat utils", () => {
  it("makes conversation ids the server accepts", () => {
    const id = newConversationId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(newConversationId()).not.toEqual(id);
  });

  it("sends only answered turns, the last four, as history", () => {
    const turns = Array.from({ length: 6 }, (_, i) => ({ question: `q${i}`, result: { answer: `a${i}` } }));
    turns.push({ question: "pending", result: null });
    expect(historyFromTurns(turns)).toEqual([
      { question: "q2", answer: "a2" },
      { question: "q3", answer: "a3" },
      { question: "q4", answer: "a4" },
      { question: "q5", answer: "a5" },
    ]);
  });

  it("builds the request body", () => {
    expect(buildChatBody({ message: "  How?  ", conversationId: "c-123456789" })).toEqual({
      consent: true, message: "How?", conversation_id: "c-123456789", history: [],
    });
    const body = buildChatBody({ message: "x".repeat(2000), conversationId: "c-1", recordId: "a".repeat(24),
      includePrivate: true });
    expect(body.message).toHaveLength(1500);
    expect(body.record_id).toBe("a".repeat(24));
    expect(body.include_private).toBe(true);
  });

  it("parses complete lines and keeps the partial one", () => {
    const { events, rest } = parseNdjson('{"type":"start"}\n\nnot json\n{"type":"tool","label":"Sea');
    expect(events).toEqual([{ type: "start" }]);
    expect(rest).toBe('{"type":"tool","label":"Sea');
  });

  it("explains refusals", () => {
    expect(chatError(401)).toMatch(/sign in/i);
    expect(chatError(429, "Conversation full")).toBe("Conversation full");
    expect(chatError(404)).toMatch(/does not offer/);
    expect(chatError(500)).toMatch(/could not answer/);
  });

  it("formats sources and finds a step's citations", () => {
    const c1 = { ref: "C1", record_title: "CCD paper", artifact_label: "Fig. 3", path: "scripts/plot_ccd.py" };
    expect(sourceParts(c1)).toEqual(["CCD paper", "Fig. 3", "scripts/plot_ccd.py"]);
    expect(sourceParts({ ref: "C2" })).toEqual(["Untitled record"]);
    expect(citationsFor(["C1", "C9"], [c1])).toEqual([c1]);
  });

  it("lists progress without repeats", () => {
    let p = addProgress([], { type: "status", text: "Thinking" });
    p = addProgress(p, { type: "status", text: "Thinking" });
    p = addProgress(p, { type: "tool", label: "Searching records: phonons" });
    p = addProgress(p, { type: "ping" });
    expect(p).toEqual(["Thinking", "Searching records: phonons"]);
  });

  it("shows how much of the conversation limit is used", () => {
    expect(tokensLabel({ conversation_tokens: 100000, conversation_limit: 400000 })).toMatch(/25%/);
    expect(tokensLabel(null)).toBe("");
  });

  it("links from a record page", () => {
    expect(assistantHref("a".repeat(24), "  CCD   paper ")).toBe(`/assistant?record=${"a".repeat(24)}&title=CCD+paper`);
  });
});

describe("streamChat", () => {
  it("delivers events as chunks arrive, across chunk boundaries", async () => {
    const saved = global.TextDecoder;
    global.TextDecoder = FakeDecoder;
    const fetchImpl = jest.fn().mockResolvedValue(
      streamingResponse(['{"type":"start"}\n{"type":"to', 'ol","label":"x"}\n', '{"type":"done"}'])
    );
    const seen = [];
    await streamChat({ body: { message: "hi" }, csrfToken: "tok", onEvent: (e) => seen.push(e.type), fetchImpl });
    global.TextDecoder = saved;
    expect(seen).toEqual(["start", "tool", "done"]);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/assist/chat");
    expect(init.method).toBe("POST");
    expect(init.headers["X-CSRF-Token"]).toBe("tok");
    expect(JSON.parse(init.body)).toEqual({ message: "hi" });
  });

  it("reads the whole body when streaming is unavailable", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true, status: 200, body: null, text: async () => '{"type":"answer"}\n{"type":"done"}',
    });
    const seen = [];
    await streamChat({ body: {}, onEvent: (e) => seen.push(e.type), fetchImpl });
    expect(seen).toEqual(["answer", "done"]);
  });

  it("rejects with the server's reason before streaming", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false, status: 429, json: async () => ({ error: "This conversation has reached its length limit.",
        limit_reached: true }),
    });
    await expect(streamChat({ body: {}, onEvent: jest.fn(), fetchImpl })).rejects.toMatchObject({
      status: 429, limitReached: true, message: "This conversation has reached its length limit.",
    });
  });
});
