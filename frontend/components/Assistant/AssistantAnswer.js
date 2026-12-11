import PropTypes from "prop-types";
import NextLink from "next/link";

import { Alert, Box, Chip, Link, Paper, Tooltip, Typography } from "@mui/material";
import { AutoAwesome, DescriptionOutlined, ReportProblemOutlined } from "@mui/icons-material";

import { citationsFor, sourceParts } from "../../Utils/chat";

const MAROON = "#800000";
const SUGGESTION = "#7a4f01";

// "Source: record | artifact | file", each part a link when there is one.
export const SourceBox = ({ citation }) => (
  <Paper
    variant="outlined"
    sx={{ p: 1.25, display: "flex", gap: 1, alignItems: "flex-start", borderColor: "#e6d5d5" }}
    data-testid="assistant-source"
    id={`source-${citation.ref}`}
  >
    <DescriptionOutlined fontSize="small" sx={{ color: MAROON, mt: 0.25 }} />
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="body2" sx={{ wordBreak: "break-word" }}>
        <Box component="span" sx={{ fontWeight: 700, mr: 0.5 }}>
          [{citation.ref}] Source:
        </Box>
        <Link component={NextLink} href={citation.record_url} sx={{ color: MAROON, fontWeight: 600 }}>
          {citation.record_title || "Untitled record"}
        </Link>
        {citation.artifact_label ? ` | ${citation.artifact_label}` : ""}
        {citation.path ? " | " : ""}
        {citation.path &&
          (citation.file_url ? (
            <Link href={citation.file_url} target="_blank" rel="noopener noreferrer" sx={{ fontFamily: "monospace" }}>
              {citation.path}
            </Link>
          ) : (
            <Box component="span" sx={{ fontFamily: "monospace" }}>{citation.path}</Box>
          ))}
      </Typography>
      {citation.note && (
        <Typography variant="caption" color="text.secondary" component="div">
          {citation.note}
        </Typography>
      )}
      {citation.path_verified === false && (
        <Typography variant="caption" color="warning.main" component="div">
          The file path Claude gave was not among the files it retrieved, so it was removed.
        </Typography>
      )}
    </Box>
  </Paper>
);

SourceBox.propTypes = { citation: PropTypes.object.isRequired };

export const AiBadge = () => (
  <Chip
    size="small"
    icon={<AutoAwesome sx={{ fontSize: 14 }} />}
    label="AI suggestion"
    sx={{ bgcolor: "#fff4d6", color: SUGGESTION, fontWeight: 700, "& .MuiChip-icon": { color: SUGGESTION } }}
    data-testid="ai-suggestion-badge"
  />
);

const RefChip = ({ citation }) => (
  <Tooltip title={sourceParts(citation).join(" | ")}>
    <Chip
      size="small"
      variant="outlined"
      label={citation.ref}
      component="a"
      href={`#source-${citation.ref}`}
      clickable
      sx={{ ml: 0.5, height: 20, fontSize: "0.7rem", borderColor: MAROON, color: MAROON }}
    />
  </Tooltip>
);

RefChip.propTypes = { citation: PropTypes.object.isRequired };

const AssistantAnswer = ({ result, onFollowUp, disabled }) => {
  const citations = result.citations || [];
  return (
    <Box data-testid="assistant-answer">
      {result.uncited && (
        <Alert severity="warning" icon={<ReportProblemOutlined />} sx={{ mb: 1.5 }} data-testid="assistant-uncited">
          No curated record supports this answer, so treat all of it as an AI suggestion.
        </Alert>
      )}
      <Typography variant="body1" sx={{ mb: 1.5, whiteSpace: "pre-line" }}>
        {result.answer}
      </Typography>

      {result.steps && result.steps.length > 0 && (
        <Box component="ol" sx={{ m: 0, mb: 1.5, pl: 3 }}>
          {result.steps.map((step, i) => (
            <Typography component="li" variant="body2" key={i} sx={{ mb: 0.75 }} data-testid="assistant-step">
              {step.text}
              {citationsFor(step.citations, citations).map((c) => (
                <RefChip key={c.ref} citation={c} />
              ))}
              {step.uncited && (
                <Chip
                  size="small"
                  label="no source"
                  color="warning"
                  variant="outlined"
                  sx={{ ml: 0.5, height: 20, fontSize: "0.7rem" }}
                  data-testid="assistant-step-uncited"
                />
              )}
            </Typography>
          ))}
        </Box>
      )}

      {citations.length > 0 && (
        <Box sx={{ display: "grid", gap: 0.75, mb: 1.5 }}>
          <Typography variant="subtitle2">Sources from curated records</Typography>
          {citations.map((c) => (
            <SourceBox key={c.ref} citation={c} />
          ))}
        </Box>
      )}
      {result.rejected_citations > 0 && (
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
          {result.rejected_citations === 1
            ? "One citation pointed at something Claude had not retrieved and was removed."
            : `${result.rejected_citations} citations pointed at things Claude had not retrieved and were removed.`}
        </Typography>
      )}

      {(result.ai_suggestions || []).map((s, i) => (
        <Paper
          key={i}
          variant="outlined"
          sx={{ p: 1.5, mb: 1.5, borderColor: "#f0d9a0", bgcolor: "#fffcf2" }}
          data-testid="assistant-suggestion"
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5, flexWrap: "wrap" }}>
            <AiBadge />
            <Typography variant="subtitle2">{s.title}</Typography>
          </Box>
          {s.text && (
            <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
              {s.text}
            </Typography>
          )}
          {s.code && (
            <Box
              component="pre"
              sx={{
                mt: 1, mb: 0, p: 1.25, bgcolor: "#1e1e1e", color: "#f5f5f5", borderRadius: 1,
                overflowX: "auto", fontSize: "0.8rem",
              }}
              aria-label={`${s.language || "Code"} suggested by Claude`}
            >
              <code>{s.code}</code>
            </Box>
          )}
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75 }}>
            {s.based_on && s.based_on.length
              ? `Adapted by Claude from ${s.based_on.join(", ")}; not part of any curated record.`
              : "Written by Claude; not part of any curated record."}
          </Typography>
        </Paper>
      ))}

      {result.related_records && result.related_records.length > 0 && (
        <Box sx={{ mb: 1.5 }}>
          <Typography variant="subtitle2">Also worth a look</Typography>
          <Box component="ul" sx={{ m: 0, pl: 3 }}>
            {result.related_records.map((r) => (
              <Typography component="li" variant="body2" key={r.record_id}>
                <Link component={NextLink} href={r.record_url} sx={{ color: MAROON, fontWeight: 600 }}>
                  {r.title || "Untitled record"}
                </Link>
                {r.why ? `: ${r.why}` : ""}
              </Typography>
            ))}
          </Box>
        </Box>
      )}

      {onFollowUp && result.follow_ups && result.follow_ups.length > 0 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
          {result.follow_ups.map((q) => (
            <Chip key={q} size="small" variant="outlined" label={q} onClick={() => onFollowUp(q)} disabled={disabled} />
          ))}
        </Box>
      )}
    </Box>
  );
};

AssistantAnswer.propTypes = {
  result: PropTypes.object.isRequired,
  onFollowUp: PropTypes.func,
  disabled: PropTypes.bool,
};

export default AssistantAnswer;
