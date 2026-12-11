/**
 * Curator > Calculation Details: suggestions are offered, never applied
 * until the curator picks them; Claude only with consent.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

jest.mock("axios");
import axios from "axios";

import ComputationForm from "../components/CuratorForms/ComputationForm";
import CuratorContext from "../Context/Curator/curatorContext";
import { emptyComputation } from "../Utils/computation";

const draft = {
  fileServerPath: "https://notebook.rcc.uchicago.edu/files/run",
  referenceInfo: { title: "Spin defects in MgO", abstract: "" },
  paperInfo: { tags: [] },
  tools: [],
};

const renderForm = (computation = { ...emptyComputation(), methods: ["DFT"] }) => {
  const setComputation = jest.fn();
  const editor = jest.fn();
  const flushers = {};
  render(
    <CuratorContext.Provider
      value={{
        computation,
        setComputation,
        collectDraftState: () => draft,
        registerDraftFlusher: (key, fn) => {
          flushers[key] = fn;
          return () => delete flushers[key];
        },
      }}
    >
      <ComputationForm editor={editor} />
    </CuratorContext.Provider>
  );
  return { setComputation, editor, flushers };
};

beforeEach(() => {
  axios.post.mockReset();
  window.sessionStorage.clear();
});

describe("Calculation Details form", () => {
  it("suggests from the folder, then adds only what the curator keeps", async () => {
    const user = userEvent.setup();
    axios.post.mockResolvedValue({
      data: {
        suggestions: {
          materials: [{ value: "MgO", source: "scf.in" }],
          methods: [{ value: "DFT", source: "scf.in" }],
          functionals: [{ value: "PBE0", source: "scf.in" }],
          pseudopotentials: [],
          parameters: [{ name: "ecutwfc", value: "60 Ry", source: "scf.in" }],
        },
        files_read: ["scf.in"],
        note: "",
        used_ai: false,
        ai_error: null,
      },
    });
    const { setComputation, editor } = renderForm();
    await user.click(screen.getByTestId("computation-suggest"));
    const box = await screen.findByTestId("computation-suggestions");
    expect(axios.post).toHaveBeenCalledWith("/api/curation/suggest-computation", {
      path: draft.fileServerPath,
      paper: { title: "Spin defects in MgO", abstract: "", keywords: [] },
      tools: [],
      use_ai: false,
      consent: false,
    });
    expect(within(box).getByText(/Read 1 input file/)).toBeInTheDocument();
    expect(within(box).getByText("(already added)")).toBeInTheDocument();
    // Untick the functional, keep the rest.
    await user.click(within(box).getByRole("checkbox", { name: /PBE0/ }));
    await user.click(screen.getByTestId("computation-add-suggestions"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(setComputation).toHaveBeenCalledWith({
      materials: ["MgO"],
      methods: ["DFT"],
      functionals: [],
      pseudopotentials: [],
      parameters: [{ name: "ecutwfc", value: "60 Ry" }],
    });
    expect(editor).toHaveBeenCalled();
  });

  it("asks Claude only after consent", async () => {
    const user = userEvent.setup();
    axios.post.mockResolvedValue({ data: { suggestions: {}, files_read: [], note: "", used_ai: true } });
    renderForm();
    await user.click(screen.getByTestId("computation-use-ai"));
    expect(screen.getByTestId("computation-suggest")).toBeDisabled();
    await user.click(screen.getByTestId("computation-ai-consent"));
    await user.click(screen.getByTestId("computation-suggest"));
    await waitFor(() => expect(axios.post).toHaveBeenCalled());
    expect(axios.post.mock.calls[0][1]).toMatchObject({ use_ai: true, consent: true });
    expect(await screen.findByText(/No calculation details were found/)).toBeInTheDocument();
  });

  it("puts typed but unsaved values into drafts", async () => {
    const user = userEvent.setup();
    const { flushers } = renderForm();
    await user.type(screen.getByLabelText("Parameter 1 name"), "k-points");
    await user.type(screen.getByLabelText("Parameter 1 value"), "Gamma");
    expect(flushers.computation().computation.parameters).toEqual([{ name: "k-points", value: "Gamma" }]);
    expect(flushers.computation().computation.methods).toEqual(["DFT"]);
  });

  it("shows the server's reason when suggestions fail", async () => {
    const user = userEvent.setup();
    axios.post.mockRejectedValue({ response: { status: 401 } });
    renderForm();
    await user.click(screen.getByTestId("computation-suggest"));
    expect(await screen.findByText("Sign in to get suggestions.")).toBeInTheDocument();
  });
});
