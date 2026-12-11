/**
 * Header > Explorer: hovering lists every Explore page.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ExplorerNavMenu from "../components/ExplorerNavMenu";

describe("Explorer menu", () => {
  it("links to record search and lists the Explore pages on hover", async () => {
    render(<ExplorerNavMenu text="Explorer" />);
    expect(screen.getByRole("link", { name: /explorer/i })).toHaveAttribute("href", "/explorer");
    expect(screen.queryByTestId("explorer-nav-menu")).not.toBeInTheDocument();
    await userEvent.setup().hover(screen.getByTestId("explorer-nav"));
    expect(await screen.findByTestId("explorer-nav-menu")).toBeInTheDocument();
    expect(screen.getByTestId("explorer-nav-records")).toHaveAttribute("href", "/explorer");
    expect(screen.getByTestId("explorer-nav-artifacts")).toHaveAttribute("href", "/artifacts");
    expect(screen.getByTestId("explorer-nav-discover")).toHaveAttribute("href", "/discover");
    expect(screen.getByText("Compare calculations")).toBeInTheDocument();
    expect(screen.getByTestId("explorer-nav-assistant")).toHaveAttribute("href", "/assistant");
  });
});
