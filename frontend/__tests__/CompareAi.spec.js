/**
 * Compare page > "Compare with Claude": overview of differences, then
 * questions answered record by record.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

jest.mock("axios");
import axios from "axios";

import AuthContext from "../Context/Auth/authContext";
import CompareAi from "../components/Compare/CompareAi";
import { buildCompareBody, compareAiError, saveCachedOverview } from "../Utils/compareAi";

const A = "a".repeat(24);
const B = "b".repeat(24);
const TITLES = { [A]: "Spin defects in MgO", [B]: "Divacancies in SiC" };

const OVERVIEW = {
  mode: "overview",
  summary: "Both study spin defects with hybrid DFT.",
  similarities: ["Plane-wave DFT"],
  differences: [{ aspect: "Functional", values: [
    { id: A, value: "PBE0", evidence: "calculation details" },
    { id: B, value: "HSE06", evidence: "scf.in input_dft" },
  ] }],
  caveats: [],
  sources: [{ id: A, title: TITLES[A], files_read: ["scf.in"] }, { id: B, title: TITLES[B], files_read: [] }],
  model: "us.anthropic.claude-opus-4-6-v1",
};

const ANSWER = {
  mode: "question",
  answer: "MgO used 1e-10 Ry; SiC does not give it.",
  per_record: [
    { id: A, answer: "1e-10 Ry", evidence: "scf.in: conv_thr = 1.0d-10", found: true },
    { id: B, answer: "Not given in the data read.", evidence: "", found: false },
  ],
  caveats: [],
  sources: [],
};

const renderPanel = (authenticated = true) =>
  render(
    <AuthContext.Provider value={{ authenticated }}>
      <CompareAi ids={[A, B]} titles={TITLES} loginHref="/login?next=%2Fcompare" />
    </AuthContext.Provider>
  );

beforeEach(() => {
  axios.post.mockReset();
  window.sessionStorage.clear();
});

describe("Compare with Claude", () => {
  it("is off until the reader turns it on, even with consent given", () => {
    window.sessionStorage.setItem("qresp:artifactSearch:aiConsent", "1");
    renderPanel();
    expect(screen.getByText(/Nothing is sent to Claude until you ask/)).toBeInTheDocument();
    expect(screen.queryByTestId("compare-ai-summarize")).not.toBeInTheDocument();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("asks a signed-out reader to sign in and sends nothing", async () => {
    renderPanel(false);
    await userEvent.setup().click(screen.getByTestId("compare-ai-enable"));
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Fcompare");
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("summarizes after consent, then answers a question per record", async () => {
    const user = userEvent.setup();
    axios.post.mockResolvedValueOnce({ data: OVERVIEW }).mockResolvedValueOnce({ data: ANSWER });
    renderPanel();
    await user.click(screen.getByTestId("compare-ai-enable"));
    expect(screen.getByTestId("compare-ai-start")).toBeDisabled();
    expect(axios.post).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("compare-ai-consent"));
    await user.click(screen.getByTestId("compare-ai-start"));

    const overview = await screen.findByTestId("compare-ai-overview");
    expect(axios.post).toHaveBeenCalledWith("/api/assist/compare-records", { consent: true, ids: [A, B] });
    expect(within(overview).getByText("Both study spin defects with hybrid DFT.")).toBeInTheDocument();
    expect(within(overview).getByText("HSE06")).toBeInTheDocument();
    expect(within(overview).getByText(/Spin defects in MgO \(scf\.in\)/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Ask Claude about these records"), "Which energy convergence threshold?");
    await user.click(screen.getByTestId("compare-ai-ask"));
    const turn = await screen.findByTestId("compare-ai-turn");
    await within(turn).findByText("1e-10 Ry");
    expect(axios.post).toHaveBeenLastCalledWith("/api/assist/compare-records", {
      consent: true, ids: [A, B], question: "Which energy convergence threshold?", history: [],
    });
    expect(within(turn).getByText("Evidence: scf.in: conv_thr = 1.0d-10")).toBeInTheDocument();
    expect(within(turn).getByText("Not found in the data read")).toBeInTheDocument();
  });

  it("summarizes only when asked, reusing this session's overview", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem("qresp:artifactSearch:aiConsent", "1");
    saveCachedOverview([A, B], OVERVIEW);
    renderPanel();
    await user.click(screen.getByTestId("compare-ai-enable"));
    expect(screen.queryByTestId("compare-ai-overview")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("compare-ai-summarize"));
    expect(await screen.findByTestId("compare-ai-overview")).toBeInTheDocument();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("explains a reached limit", async () => {
    window.sessionStorage.setItem("qresp:artifactSearch:aiConsent", "1");
    axios.post.mockRejectedValue({ response: { status: 429, data: { error: "Daily limit reached." } } });
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByTestId("compare-ai-enable"));
    await user.click(screen.getByTestId("compare-ai-summarize"));
    expect(await screen.findByText("Daily limit reached.")).toBeInTheDocument();
  });
});

describe("compare request", () => {
  it("sends the last turns as history, clipped", () => {
    const thread = [1, 2, 3, 4].map((n) => ({ question: `q${n}`, result: { answer: `a${n}` } }));
    const body = buildCompareBody([A, B], "  next   question ", thread);
    expect(body.question).toBe("next question");
    expect(body.history).toEqual([
      { question: "q2", answer: "a2" }, { question: "q3", answer: "a3" }, { question: "q4", answer: "a4" },
    ]);
    expect(buildCompareBody([A, B], "")).toEqual({ consent: true, ids: [A, B] });
    expect(compareAiError({ response: { status: 401 } })).toMatch(/Sign in/);
  });
});
