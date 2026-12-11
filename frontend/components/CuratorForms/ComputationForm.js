import { useContext, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";

import axios from "axios";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  Grid,
  IconButton,
  TextField,
  Typography,
} from "@mui/material";
import { Add, AutoAwesome, DeleteOutlined, FolderOpen } from "@mui/icons-material";

import Drawer from "../drawer";
import { SubmitAndReset } from "../Form/Util";

import CuratorContext from "../../Context/Curator/curatorContext";
import { AI_PRIVACY, AI_RESTRICTIONS, AI_WHERE } from "../../Utils/aiProvider";
import { readAiConsent, saveAiConsent } from "../../Utils/artifactSearch";
import {
  COMPUTATION_FIELDS,
  FIELD_KEYS,
  MAX_PARAMETERS,
  VOCABULARY,
  cleanComputation,
  mergeSuggestions,
} from "../../Utils/computation";

// What is sent to /api/curation/suggest-computation: the record's folder
// (read on the server, input files only), its title/abstract/keywords and
// tool names. Claude sees only the text, and only with consent.
export const buildSuggestRequest = (state = {}, { useAi = false, consent = false } = {}) => {
  const reference = state.referenceInfo || {};
  const paperInfo = state.paperInfo || {};
  return {
    path: state.fileServerPath || "",
    paper: {
      title: reference.title || "",
      abstract: reference.abstract || "",
      keywords: Array.isArray(paperInfo.tags) ? paperInfo.tags : [],
    },
    tools: (state.tools || [])
      .map((t) => (t && (t.packageName || t.programName)) || "")
      .filter(Boolean),
    use_ai: Boolean(useAi),
    consent: Boolean(useAi && consent),
  };
};

const suggestionError = (err) => {
  const res = err && err.response;
  const status = res && res.status;
  const reason = res && res.data && res.data.error;
  if (status === 401) return "Sign in to get suggestions.";
  if (status === 404)
    return "This Qresp server does not offer calculation-detail suggestions yet.";
  return reason || "Suggestions could not be made. Please try again.";
};

const keyOf = (field, entry) =>
  field === "parameters" ? `parameters:${entry.name.toLowerCase()}` : `${field}:${entry.value.toLowerCase()}`;

const alreadyHas = (comp, field, entry) => {
  if (field === "parameters") {
    return comp.parameters.some((p) => p.name.toLowerCase() === entry.name.toLowerCase());
  }
  return comp[field].some((v) => v.toLowerCase() === entry.value.toLowerCase());
};

const ComputationForm = ({ editor }) => {
  const {
    computation,
    setComputation,
    registerDraftFlusher,
    collectDraftState,
  } = useContext(CuratorContext);

  const [comp, setComp] = useState(() => cleanComputation(computation));
  const [params, setParams] = useState(() => {
    const list = cleanComputation(computation).parameters;
    return list.length ? list : [{ name: "", value: "" }];
  });
  const latest = useRef({ comp, params });
  latest.current = { comp, params };

  const [useAi, setUseAi] = useState(false);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [picked, setPicked] = useState({});

  useEffect(() => {
    setConsent(readAiConsent());
  }, []);

  const current = () =>
    cleanComputation({ ...latest.current.comp, parameters: latest.current.params });

  useEffect(() => {
    if (!registerDraftFlusher) return undefined;
    return registerDraftFlusher("computation", () => ({ computation: current() }));
  }, [registerDraftFlusher]);

  const onSubmit = (event) => {
    event.preventDefault();
    setComputation(current());
    editor();
  };

  const setField = (key, values) => setComp((prev) => ({ ...prev, [key]: values }));

  const setParam = (index, part, value) =>
    setParams((prev) => prev.map((p, i) => (i === index ? { ...p, [part]: value } : p)));

  const suggest = async () => {
    setLoading(true);
    setError("");
    setResult(null);
    if (useAi && consent) saveAiConsent(true);
    try {
      const state = collectDraftState ? collectDraftState() : {};
      const response = await axios.post(
        "/api/curation/suggest-computation",
        buildSuggestRequest(state, { useAi, consent })
      );
      const data = response.data || {};
      const have = current();
      const initial = {};
      [...FIELD_KEYS, "parameters"].forEach((field) => {
        ((data.suggestions && data.suggestions[field]) || []).forEach((entry) => {
          if (!alreadyHas(have, field, entry)) initial[keyOf(field, entry)] = true;
        });
      });
      setPicked(initial);
      setResult(data);
    } catch (err) {
      setError(suggestionError(err));
    } finally {
      setLoading(false);
    }
  };

  const addPicked = () => {
    if (!result) return;
    const chosen = {};
    [...FIELD_KEYS, "parameters"].forEach((field) => {
      chosen[field] = ((result.suggestions && result.suggestions[field]) || []).filter(
        (entry) => picked[keyOf(field, entry)]
      );
    });
    const merged = mergeSuggestions(current(), chosen);
    setComp(merged);
    setParams(merged.parameters.length ? merged.parameters : [{ name: "", value: "" }]);
    setResult(null);
    setPicked({});
  };

  const suggestionRows = result
    ? [...COMPUTATION_FIELDS.map((f) => ({ key: f.key, label: f.label })),
       { key: "parameters", label: "Parameters" }]
        .map(({ key, label }) => ({
          key,
          label,
          entries: (result.suggestions && result.suggestions[key]) || [],
        }))
        .filter((row) => row.entries.length)
    : [];
  const pickedCount = Object.values(picked).filter(Boolean).length;

  return (
    <Drawer heading="Calculation Details" defaultOpen={true} editing autoSave unsaved>
      <form onSubmit={onSubmit} data-testid="computation-form">
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Optional. What was simulated and how, so readers can find records
          with the same material, method or functional and compare them.
        </Typography>

        <Box
          sx={{ border: "1px solid #e0e0e0", borderRadius: 1, p: 2, mb: 2, background: "#fafafa" }}
        >
          <Typography variant="subtitle2" gutterBottom>
            Suggest from input files
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Reads Quantum ESPRESSO, Qbox and WEST input files in this
            record&apos;s file-server folder, plus its title, abstract and
            keywords. Nothing is added until you choose it.
          </Typography>
          <FormControlLabel
            control={
              <Checkbox
                checked={useAi}
                onChange={(e) => setUseAi(e.target.checked)}
                size="small"
                slotProps={{ input: { "data-testid": "computation-use-ai" } }}
              />
            }
            label="Also ask Claude, from the title and abstract (uses one AI request)"
          />
          {useAi && (
            <Box sx={{ pl: 4 }}>
              <Typography variant="caption" color="text.secondary" component="p">
                {AI_WHERE} {AI_PRIVACY}
              </Typography>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    size="small"
                    slotProps={{ input: { "data-testid": "computation-ai-consent" } }}
                  />
                }
                label={<Typography variant="body2">{AI_RESTRICTIONS}</Typography>}
              />
            </Box>
          )}
          <Box sx={{ mt: 1 }}>
            <Button
              variant="outlined"
              onClick={suggest}
              disabled={loading || (useAi && !consent)}
              startIcon={loading ? <CircularProgress size={16} /> : useAi ? <AutoAwesome /> : <FolderOpen />}
              data-testid="computation-suggest"
            >
              {loading ? "Reading…" : "Suggest details"}
            </Button>
          </Box>
          {error && (
            <Alert severity="warning" sx={{ mt: 1.5 }}>
              {error}
            </Alert>
          )}
          {result && (
            <Box sx={{ mt: 1.5 }} data-testid="computation-suggestions">
              {result.ai_error && (
                <Alert severity="info" sx={{ mb: 1 }}>
                  Claude was not asked: {result.ai_error}
                </Alert>
              )}
              {result.files_read && result.files_read.length > 0 && (
                <Typography variant="caption" color="text.secondary" component="p">
                  Read {result.files_read.length} input file
                  {result.files_read.length === 1 ? "" : "s"}: {result.files_read.slice(0, 5).join(", ")}
                  {result.files_read.length > 5 ? "…" : ""}
                </Typography>
              )}
              {result.note && (
                <Typography variant="caption" color="text.secondary" component="p">
                  {result.note}
                </Typography>
              )}
              {suggestionRows.length === 0 ? (
                <Typography variant="body2" sx={{ mt: 1 }}>
                  No calculation details were found. You can type them below.
                </Typography>
              ) : (
                <>
                  {suggestionRows.map((row) => (
                    <Box key={row.key} sx={{ mt: 1 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {row.label}
                      </Typography>
                      {row.entries.map((entry) => {
                        const id = keyOf(row.key, entry);
                        const have = alreadyHas(current(), row.key, entry);
                        const text = row.key === "parameters" ? `${entry.name}: ${entry.value}` : entry.value;
                        return (
                          <FormControlLabel
                            key={id}
                            sx={{ display: "flex", ml: 0 }}
                            control={
                              <Checkbox
                                size="small"
                                disabled={have}
                                checked={Boolean(picked[id])}
                                onChange={(e) => setPicked((prev) => ({ ...prev, [id]: e.target.checked }))}
                              />
                            }
                            label={
                              <Typography variant="body2">
                                {text}{" "}
                                <Typography component="span" variant="caption" color="text.secondary">
                                  {have ? "(already added)" : `from ${entry.source}`}
                                </Typography>
                              </Typography>
                            }
                          />
                        );
                      })}
                    </Box>
                  ))}
                  <Button
                    sx={{ mt: 1 }}
                    variant="contained"
                    disableElevation
                    onClick={addPicked}
                    disabled={pickedCount === 0}
                    data-testid="computation-add-suggestions"
                  >
                    Add {pickedCount} selected
                  </Button>
                </>
              )}
            </Box>
          )}
        </Box>

        <Grid container spacing={2}>
          {COMPUTATION_FIELDS.map(({ key, label, placeholder, help }) => (
            <Grid key={key} size={{ xs: 12, md: 6 }}>
              <Autocomplete
                multiple
                freeSolo
                autoSelect
                options={VOCABULARY[key]}
                value={comp[key]}
                onChange={(_e, values) => setField(key, cleanComputation({ [key]: values })[key])}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={label}
                    placeholder={comp[key].length ? "" : placeholder}
                    helperText={help + " Press Enter after each."}
                  />
                )}
              />
            </Grid>
          ))}
          <Grid size={12}>
            <Typography variant="subtitle2">Parameters</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              Settings a reader would need to compare runs, e.g. cutoff,
              k-points, supercell size.
            </Typography>
            {params.map((p, index) => (
              <Grid container spacing={1} key={index} sx={{ mb: 1 }} alignItems="center">
                <Grid size={{ xs: 5 }}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Name"
                    value={p.name}
                    onChange={(e) => setParam(index, "name", e.target.value)}
                    slotProps={{ htmlInput: { maxLength: 60, "aria-label": `Parameter ${index + 1} name` } }}
                  />
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Value"
                    value={p.value}
                    onChange={(e) => setParam(index, "value", e.target.value)}
                    slotProps={{ htmlInput: { maxLength: 120, "aria-label": `Parameter ${index + 1} value` } }}
                  />
                </Grid>
                <Grid size={{ xs: 1 }}>
                  <IconButton
                    aria-label={`Remove parameter ${index + 1}`}
                    onClick={() =>
                      setParams((prev) => {
                        const next = prev.filter((_x, i) => i !== index);
                        return next.length ? next : [{ name: "", value: "" }];
                      })
                    }
                  >
                    <DeleteOutlined fontSize="small" />
                  </IconButton>
                </Grid>
              </Grid>
            ))}
            <Button
              size="small"
              startIcon={<Add />}
              disabled={params.length >= MAX_PARAMETERS}
              onClick={() => setParams((prev) => [...prev, { name: "", value: "" }])}
            >
              Add parameter
            </Button>
          </Grid>
        </Grid>
        <SubmitAndReset submitText="Save" />
      </form>
    </Drawer>
  );
};

ComputationForm.propTypes = {
  editor: PropTypes.func.isRequired,
};

export default ComputationForm;
