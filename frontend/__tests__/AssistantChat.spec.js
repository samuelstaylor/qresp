/**
 * Research assistant panel: sign-in and consent gates, the verify banner,
 * streamed progress, Source boxes, "AI suggestion" badges, uncited flags,
 * record context and the conversation limit.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

jest.mock("axios");
import axios from "axios";

import AuthContext from "../Context/Auth/authContext";
import AssistantChat from "../components/Assistant/AssistantChat";

const A = "a".repeat(24);

const ANSWER = {
  answer: "The CCD record computed the effective phonon frequency from a 1D configuration coordinate diagram.",
  steps: [
    { text: "Start from its CCD plotting script.", citations: ["C1"], uncited: false },
    { text: "Change the masses for your defect.", citations: [], uncited: true },
  ],
  citations: [{
    ref: "C1", record_id: A, record_title: "Carbon defects in hBN", record_url: `/paperdetails/${A}`,
    artifact_id: "s1", artifact_label: "plot_ccd.py", path: "scripts/ccd/plot_ccd.py",
    file_url: "https://notebook.rcc.uchicago.edu/files/hbn/scripts/ccd/plot_ccd.py", note: "Fits the parabolas",
    path_verified: true,
  }],
  ai_suggestions: [{ title: "Adapted script", text: "Replace the displacements.", code: "import numpy as np",
    language: "python", based_on: ["C1"] }],
  related_records: [],
  follow_ups: ["Which functional did they use?"],
  rejected_citations: 1,
  uncited: false,
};

const lines = (events) => events.map((e) => JSON.stringify(e)).join("\n");

const fetchWith = (events) =>
  jest.fn().mockResolvedValue({ ok: true, status: 200, body: null, text: async () => lines(events) });

const renderChat = ({ authenticated = true, fetchImpl, recordId, recordTitle } = {}) =>
  render(
    <AuthContext.Provider value={{ authenticated }}>
      <AssistantChat loginHref="/login?next=%2Fassistant" fetchImpl={fetchImpl} recordId={recordId}
        recordTitle={recordTitle} />
    </AuthContext.Provider>
  );

const consent = () => window.sessionStorage.setItem("qresp:artifactSearch:aiConsent", "1");

beforeEach(() => {
  window.sessionStorage.clear();
  axios.get.mockResolvedValue({ data: { csrf_token: "tok" } });
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
});

afterEach(() => jest.resetAllMocks());

describe("Research assistant", () => {
  it("asks visitors to sign in and sends nothing", () => {
    const fetchImpl = jest.fn();
    renderChat({ authenticated: false, fetchImpl });
    expect(screen.getByTestId("assistant-signin")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/login?next=%2Fassistant");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("needs consent before the chat opens", async () => {
    const user = userEvent.setup();
    renderChat();
    const start = screen.getByTestId("assistant-consent-start");
    expect(start).toBeDisabled();
    await user.click(screen.getByTestId("assistant-consent-box"));
    await user.click(start);
    expect(await screen.findByTestId("assistant-chat")).toBeInTheDocument();
    expect(screen.getByTestId("assistant-verify-banner")).toHaveTextContent(/verify before running/i);
  });

  it("streams an answer with sources, badges and flags", async () => {
    consent();
    const user = userEvent.setup();
    const fetchImpl = fetchWith([
      { type: "start", conversation_id: "c-1", record: null },
      { type: "status", text: "Thinking" },
      { type: "tool", name: "search_records", label: "Searching records: phonons" },
      { type: "answer", answer: ANSWER, model: "us.anthropic.claude-opus-4-6-v1",
        usage: { tool_calls: 3, conversation_tokens: 40000, conversation_limit: 400000 } },
      { type: "done" },
    ]);
    renderChat({ fetchImpl });
    await user.type(screen.getByLabelText("Ask the research assistant"), "effective phonon frequency");
    await user.click(screen.getByTestId("assistant-send"));

    const answer = await screen.findByTestId("assistant-answer");
    expect(answer).toHaveTextContent(/effective phonon frequency/);
    const source = within(answer).getByTestId("assistant-source");
    expect(source).toHaveTextContent("[C1] Source:");
    expect(within(source).getByRole("link", { name: "Carbon defects in hBN" })).toHaveAttribute(
      "href", `/paperdetails/${A}`);
    expect(within(source).getByRole("link", { name: "scripts/ccd/plot_ccd.py" })).toHaveAttribute(
      "href", ANSWER.citations[0].file_url);
    expect(screen.getAllByTestId("assistant-step-uncited")).toHaveLength(1);
    expect(screen.getByTestId("ai-suggestion-badge")).toHaveTextContent("AI suggestion");
    expect(screen.getByText("import numpy as np")).toBeInTheDocument();
    expect(screen.getByText(/Adapted by Claude from C1/)).toBeInTheDocument();
    expect(screen.getByText(/One citation pointed at something/)).toBeInTheDocument();
    expect(screen.queryByTestId("assistant-uncited")).not.toBeInTheDocument();
    expect(screen.getByText(/10% of this conversation/)).toBeInTheDocument();

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body).toMatchObject({ consent: true, message: "effective phonon frequency", history: [] });
    expect(body.conversation_id).toMatch(/^c-/);
    expect(fetchImpl.mock.calls[0][1].headers["X-CSRF-Token"]).toBe("tok");
  });

  it("flags an answer with no curated source", async () => {
    consent();
    const user = userEvent.setup();
    const fetchImpl = fetchWith([
      { type: "answer", answer: { ...ANSWER, citations: [], steps: [], rejected_citations: 0, uncited: true } },
      { type: "done" },
    ]);
    renderChat({ fetchImpl });
    await user.type(screen.getByLabelText("Ask the research assistant"), "something nobody curated");
    await user.click(screen.getByTestId("assistant-send"));
    expect(await screen.findByTestId("assistant-uncited")).toHaveTextContent(/treat all of it as an AI suggestion/);
  });

  it("sends follow-ups with history and the private opt-in", async () => {
    consent();
    const user = userEvent.setup();
    const fetchImpl = fetchWith([{ type: "answer", answer: ANSWER }, { type: "done" }]);
    renderChat({ fetchImpl });
    await user.click(screen.getByTestId("assistant-private"));
    await user.type(screen.getByLabelText("Ask the research assistant"), "first question");
    await user.click(screen.getByTestId("assistant-send"));
    await screen.findByTestId("assistant-answer");
    await user.click(screen.getByText("Which functional did they use?"));
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    const second = JSON.parse(fetchImpl.mock.calls[1][1].body);
    expect(second.message).toBe("Which functional did they use?");
    expect(second.history).toEqual([{ question: "first question", answer: ANSWER.answer }]);
    expect(second.include_private).toBe(true);
    expect(second.conversation_id).toBe(JSON.parse(fetchImpl.mock.calls[0][1].body).conversation_id);
  });

  it("asks about one record when opened from a record page", async () => {
    consent();
    const user = userEvent.setup();
    const fetchImpl = fetchWith([
      { type: "start", record: { id: A, title: "Carbon defects in hBN" } },
      { type: "answer", answer: ANSWER },
      { type: "done" },
    ]);
    renderChat({ fetchImpl, recordId: A, recordTitle: "Carbon defects" });
    expect(screen.getByTestId("assistant-about")).toHaveTextContent("About: Carbon defects");
    await user.click(screen.getByText(/Summarize what this record contains/));
    await screen.findByTestId("assistant-answer");
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).record_id).toBe(A);
    expect(screen.getByTestId("assistant-about")).toHaveTextContent("About: Carbon defects in hBN");
  });

  it("shows errors and the conversation limit", async () => {
    consent();
    const user = userEvent.setup();
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: false, status: 429,
      json: async () => ({ error: "This conversation has reached its length limit.", limit_reached: true }),
    });
    renderChat({ fetchImpl });
    await user.type(screen.getByLabelText("Ask the research assistant"), "another question");
    await user.click(screen.getByTestId("assistant-send"));
    expect(await screen.findByTestId("assistant-limit")).toBeInTheDocument();
    expect(screen.queryByLabelText("Ask the research assistant")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("assistant-new"));
    expect(screen.getByLabelText("Ask the research assistant")).toBeInTheDocument();
  });

  it("shows a streamed error event", async () => {
    consent();
    const user = userEvent.setup();
    renderChat({ fetchImpl: fetchWith([{ type: "error", error: "The AI provider returned an error." },
      { type: "done" }]) });
    await user.type(screen.getByLabelText("Ask the research assistant"), "a question");
    await user.click(screen.getByTestId("assistant-send"));
    expect(await screen.findByText("The AI provider returned an error.")).toBeInTheDocument();
  });
});
