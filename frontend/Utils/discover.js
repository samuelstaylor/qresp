// Discovery page state (pages/discover.js): the URL query is the state, so
// a filtered view can be shared or bookmarked. Mirrors GET /api/discover.
import { COMPUTATION_FIELDS } from "./computation";

export const PAGE_SIZE = 20;
export const MAX_COMPARE = 5;

export const FILTERS = [
  ...COMPUTATION_FIELDS.map((f) => ({ param: f.filter, facet: f.key, label: f.label, fieldKey: f.key })),
  { param: "code", facet: "codes", label: "Codes", fieldKey: "codes" },
];

export const readQuery = (query = {}) => {
  const one = (v) => (Array.isArray(v) ? v[0] : v) || "";
  const out = { q: one(query.q), page: Math.max(1, parseInt(one(query.page), 10) || 1) };
  FILTERS.forEach(({ param }) => {
    out[param] = one(query[param]);
  });
  return out;
};

export const toQuery = (state) => {
  const out = {};
  if (state.q) out.q = state.q;
  FILTERS.forEach(({ param }) => {
    if (state[param]) out[param] = state[param];
  });
  if (state.page > 1) out.page = String(state.page);
  return out;
};

export const discoverParams = (state) => ({
  ...toQuery({ ...state, page: 1 }),
  limit: PAGE_SIZE,
  offset: (state.page - 1) * PAGE_SIZE,
});

// ?ids=a,b,c -> up to MAX_COMPARE unique 24-hex record ids.
export const idsFromQuery = (query = {}) => {
  const raw = Array.isArray(query.ids) ? query.ids.join(",") : String(query.ids || "");
  const out = [];
  raw.split(/[,\s]+/).forEach((id) => {
    if (/^[0-9a-f]{24}$/.test(id) && !out.includes(id) && out.length < MAX_COMPARE) out.push(id);
  });
  return out;
};

const norm = (list) =>
  list.map((v) => String(v).toLowerCase()).sort().join("|");

// The comparison table's rows: calculation fields, codes, every parameter
// any record gives, then figures. `differs` when the records' values are not
// all the same (a missing value counts as different from a given one).
export const compareRows = (records = [], parameterNames = []) => {
  const rows = [
    ...COMPUTATION_FIELDS.map(({ key, label }) => ({
      key,
      label,
      get: (r) => ((r.computation && r.computation[key]) || []),
    })),
    {
      key: "codes",
      label: "Codes",
      get: (r) => (r.codes || []).map((c) => (c.version ? `${c.name} ${c.version}` : c.name)),
    },
    ...parameterNames.map((name) => ({
      key: `param:${name}`,
      label: name,
      get: (r) =>
        ((r.computation && r.computation.parameters) || [])
          .filter((p) => p.name.toLowerCase() === name.toLowerCase())
          .map((p) => p.value),
    })),
    { key: "figures", label: "Figures", get: (r) => r.figures || [], always: true },
  ];
  return rows
    .map((row) => {
      if (row.key === "figures") return { ...row, differs: false };
      const values = records.map((r) => norm(row.get(r)));
      return { ...row, differs: records.length > 1 && new Set(values).size > 1, empty: values.every((v) => !v) };
    })
    .filter((row) => row.key === "figures" || !row.empty);
};
