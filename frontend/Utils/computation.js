// Calculation details (roadmap Idea 4): what was simulated and how.
//
// Mirrors backend/project/discovery.py -- FIELDS, the canonical vocabulary
// names and the stored shape. The backend is the authority: it maps aliases
// ("pbe0", "G0W0") to these spellings on publish, so this list only offers
// the canonical names as suggestions and does light cleaning in the browser.

export const COMPUTATION_FIELDS = [
  {
    key: "materials",
    label: "Materials",
    singular: "Material",
    filter: "material",
    placeholder: "e.g. MgO, NV center in diamond, water",
    help: "Systems or materials studied. Free text.",
  },
  {
    key: "methods",
    label: "Methods",
    singular: "Method",
    filter: "method",
    placeholder: "e.g. DFT, GW, AIMD",
    help: "Levels of theory or simulation methods.",
  },
  {
    key: "functionals",
    label: "Functionals",
    singular: "Functional",
    filter: "functional",
    placeholder: "e.g. PBE, PBE0, HSE06",
    help: "Exchange-correlation functionals.",
  },
  {
    key: "pseudopotentials",
    label: "Pseudopotentials",
    singular: "Pseudopotential",
    filter: "pseudopotential",
    placeholder: "e.g. SG15 ONCV, PseudoDojo",
    help: "Pseudopotential families or types.",
  },
];

export const FIELD_KEYS = COMPUTATION_FIELDS.map((f) => f.key);

export const VOCABULARY = {
  materials: [],
  methods: [
    "DFT", "Hybrid DFT", "TDDFT", "DFPT", "GW", "BSE", "MBPT", "QMC", "AIMD",
    "Classical MD", "Quantum embedding", "Coupled cluster", "MP2",
    "Machine-learned potential", "Spin Hamiltonian",
  ],
  functionals: [
    "LDA", "PBE", "PBEsol", "revPBE", "PW91", "BLYP", "SCAN", "r2SCAN", "PBE0",
    "HSE06", "B3LYP", "DDH", "Hartree-Fock", "vdW-DF", "rVV10",
  ],
  pseudopotentials: [
    "SG15 ONCV", "PseudoDojo", "ONCV", "GBRV", "SSSP", "PSlibrary", "HSCV",
    "Troullier-Martins", "HGH", "PAW", "Ultrasoft", "Norm-conserving",
  ],
};

export const MAX_VALUES = 20;
export const MAX_VALUE_CHARS = 80;
export const MAX_PARAMETERS = 25;

const squash = (value) =>
  String(value == null ? "" : value).replace(/\s+/g, " ").trim();

// The vocabulary's spelling when the typed value matches one ignoring case.
export const canonicalValue = (field, value) => {
  const text = squash(value).slice(0, MAX_VALUE_CHARS);
  const known = (VOCABULARY[field] || []).find(
    (name) => name.toLowerCase() === text.toLowerCase()
  );
  return known || text;
};

const cleanList = (field, values) => {
  const list = typeof values === "string" ? values.split(/[;,\n]/) : values;
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((value) => {
    if (typeof value !== "string" && typeof value !== "number") return;
    const name = canonicalValue(field, value);
    if (!name || seen.has(name.toLowerCase()) || out.length >= MAX_VALUES) return;
    seen.add(name.toLowerCase());
    out.push(name);
  });
  return out;
};

const cleanParameters = (values) => {
  const out = [];
  const seen = new Set();
  (Array.isArray(values) ? values : []).forEach((item) => {
    if (!item || typeof item !== "object") return;
    const name = squash(item.name).slice(0, 60);
    const value = squash(item.value).slice(0, 120);
    if (!name || !value || seen.has(name.toLowerCase()) || out.length >= MAX_PARAMETERS) return;
    seen.add(name.toLowerCase());
    out.push({ name, value });
  });
  return out;
};

export const emptyComputation = () => ({
  materials: [],
  methods: [],
  functionals: [],
  pseudopotentials: [],
  parameters: [],
});

// The stored shape: every field present, nothing else.
export const cleanComputation = (raw) => {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  FIELD_KEYS.forEach((key) => {
    out[key] = cleanList(key, source[key]);
  });
  out.parameters = cleanParameters(source.parameters);
  return out;
};

export const hasComputation = (comp) => {
  const c = comp || {};
  return (
    FIELD_KEYS.some((key) => Array.isArray(c[key]) && c[key].length > 0) ||
    (Array.isArray(c.parameters) && c.parameters.length > 0)
  );
};

// Link to discovery filtered by one value (e.g. functional=PBE0).
export const discoverHref = (fieldKey, value) => {
  const field = COMPUTATION_FIELDS.find((f) => f.key === fieldKey);
  const param = field ? field.filter : fieldKey === "codes" ? "code" : fieldKey;
  return `/discover?${new URLSearchParams({ [param]: value }).toString()}`;
};

export const compareHref = (ids) =>
  `/compare?${new URLSearchParams({ ids: (ids || []).join(",") }).toString()}`;

// Merge accepted suggestions ({field: [{value}], parameters: [{name, value}]})
// into a computation without duplicating or overwriting what is there.
export const mergeSuggestions = (comp, picked) => {
  const base = cleanComputation(comp);
  const next = { ...base };
  FIELD_KEYS.forEach((key) => {
    next[key] = cleanList(key, [
      ...base[key],
      ...((picked && picked[key]) || []).map((e) => e.value),
    ]);
  });
  next.parameters = cleanParameters([
    ...base.parameters,
    ...((picked && picked.parameters) || []),
  ]);
  return next;
};
