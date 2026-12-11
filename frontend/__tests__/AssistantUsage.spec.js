/**
 * Admin > Research Assistant Usage: token counts and estimated cost.
 */
import { render, screen } from "@testing-library/react";

jest.mock("axios");
import axios from "axios";

import AssistantUsage, { money, tokens } from "../components/Account/AssistantUsage";

const DATA = {
  days: 30, since: "2026-11-12", note: "Token counts only; questions and answers are never stored.",
  prices: { input_per_million: 5, output_per_million: 25 }, conversation_limit: 400000,
  totals: { conversations: 2, turns: 3, tool_calls: 9, input_tokens: 1200000, output_tokens: 100000, failures: 0,
    estimated_cost_usd: 8.5 },
  per_day: [{ day: "2026-12-11", conversations: 2, turns: 3, tool_calls: 9, input_tokens: 1200000,
    output_tokens: 100000, failures: 0, estimated_cost_usd: 8.5 }],
  per_user: [{ email: "a@example.com", conversations: 1, turns: 2, tool_calls: 6, input_tokens: 1000000,
    output_tokens: 100000, failures: 0, estimated_cost_usd: 7.5 }],
};

afterEach(() => jest.resetAllMocks());

describe("Research assistant usage", () => {
  it("formats money and tokens", () => {
    expect(money(8.5)).toBe("$8.50");
    expect(tokens(1200000)).toBe("1,200,000");
  });

  it("shows totals, per day and per person", async () => {
    axios.get.mockResolvedValue({ data: DATA });
    render(<AssistantUsage />);
    expect(await screen.findByTestId("assistant-usage")).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledWith("/api/admin/chat-usage", { params: { days: 30 } });
    expect(screen.getAllByText("$8.50").length).toBeGreaterThan(0);
    expect(screen.getByText("a@example.com")).toBeInTheDocument();
    expect(screen.getByText("2026-12-11")).toBeInTheDocument();
    expect(screen.getByText(/never stored/)).toBeInTheDocument();
  });

  it("says when it cannot load", async () => {
    axios.get.mockRejectedValue(new Error("403"));
    render(<AssistantUsage />);
    expect(await screen.findByText(/could not load research assistant usage/i)).toBeInTheDocument();
  });
});
