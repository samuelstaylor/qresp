import { useEffect, useState } from "react";
import axios from "axios";

import {
  Alert,
  Box,
  CircularProgress,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";

// Admin cost dashboard for the research assistant (roadmap Idea 5), backed by
// GET /api/admin/chat-usage. Token counts per conversation only -- the
// backend never stores questions or answers.
export const money = (value) => `$${Number(value || 0).toFixed(2)}`;
export const tokens = (value) => Number(value || 0).toLocaleString("en-US");

const Stat = ({ label, value }) => (
  <Paper variant="outlined" sx={{ p: 1.5, minWidth: 150 }}>
    <Typography variant="caption" color="text.secondary">{label}</Typography>
    <Typography variant="h6" sx={{ fontWeight: 700 }}>{value}</Typography>
  </Paper>
);

const UsageTable = ({ rows, first, firstLabel }) => (
  <Box sx={{ overflowX: "auto", mb: 2 }}>
    <Table size="small" aria-label={`Assistant usage by ${firstLabel.toLowerCase()}`}>
      <TableHead>
        <TableRow>
          <TableCell>{firstLabel}</TableCell>
          <TableCell align="right">Conversations</TableCell>
          <TableCell align="right">Questions</TableCell>
          <TableCell align="right">Tool calls</TableCell>
          <TableCell align="right">Input tokens</TableCell>
          <TableCell align="right">Output tokens</TableCell>
          <TableCell align="right">Failed</TableCell>
          <TableCell align="right">Est. cost</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row[first]}>
            <TableCell>{row[first]}</TableCell>
            <TableCell align="right">{row.conversations}</TableCell>
            <TableCell align="right">{row.turns}</TableCell>
            <TableCell align="right">{row.tool_calls}</TableCell>
            <TableCell align="right">{tokens(row.input_tokens)}</TableCell>
            <TableCell align="right">{tokens(row.output_tokens)}</TableCell>
            <TableCell align="right">{row.failures}</TableCell>
            <TableCell align="right">{money(row.estimated_cost_usd)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </Box>
);

const AssistantUsage = () => {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setError("");
    axios
      .get("/api/admin/chat-usage", { params: { days } })
      .then((res) => {
        if (live) setData(res.data);
      })
      .catch(() => {
        if (live) setError("Could not load research assistant usage.");
      });
    return () => {
      live = false;
    };
  }, [days]);

  if (error) return <Alert severity="warning">{error}</Alert>;
  if (!data) return <CircularProgress size={24} sx={{ color: "#800000" }} />;

  const { totals } = data;
  return (
    <Box data-testid="assistant-usage">
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2, flexWrap: "wrap" }}>
        <TextField
          select
          size="small"
          label="Period"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          sx={{ width: 160 }}
        >
          {[7, 30, 90, 365].map((d) => (
            <MenuItem key={d} value={d}>Last {d} days</MenuItem>
          ))}
        </TextField>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 240 }}>
          {data.note} Prices: {money(data.prices.input_per_million)} per million input tokens,{" "}
          {money(data.prices.output_per_million)} per million output tokens. Each conversation is capped at{" "}
          {tokens(data.conversation_limit)} tokens.
        </Typography>
      </Box>
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", mb: 2 }}>
        <Stat label="Estimated cost" value={money(totals.estimated_cost_usd)} />
        <Stat label="Conversations" value={totals.conversations} />
        <Stat label="Questions" value={totals.turns} />
        <Stat label="Tokens (in / out)" value={`${tokens(totals.input_tokens)} / ${tokens(totals.output_tokens)}`} />
      </Box>
      {data.per_day.length === 0 ? (
        <Typography color="text.secondary">No research assistant use in this period.</Typography>
      ) : (
        <>
          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>By day (day each conversation started)</Typography>
          <UsageTable rows={data.per_day} first="day" firstLabel="Day" />
          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>By person (highest cost first)</Typography>
          <UsageTable rows={data.per_user} first="email" firstLabel="Person" />
        </>
      )}
    </Box>
  );
};

export default AssistantUsage;
