/**
 * Calculation details (roadmap Idea 4): the shared utilities, the model
 * round trip, the record/curator display and the suggestion request.
 */
import { render, screen } from "@testing-library/react";

import {
  canonicalValue,
  cleanComputation,
  compareHref,
  discoverHref,
  emptyComputation,
  hasComputation,
  mergeSuggestions,
} from "../Utils/computation";
import { compareRows, discoverParams, idsFromQuery, readQuery, toQuery } from "../Utils/discover";
import { convertReqSchematoState, convertStatetoReqSchema } from "../Utils/model";
import { buildSuggestRequest } from "../components/CuratorForms/ComputationForm";
import Computation from "../components/Paper/Computation";

import paperDoc from "./fixtures/paperDoc.json";

const A = "a".repeat(24);
const B = "b".repeat(24);

describe("cleanComputation", () => {
  it("keeps every field, uses the vocabulary's spelling and drops junk", () => {
    expect(
      cleanComputation({
        functionals: ["pbe0", "PBE0", " hse06 "],
        methods: "dft; gw",
        materials: ["MgO", "", null, { x: 1 }],
        parameters: [{ name: "ecut", value: "60 Ry" }, { name: "", value: "x" }, { name: "ECUT", value: "dup" }],
        evil: "x",
      })
    ).toEqual({
      materials: ["MgO"],
      methods: ["DFT", "GW"],
      functionals: ["PBE0", "HSE06"],
      pseudopotentials: [],
      parameters: [{ name: "ecut", value: "60 Ry" }],
    });
  });

  it("is the empty shape for anything that is not an object", () => {
    [null, undefined, "x", [1]].forEach((raw) => {
      expect(cleanComputation(raw)).toEqual(emptyComputation());
    });
    expect(hasComputation(emptyComputation())).toBe(false);
    expect(hasComputation({ parameters: [{ name: "a", value: "b" }] })).toBe(true);
  });

  it("keeps unknown names as typed", () => {
    expect(canonicalValue("functionals", "  my   functional ")).toBe("my functional");
    expect(canonicalValue("methods", "tddft")).toBe("TDDFT");
  });

  it("merges accepted suggestions without duplicating or overwriting", () => {
    const merged = mergeSuggestions(
      { methods: ["DFT"], parameters: [{ name: "ecutwfc", value: "60 Ry" }] },
      {
        methods: [{ value: "dft", source: "scf.in" }, { value: "GW", source: "west.in" }],
        parameters: [{ name: "ECUTWFC", value: "80 Ry" }, { name: "k-points", value: "4×4×4" }],
      }
    );
    expect(merged.methods).toEqual(["DFT", "GW"]);
    expect(merged.parameters).toEqual([
      { name: "ecutwfc", value: "60 Ry" },
      { name: "k-points", value: "4×4×4" },
    ]);
  });

  it("links to discovery and comparison", () => {
    expect(discoverHref("functionals", "PBE0")).toBe("/discover?functional=PBE0");
    expect(discoverHref("materials", "NV center")).toBe("/discover?material=NV+center");
    expect(discoverHref("codes", "WEST")).toBe("/discover?code=WEST");
    expect(compareHref([A, B])).toBe(`/compare?ids=${A}%2C${B}`);
  });
});

describe("discovery URL state", () => {
  it("reads and writes only known filters", () => {
    const state = readQuery({ q: "gaps", functional: "PBE0", page: "2", evil: "x" });
    expect(state).toEqual({
      q: "gaps", page: 2, material: "", method: "", functional: "PBE0", pseudopotential: "", code: "",
    });
    expect(toQuery(state)).toEqual({ q: "gaps", functional: "PBE0", page: "2" });
    expect(discoverParams(state)).toEqual({ q: "gaps", functional: "PBE0", limit: 20, offset: 20 });
  });

  it("accepts at most five valid, unique ids", () => {
    const many = ["0", "1", "2", "3", "4", "5"].map((d) => d.repeat(24));
    expect(idsFromQuery({ ids: `${A},${A},bad,${B}` })).toEqual([A, B]);
    expect(idsFromQuery({ ids: many.join(",") })).toHaveLength(5);
  });

  it("marks the rows where records differ and hides rows nobody filled", () => {
    const records = [
      { computation: { materials: ["MgO"], methods: ["DFT"], functionals: ["PBE0"], pseudopotentials: [],
                       parameters: [{ name: "ecutwfc", value: "60 Ry" }] },
        codes: [{ name: "Qbox", version: "1.7" }], figures: [] },
      { computation: { materials: ["MgO"], methods: ["dft"], functionals: ["HSE06"], pseudopotentials: [],
                       parameters: [] },
        codes: [{ name: "Qbox", version: "1.7" }], figures: [] },
    ];
    const rows = compareRows(records, ["ecutwfc"]);
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(byKey.materials.differs).toBe(false);
    expect(byKey.methods.differs).toBe(false);
    expect(byKey.functionals.differs).toBe(true);
    expect(byKey["param:ecutwfc"].differs).toBe(true);
    expect(byKey.codes.differs).toBe(false);
    expect(byKey.pseudopotentials).toBeUndefined();
    expect(byKey.figures).toBeDefined();
  });
});

describe("model round trip", () => {
  it("loads, keeps and publishes the clean shape", () => {
    const doc = { ...paperDoc, computation: { functionals: ["pbe0"], materials: ["MgO"] } };
    const state = convertReqSchematoState(doc);
    expect(state.computation.functionals).toEqual(["PBE0"]);
    const req = convertStatetoReqSchema(state, {});
    expect(req.computation).toEqual({ ...emptyComputation(), functionals: ["PBE0"], materials: ["MgO"] });
  });

  it("gives a legacy record the empty shape", () => {
    const state = convertReqSchematoState(paperDoc);
    expect(state.computation).toEqual(emptyComputation());
  });
});

describe("suggestion request", () => {
  it("sends the folder, the text and tool names; consent only with AI", () => {
    const state = {
      fileServerPath: "https://notebook.rcc.uchicago.edu/files/run",
      referenceInfo: { title: "Spin defects", abstract: "We use GW.", doi: "10.1/x" },
      paperInfo: { tags: ["MgO"], PIs: [{ firstName: "G" }] },
      tools: [{ packageName: "WEST" }, { programName: "pw.x" }, {}],
      curatorInfo: { emailId: "someone@example.com" },
    };
    const body = buildSuggestRequest(state, { useAi: false, consent: true });
    expect(body).toEqual({
      path: "https://notebook.rcc.uchicago.edu/files/run",
      paper: { title: "Spin defects", abstract: "We use GW.", keywords: ["MgO"] },
      tools: ["WEST", "pw.x"],
      use_ai: false,
      consent: false,
    });
    expect(JSON.stringify(body)).not.toContain("someone@example.com");
    expect(buildSuggestRequest(state, { useAi: true, consent: true }).consent).toBe(true);
  });
});

describe("Calculation Details display", () => {
  it("shows each value as a link to records that share it", () => {
    render(
      <Computation
        computation={{ materials: ["MgO"], methods: ["GW"], functionals: [], pseudopotentials: [],
                       parameters: [{ name: "ecutwfc", value: "60 Ry" }] }}
        defaultOpen
      />
    );
    expect(screen.getByText("MgO").closest("a")).toHaveAttribute("href", "/discover?material=MgO");
    expect(screen.getByText("GW").closest("a")).toHaveAttribute("href", "/discover?method=GW");
    expect(screen.getByText("ecutwfc")).toBeInTheDocument();
    expect(screen.getByText("60 Ry")).toBeInTheDocument();
    expect(screen.queryByText("Functionals")).not.toBeInTheDocument();
  });

  it("renders nothing on a record without details, a prompt in the curator", () => {
    const { container } = render(<Computation computation={emptyComputation()} />);
    expect(container).toBeEmptyDOMElement();
    render(<Computation computation={undefined} showEmpty defaultOpen editor={() => {}} />);
    expect(screen.getByText(/Optional\. Add the materials/)).toBeInTheDocument();
  });
});
