import { useContext, useEffect, useState } from "react";
import PropTypes from "prop-types";
import NextLink from "next/link";
import axios from "axios";

import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  Link,
  Paper,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { AutoAwesome } from "@mui/icons-material";

import AuthContext from "../../Context/Auth/authContext";
import { AI_PRIVACY, AI_RESTRICTIONS, AI_WHERE, modelLabel } from "../../Utils/aiProvider";
import { readAiConsent, saveAiConsent } from "../../Utils/artifactSearch";
import {
  EXAMPLE_QUESTIONS,
  MAX_QUESTION_CHARS,
  buildCompareBody,
  compareAiError,
  readCachedOverview,
  saveCachedOverview,
} from "../../Utils/compareAi";

const MAROON = "#800000";
const PATH = "/api/assist/compare-records";

const Sources = ({ sources }) => {
  if (!sources || !sources.length) return null;
  return (
    <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
      Claude read each record&apos;s curated details
      {sources.some((s) => s.files_read.length) ? " and these input files: " : "; no input files were found in their folders."}
      {sources
        .filter((s) => s.files_read.length)
        .map((s) => `${s.title || "Untitled"} (${s.files_read.join(", ")})`)
        .join("; ")}
    </Typography>
  );
};

Sources.propTypes = { sources: PropTypes.array };

const CompareAi = ({ ids, titles, loginHref }) => {
  const { authenticated } = useContext(AuthContext) || {};
  // Off on every page load: Claude is an optional extra, and nothing is sent
  // until the reader turns it on AND asks (summary or question).
  const [enabled, setEnabled] = useState(false);
  const [consented, setConsented] = useState(false);
  const [agree, setAgree] = useState(false);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [thread, setThread] = useState([]);
  const [question, setQuestion] = useState("");

  useEffect(() => {
    setConsented(readAiConsent());
  }, []);

  const titleOf = (id) => titles[id] || "Untitled record";

  const runOverview = async () => {
    // The same comparison summarized earlier this session is shown again
    // without another AI request.
    const cached = readCachedOverview(ids);
    if (cached) {
      setOverview(cached);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await axios.post(PATH, buildCompareBody(ids));
      setOverview(res.data);
      saveCachedOverview(ids, res.data);
    } catch (err) {
      setError(compareAiError(err));
    } finally {
      setLoading(false);
    }
  };

  const ask = async (text) => {
    const q = String(text || "").trim();
    if (q.length < 3) return;
    const index = thread.length;
    setThread((prev) => [...prev, { question: q, result: null, error: "" }]);
    setQuestion("");
    try {
      const res = await axios.post(PATH, buildCompareBody(ids, q, thread));
      setThread((prev) => prev.map((t, i) => (i === index ? { ...t, result: res.data } : t)));
    } catch (err) {
      setThread((prev) => prev.map((t, i) => (i === index ? { ...t, error: compareAiError(err) } : t)));
    }
  };

  const agreeAndRun = () => {
    saveAiConsent(true);
    setConsented(true);
    runOverview();
  };

  const busy = thread.some((t) => !t.result && !t.error);

  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2.5, borderColor: "#e6d5d5" }} data-testid="compare-ai">
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <AutoAwesome sx={{ color: MAROON }} fontSize="small" />
        <Typography variant="h6" component="h2" sx={{ fontSize: "1.1rem", fontWeight: 700, flex: 1 }}>
          Compare with Claude{" "}
          <Typography component="span" variant="body2" color="text.secondary">(optional)</Typography>
        </Typography>
        <FormControlLabel
          control={
            <Switch
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              slotProps={{ input: { "data-testid": "compare-ai-enable" } }}
            />
          }
          label="Use Claude"
          sx={{ mr: 0 }}
        />
      </Box>

      {!enabled ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Turn on to have Claude summarize how these records differ and answer
          questions about specific settings, such as convergence thresholds or
          k-points. Nothing is sent to Claude until you ask.
        </Typography>
      ) : !authenticated ? (
        <Typography variant="body2" color="text.secondary">
          <Link component={NextLink} href={loginHref} sx={{ color: MAROON, fontWeight: 600 }}>
            Sign in
          </Link>{" "}
          to get Claude&apos;s overview of how these records differ and ask it
          about specific settings, such as convergence thresholds or k-points.
        </Typography>
      ) : !consented ? (
        <Box>
          <Typography variant="body2" sx={{ mb: 1 }}>
            Claude reads these public records&apos; curated details and the
            simulation input files in their folders, summarizes how they
            differ, and answers your questions record by record.
          </Typography>
          <Typography variant="caption" color="text.secondary" component="p">
            {AI_WHERE} {AI_PRIVACY} Each overview or question uses one AI request
            from your daily limit.
          </Typography>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={agree}
                onChange={(e) => setAgree(e.target.checked)}
                slotProps={{ input: { "data-testid": "compare-ai-consent" } }}
              />
            }
            label={<Typography variant="body2">{AI_RESTRICTIONS}</Typography>}
          />
          <Box>
            <Button
              variant="contained"
              disableElevation
              disabled={!agree}
              onClick={agreeAndRun}
              startIcon={<AutoAwesome />}
              sx={{ bgcolor: MAROON, "&:hover": { bgcolor: "#5c0000" } }}
              data-testid="compare-ai-start"
            >
              Summarize the differences
            </Button>
          </Box>
        </Box>
      ) : (
        <Box>
          {!overview && !loading && (
            <Button
              variant="outlined"
              onClick={runOverview}
              startIcon={<AutoAwesome />}
              sx={{ my: 1, color: MAROON, borderColor: MAROON }}
              data-testid="compare-ai-summarize"
            >
              Summarize the differences
            </Button>
          )}
          {loading && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, my: 1 }}>
              <CircularProgress size={18} />
              <Typography variant="body2" color="text.secondary">
                Claude is reading the records and their input files…
              </Typography>
            </Box>
          )}
          {error && (
            <Alert
              severity="warning"
              sx={{ my: 1 }}
              action={<Button size="small" onClick={runOverview}>Try again</Button>}
            >
              {error}
            </Alert>
          )}

          {overview && (
            <Box data-testid="compare-ai-overview">
              <Typography variant="body1" sx={{ mb: 1.5 }}>
                {overview.summary}
              </Typography>
              {overview.similarities && overview.similarities.length > 0 && (
                <Box sx={{ mb: 1.5 }}>
                  <Typography variant="subtitle2">In common</Typography>
                  <Box component="ul" sx={{ m: 0, pl: 3 }}>
                    {overview.similarities.map((s) => (
                      <Typography component="li" variant="body2" key={s}>{s}</Typography>
                    ))}
                  </Box>
                </Box>
              )}
              {overview.differences && overview.differences.length > 0 && (
                <Box sx={{ overflowX: "auto", mb: 1 }}>
                  <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Where they differ</Typography>
                  <Table size="small" aria-label="Differences found by Claude">
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ width: 160 }} />
                        {ids.map((id) => (
                          <TableCell key={id} sx={{ fontWeight: 600, minWidth: 180 }}>{titleOf(id)}</TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {overview.differences.map((row) => (
                        <TableRow key={row.aspect}>
                          <TableCell component="th" scope="row" sx={{ fontWeight: 600, verticalAlign: "top" }}>
                            {row.aspect}
                          </TableCell>
                          {ids.map((id) => {
                            const v = row.values.find((x) => x.id === id) || { value: "not given", evidence: "" };
                            return (
                              <TableCell key={id} sx={{ verticalAlign: "top" }}>
                                <Typography variant="body2">{v.value}</Typography>
                                {v.evidence && (
                                  <Typography variant="caption" color="text.secondary">{v.evidence}</Typography>
                                )}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              )}
              {(overview.caveats || []).map((c) => (
                <Typography key={c} variant="caption" color="text.secondary" component="p">Note: {c}</Typography>
              ))}
              <Sources sources={overview.sources} />
            </Box>
          )}

          {thread.map((turn, i) => (
            <Box key={i} sx={{ mt: 2, pt: 1.5, borderTop: "1px solid #eee" }} data-testid="compare-ai-turn">
              <Typography variant="subtitle2" sx={{ color: MAROON }}>{turn.question}</Typography>
              {!turn.result && !turn.error && (
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5 }}>
                  <CircularProgress size={16} />
                  <Typography variant="body2" color="text.secondary">Claude is checking each record…</Typography>
                </Box>
              )}
              {turn.error && <Alert severity="warning" sx={{ mt: 0.5 }}>{turn.error}</Alert>}
              {turn.result && (
                <>
                  <Typography variant="body2" sx={{ mt: 0.5, mb: 1 }}>{turn.result.answer}</Typography>
                  <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: `repeat(${Math.min(ids.length, 3)}, 1fr)` } }}>
                    {turn.result.per_record.map((r) => (
                      <Paper key={r.id} variant="outlined" sx={{ p: 1.25, bgcolor: r.found ? "#fff" : "#fafafa" }}>
                        <Typography variant="caption" sx={{ fontWeight: 700 }} component="div">
                          {titleOf(r.id)}
                        </Typography>
                        <Typography variant="body2">{r.answer}</Typography>
                        {r.evidence ? (
                          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
                            Evidence: {r.evidence}
                          </Typography>
                        ) : null}
                        {!r.found && <Chip size="small" label="Not found in the data read" sx={{ mt: 0.5 }} />}
                      </Paper>
                    ))}
                  </Box>
                  {(turn.result.caveats || []).map((c) => (
                    <Typography key={c} variant="caption" color="text.secondary" component="p">Note: {c}</Typography>
                  ))}
                </>
              )}
            </Box>
          ))}

          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              ask(question);
            }}
            sx={{ mt: 2, display: "flex", gap: 1, alignItems: "flex-start" }}
          >
            <TextField
              fullWidth
              size="small"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about specific settings, e.g. which energy convergence threshold each used"
              slotProps={{ htmlInput: { maxLength: MAX_QUESTION_CHARS, "aria-label": "Ask Claude about these records" } }}
            />
            <Button
              type="submit"
              variant="contained"
              disableElevation
              disabled={busy || question.trim().length < 3}
              sx={{ bgcolor: MAROON, "&:hover": { bgcolor: "#5c0000" }, whiteSpace: "nowrap" }}
              data-testid="compare-ai-ask"
            >
              Ask
            </Button>
          </Box>
          {thread.length === 0 && (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 1 }}>
              {EXAMPLE_QUESTIONS.map((q) => (
                <Chip key={q} size="small" variant="outlined" label={q} onClick={() => ask(q)} disabled={busy} />
              ))}
            </Box>
          )}
          {overview && overview.model && (
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
              Answers by {modelLabel(overview.model)}, from the curated records and the input files read; check the
              evidence before relying on a value.
            </Typography>
          )}
        </Box>
      )}
    </Paper>
  );
};

CompareAi.propTypes = {
  ids: PropTypes.arrayOf(PropTypes.string).isRequired,
  titles: PropTypes.object.isRequired,
  loginHref: PropTypes.string.isRequired,
};

export default CompareAi;
