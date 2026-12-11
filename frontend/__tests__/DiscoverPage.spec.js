/**
 * Explore > "Compare calculations": discovery by calculation details and the
 * side-by-side comparison (roadmap Idea 4).
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = jest.fn();
let query = {};
jest.mock("next/router", () => ({
  useRouter: () => ({
    query,
    isReady: true,
    asPath: "/discover",
    push: (...args) => push(...args),
    events: { on: () => {}, off: () => {} },
  }),
}));

jest.mock("axios");
import axios from "axios";

import DiscoverPage from "../pages/discover";
import ComparePage from "../pages/compare";

const ids = ["1", "2", "3"].map((d) => d.repeat(24));

const record = (n, computation, extra = {}) => ({
  id: ids[n],
  title: `Record ${n}`,
  authors: ["A. Author"],
  year: "2022",
  doi: "",
  journal: "PRB",
  work_type: "paper",
  abstract: "",
  tags: [],
  computation: {
    materials: [], methods: [], functionals: [], pseudopotentials: [], parameters: [],
    ...computation,
  },
  codes: [{ name: "WEST", version: "5.0" }],
  figure_count: 1,
  ...extra,
});

const discoverResponse = (extra = {}) => ({
  data: {
    query: "",
    filters: {},
    total: 3,
    results: [
      record(0, { materials: ["MgO"], functionals: ["PBE0"] }),
      record(1, { materials: ["SiC"], functionals: ["HSE06"] }),
      record(2, {}),
    ],
    facets: {
      materials: [{ value: "MgO", count: 1 }, { value: "SiC", count: 1 }],
      methods: [],
      functionals: [{ value: "PBE0", count: 1 }, { value: "HSE06", count: 1 }],
      pseudopotentials: [],
      codes: [{ value: "WEST", count: 3 }],
    },
    coverage: { records: 3, with_details: 2 },
    ...extra,
  },
});

beforeEach(() => {
  push.mockReset();
  axios.get.mockReset();
  query = {};
});

describe("Discover page", () => {
  it("asks for the URL's filters and lists records with their details", async () => {
    query = { functional: "PBE0", page: "2" };
    axios.get.mockResolvedValue(discoverResponse({ total: 25 }));
    render(<DiscoverPage />);
    const cards = await screen.findAllByTestId("discover-result");
    expect(axios.get).toHaveBeenCalledWith("/api/discover", {
      params: { functional: "PBE0", limit: 20, offset: 20 },
    });
    expect(cards).toHaveLength(3);
    expect(within(cards[0]).getByText("Record 0")).toBeInTheDocument();
    expect(within(cards[2]).getByText(/No calculation details yet/)).toBeInTheDocument();
    expect(screen.getByTestId("discover-active-functional")).toHaveTextContent("Functionals: PBE0");
    expect(screen.getByTestId("discover-total")).toHaveTextContent("2 of 3 published records");
  });

  it("a facet or a value on a card filters through the URL", async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue(discoverResponse());
    render(<DiscoverPage />);
    const facet = await screen.findByTestId("discover-facet-material");
    await user.click(within(facet).getByText("SiC (1)"));
    expect(push).toHaveBeenLastCalledWith(
      { pathname: "/discover", query: { material: "SiC" } }, undefined, { shallow: true, scroll: false }
    );
    const cards = screen.getAllByTestId("discover-result");
    await user.click(within(cards[0]).getByText("PBE0"));
    expect(push).toHaveBeenLastCalledWith(
      { pathname: "/discover", query: { functional: "PBE0" } }, undefined, { shallow: true, scroll: false }
    );
  });

  it("compares two to five ticked records", async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue(discoverResponse());
    render(<DiscoverPage />);
    await screen.findAllByTestId("discover-result");
    await user.click(screen.getByLabelText("Compare Record 0"));
    const bar = screen.getByTestId("compare-bar");
    expect(bar).toHaveTextContent("pick at least 2");
    expect(within(bar).getByTestId("compare-open")).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByLabelText("Compare Record 1"));
    expect(within(bar).getByTestId("compare-open")).toHaveAttribute(
      "href", `/compare?ids=${ids[0]}%2C${ids[1]}`
    );
  });

  it("explains an empty corpus", async () => {
    axios.get.mockResolvedValue(discoverResponse({ coverage: { records: 3, with_details: 0 } }));
    render(<DiscoverPage />);
    expect(await screen.findByText(/No published record has calculation details yet/)).toBeInTheDocument();
  });

  it("says when the server has no discovery yet", async () => {
    axios.get.mockRejectedValue({ response: { status: 404 } });
    render(<DiscoverPage />);
    expect(await screen.findByText(/does not offer calculation discovery yet/)).toBeInTheDocument();
  });
});

describe("Compare page", () => {
  it("shows the records side by side and highlights differences", async () => {
    query = { ids: `${ids[0]},${ids[1]}` };
    axios.get.mockResolvedValue({
      data: {
        records: [
          { ...record(0, { materials: ["MgO"], functionals: ["PBE0"],
                           parameters: [{ name: "ecutwfc", value: "60 Ry" }] }), figures: [] },
          { ...record(1, { materials: ["MgO"], functionals: ["HSE06"] }), figures: [] },
        ],
        parameter_names: ["ecutwfc"],
        missing: 1,
      },
    });
    render(<ComparePage />);
    const table = await screen.findByTestId("compare-table");
    expect(axios.get).toHaveBeenCalledWith("/api/discover/compare", {
      params: { ids: `${ids[0]},${ids[1]}` },
    });
    expect(within(table).getByText("Record 0")).toBeInTheDocument();
    expect(screen.getByTestId("compare-row-functionals")).toHaveAttribute("data-differs", "true");
    expect(screen.getByTestId("compare-row-materials")).toHaveAttribute("data-differs", "false");
    expect(screen.getByTestId("compare-row-param:ecutwfc")).toHaveTextContent("60 Ry");
    expect(screen.getByText(/1 of the chosen records is not public/)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByLabelText("Show only rows that differ"));
    await waitFor(() => expect(screen.queryByTestId("compare-row-materials")).not.toBeInTheDocument());
    expect(screen.getByTestId("compare-row-functionals")).toBeInTheDocument();
  });

  it("shows the server's reason for a bad selection", async () => {
    query = { ids: ids[0] };
    axios.get.mockRejectedValue({ response: { status: 400, data: { error: "Choose between 2 and 5 records to compare." } } });
    render(<ComparePage />);
    expect(await screen.findByText("Choose between 2 and 5 records to compare.")).toBeInTheDocument();
  });
});
