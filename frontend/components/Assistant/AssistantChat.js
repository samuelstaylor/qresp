import { useContext, useEffect, useRef, useState } from "react";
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
  TextField,
  Typography,
} from "@mui/material";
import { Add, AutoAwesome, LockOutlined, Send, WarningAmber } from "@mui/icons-material";

import AuthContext from "../../Context/Auth/authContext";
import { AI_PRIVACY, AI_RESTRICTIONS, AI_WHERE, modelLabel } from "../../Utils/aiProvider";
import { readAiConsent, saveAiConsent } from "../../Utils/artifactSearch";
import {
  EXAMPLE_QUESTIONS,
  MAX_MESSAGE_CHARS,
  RECORD_QUESTIONS,
  addProgress,
  buildChatBody,
  newConversationId,
  streamChat,
  tokensLabel,
} from "../../Utils/chat";
import AssistantAnswer from "./AssistantAnswer";

const MAROON = "#800000";

export const VerifyBanner = () => (
  <Alert severity="info" icon={<WarningAmber />} sx={{ mb: 2 }} data-testid="assistant-verify-banner">
    <strong>Verify before running.</strong> Answers come from curated records, and every curated step links its
    source: open it and check the script and its inputs before you run anything. Parts marked{" "}
    <strong>AI suggestion</strong> were written by Claude and are not part of any record. The assistant cannot
    browse the web or run code.
  </Alert>
);

const csrf = async () => {
  try {
    const res = await axios.get("/api/auth/me");
    return (res.data && res.data.csrf_token) || "";
  } catch (e) {
    return "";
  }
};

const AssistantChat = ({ recordId, recordTitle, loginHref, fetchImpl }) => {
  const { authenticated } = useContext(AuthContext) || {};
  const [consented, setConsented] = useState(false);
  const [agree, setAgree] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [conversationId, setConversationId] = useState("");
  const [turns, setTurns] = useState([]);
  const [message, setMessage] = useState("");
  const [limitReached, setLimitReached] = useState(false);
  const [about, setAbout] = useState(recordId ? { id: recordId, title: recordTitle || "" } : null);
  const endRef = useRef(null);

  useEffect(() => {
    setConsented(readAiConsent());
    setConversationId(newConversationId());
  }, []);

  useEffect(() => {
    setAbout(recordId ? { id: recordId, title: recordTitle || "" } : null);
  }, [recordId, recordTitle]);

  useEffect(() => {
    if (endRef.current && endRef.current.scrollIntoView) endRef.current.scrollIntoView({ block: "nearest" });
  }, [turns.length]);

  const busy = turns.some((t) => t.pending);

  const update = (index, change) =>
    setTurns((prev) => prev.map((t, i) => (i === index ? { ...t, ...change(t) } : t)));

  const ask = async (text) => {
    const question = String(text || "").trim();
    if (question.length < 3 || busy || limitReached) return;
    const index = turns.length;
    const earlier = turns;
    setTurns((prev) => [...prev, { question, pending: true, progress: [], result: null, error: "" }]);
    setMessage("");
    const body = buildChatBody({
      message: question,
      conversationId,
      turns: earlier,
      recordId: about ? about.id : "",
      includePrivate,
    });
    try {
      await streamChat({
        body,
        csrfToken: await csrf(),
        fetchImpl,
        onEvent: (event) => {
          if (event.type === "start" && event.record) {
            setAbout((prev) => ({ id: event.record.id, title: event.record.title || (prev && prev.title) || "" }));
          } else if (event.type === "answer") {
            update(index, () => ({ result: event.answer, model: event.model, usage: event.usage, pending: false }));
          } else if (event.type === "error") {
            update(index, () => ({ error: event.error, pending: false }));
          } else {
            update(index, (t) => ({ progress: addProgress(t.progress, event) }));
          }
        },
      });
      update(index, (t) => (t.pending ? { pending: false, error: "The answer stopped early. Please try again." } : {}));
    } catch (err) {
      if (err.limitReached) setLimitReached(true);
      update(index, () => ({ pending: false, error: err.message || "The assistant could not answer." }));
    }
  };

  const restart = () => {
    setTurns([]);
    setLimitReached(false);
    setConversationId(newConversationId());
  };

  const agreeAndStart = () => {
    saveAiConsent(true);
    setConsented(true);
  };

  if (!authenticated) {
    return (
      <Paper variant="outlined" sx={{ p: 2.5 }} data-testid="assistant-signin">
        <Typography variant="body1">
          <Link component={NextLink} href={loginHref} sx={{ color: MAROON, fontWeight: 600 }}>
            Sign in
          </Link>{" "}
          to ask the research assistant. It finds curated records that tackled a problem like yours and points you
          to the exact scripts and data they used.
        </Typography>
      </Paper>
    );
  }

  if (!consented) {
    return (
      <Paper variant="outlined" sx={{ p: 2.5 }} data-testid="assistant-consent">
        <Typography variant="body1" sx={{ mb: 1 }}>
          Claude searches the curated records for you, reads their scripts and workflows, and answers with links to
          every source it used.
        </Typography>
        <Typography variant="caption" color="text.secondary" component="p">
          {AI_WHERE} {AI_PRIVACY} Each question uses one AI request from your daily limit. Only token counts are
          logged; your questions and the answers are not stored.
        </Typography>
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
              slotProps={{ input: { "data-testid": "assistant-consent-box" } }}
            />
          }
          label={<Typography variant="body2">{AI_RESTRICTIONS}</Typography>}
        />
        <Box>
          <Button
            variant="contained"
            disableElevation
            disabled={!agree}
            onClick={agreeAndStart}
            startIcon={<AutoAwesome />}
            sx={{ bgcolor: MAROON, "&:hover": { bgcolor: "#5c0000" } }}
            data-testid="assistant-consent-start"
          >
            Start
          </Button>
        </Box>
      </Paper>
    );
  }

  const last = [...turns].reverse().find((t) => t.usage);
  const examples = about ? RECORD_QUESTIONS : EXAMPLE_QUESTIONS;

  return (
    <Box data-testid="assistant-chat">
      <VerifyBanner />
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", mb: 1.5 }}>
        {about && (
          <Chip
            label={`About: ${about.title || "this record"}`}
            onDelete={turns.length ? undefined : () => setAbout(null)}
            sx={{ maxWidth: 520, borderColor: MAROON }}
            variant="outlined"
            data-testid="assistant-about"
          />
        )}
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={includePrivate}
              onChange={(e) => setIncludePrivate(e.target.checked)}
              slotProps={{ input: { "data-testid": "assistant-private" } }}
            />
          }
          label={
            <Typography variant="body2" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
              <LockOutlined sx={{ fontSize: 16 }} /> Include private records I can view
            </Typography>
          }
        />
        <Box sx={{ flex: 1 }} />
        {turns.length > 0 && (
          <Button size="small" startIcon={<Add />} onClick={restart} disabled={busy} data-testid="assistant-new">
            New conversation
          </Button>
        )}
      </Box>

      {turns.map((turn, i) => (
        <Box key={i} sx={{ mb: 2.5 }} data-testid="assistant-turn">
          <Paper elevation={0} sx={{ p: 1.5, mb: 1, bgcolor: "#f6eeee", borderRadius: 2, ml: { md: 8 } }}>
            <Typography variant="body1" sx={{ whiteSpace: "pre-line" }}>{turn.question}</Typography>
          </Paper>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
            {turn.pending && (
              <Box data-testid="assistant-progress">
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <CircularProgress size={18} />
                  <Typography variant="body2" color="text.secondary">
                    {turn.progress[turn.progress.length - 1] || "Starting"}…
                  </Typography>
                </Box>
                {turn.progress.length > 1 && (
                  <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 4.5 }}>
                    {turn.progress.slice(0, -1).map((p, j) => (
                      <Typography key={j} component="li" variant="caption" color="text.secondary">{p}</Typography>
                    ))}
                  </Box>
                )}
              </Box>
            )}
            {turn.error && <Alert severity="warning">{turn.error}</Alert>}
            {turn.result && <AssistantAnswer result={turn.result} onFollowUp={ask} disabled={busy || limitReached} />}
            {turn.result && turn.model && (
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
                Answered by {modelLabel(turn.model)} from {turn.usage ? turn.usage.tool_calls : 0} lookups in the
                curated records.
              </Typography>
            )}
          </Paper>
        </Box>
      ))}
      <div ref={endRef} />

      {limitReached ? (
        <Alert
          severity="info"
          action={<Button size="small" onClick={restart}>New conversation</Button>}
          data-testid="assistant-limit"
        >
          This conversation has reached its length limit. Start a new one to keep asking.
        </Alert>
      ) : (
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            ask(message);
          }}
          sx={{ display: "flex", gap: 1, alignItems: "flex-end" }}
        >
          <TextField
            fullWidth
            multiline
            minRows={2}
            maxRows={8}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(message);
              }
            }}
            placeholder={
              about
                ? "Ask about this record: how a figure was made, which script to start from…"
                : "Describe the problem you are working on, or ask about a paper…"
            }
            slotProps={{ htmlInput: { maxLength: MAX_MESSAGE_CHARS, "aria-label": "Ask the research assistant" } }}
          />
          <Button
            type="submit"
            variant="contained"
            disableElevation
            disabled={busy || message.trim().length < 3}
            endIcon={<Send />}
            sx={{ bgcolor: MAROON, "&:hover": { bgcolor: "#5c0000" }, whiteSpace: "nowrap", height: 40 }}
            data-testid="assistant-send"
          >
            Ask
          </Button>
        </Box>
      )}
      {turns.length === 0 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 1.5 }}>
          {examples.map((q) => (
            <Chip
              key={q}
              size="small"
              variant="outlined"
              label={q}
              onClick={() => ask(q)}
              disabled={busy}
              sx={{ maxWidth: "100%", height: "auto", "& .MuiChip-label": { whiteSpace: "normal", py: 0.5 } }}
            />
          ))}
        </Box>
      )}
      {last && tokensLabel(last.usage) && (
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
          {tokensLabel(last.usage)}
        </Typography>
      )}
    </Box>
  );
};

AssistantChat.propTypes = {
  recordId: PropTypes.string,
  recordTitle: PropTypes.string,
  loginHref: PropTypes.string.isRequired,
  fetchImpl: PropTypes.func,
};

export default AssistantChat;
