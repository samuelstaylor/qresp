import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/router";
import NextLink from "next/link";
import axios from "axios";

import {
  Alert,
  Box,
  Button,
  Container,
  FormControlLabel,
  LinearProgress,
  Link,
  Paper,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import { ArrowBack } from "@mui/icons-material";

import SEO from "../components/seo";
import ExploreTabs from "../components/Explore/ExploreTabs";
import { FigurePreview } from "../components/ArtifactSearch/ArtifactCard";
import CompareAi from "../components/Compare/CompareAi";
import { COMPUTATION_FIELDS } from "../Utils/computation";
import { compareRows, idsFromQuery } from "../Utils/discover";

const MAROON = "#800000";
const DIFF = "#fff4d6";

const Cell = ({ row, record }) => {
  const value = row.get(record);
  if (row.key === "figures") {
    const figures = record.figures || [];
    if (!figures.length) return <Typography variant="body2" color="text.secondary">—</Typography>;
    return (
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 0.75 }}>
        {figures.map((figure) => (
          <Tooltip key={figure.id} title={figure.text || figure.label || ""}>
            <Box
              component={NextLink}
              href={`/paperdetails/${record.id}`}
              sx={{ display: "block", height: 90, border: "1px solid #eee", borderRadius: 1, overflow: "hidden" }}
              aria-label={figure.label || "Figure"}
            >
              <FigurePreview result={figure} />
            </Box>
          </Tooltip>
        ))}
      </Box>
    );
  }
  if (!value.length) return <Typography variant="body2" color="text.secondary">—</Typography>;
  return <Typography variant="body2">{value.join(", ")}</Typography>;
};

const ComparePage = () => {
  const router = useRouter();
  const ids = idsFromQuery(router.query || {});
  const key = ids.join(",");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [onlyDiff, setOnlyDiff] = useState(false);

  useEffect(() => {
    if (!router.isReady) return undefined;
    let live = true;
    setLoading(true);
    setError("");
    axios
      .get("/api/discover/compare", { params: { ids: key } })
      .then((res) => {
        if (live) setData(res.data || null);
      })
      .catch((err) => {
        if (!live) return;
        setData(null);
        setError(
          (err && err.response && err.response.data && err.response.data.error) ||
            "The comparison could not be loaded. Please try again."
        );
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [router.isReady, key]);

  const records = (data && data.records) || [];
  const rows = compareRows(records, (data && data.parameter_names) || []);
  const shown = onlyDiff ? rows.filter((r) => r.differs || r.always) : rows;

  return (
    <Fragment>
      <SEO
        title="Qresp | Compare records"
        description="Calculation details, codes and figures of curated records side by side."
        author="Qresp"
      />
      <Container maxWidth="xl">
        <Box sx={{ display: "flex", flexDirection: "column", mt: 4, mb: 8 }}>
          <Typography
            variant="overline"
            component="div"
            sx={{ color: MAROON, letterSpacing: "0.1em", fontWeight: 700, lineHeight: 1.8 }}
          >
            Explore
          </Typography>
          <ExploreTabs current="discover" />
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap", mb: 1 }}>
            <Typography
              variant="h4"
              component="h1"
              sx={{ fontWeight: 700, color: "#222", fontSize: { xs: "1.5rem", md: "2rem" }, flex: 1 }}
            >
              Compare records
            </Typography>
            <Button component={NextLink} href="/discover" startIcon={<ArrowBack />}>
              Back to records
            </Button>
          </Box>
          <Typography variant="body1" sx={{ color: "#555", mb: 2, maxWidth: 820 }}>
            Claude summarizes how the records differ and answers your
            questions about them; the table below shows what each record&apos;s
            curator entered, with rows that differ highlighted. A dash means a
            detail was not given, not that it was absent from the work.
          </Typography>

          {loading && <LinearProgress sx={{ mb: 1 }} />}
          {error && <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert>}
          {data && data.missing > 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {data.missing} of the chosen records {data.missing === 1 ? "is" : "are"} not
              public or no longer exist{data.missing === 1 ? "s" : ""}, so {data.missing === 1 ? "it is" : "they are"} not shown.
            </Alert>
          )}

          {records.length >= 2 && (
            <CompareAi
              ids={records.map((r) => r.id)}
              titles={Object.fromEntries(records.map((r) => [r.id, r.title]))}
              loginHref={`/login?next=${encodeURIComponent(router.asPath || "/compare")}`}
            />
          )}

          {records.length > 0 && (
            <>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700, mb: 0.5 }}>
                Side by side
              </Typography>
              <FormControlLabel
                control={<Switch checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />}
                label="Show only rows that differ"
                sx={{ mb: 1 }}
              />
              <TableContainer component={Paper} variant="outlined">
                <Table size="small" aria-label="Records compared" data-testid="compare-table">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: 170 }} />
                      {records.map((record) => (
                        <TableCell key={record.id} sx={{ verticalAlign: "top", minWidth: 220 }}>
                          <Link
                            component={NextLink}
                            href={`/paperdetails/${record.id}`}
                            underline="hover"
                            sx={{ fontWeight: 600, color: "#222" }}
                          >
                            {record.title || "Untitled record"}
                          </Link>
                          <Typography variant="caption" color="text.secondary" component="div">
                            {[record.authors.slice(0, 3).join(", ") + (record.authors.length > 3 ? " et al." : ""),
                              record.journal, record.year].filter(Boolean).join(" · ")}
                          </Typography>
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {shown.map((row) => (
                      <TableRow key={row.key} data-testid={`compare-row-${row.key}`} data-differs={row.differs ? "true" : "false"}>
                        <TableCell component="th" scope="row" sx={{ fontWeight: 600, verticalAlign: "top" }}>
                          {row.label}
                        </TableCell>
                        {records.map((record) => (
                          <TableCell
                            key={record.id}
                            sx={{ verticalAlign: "top", bgcolor: row.differs ? DIFF : undefined }}
                          >
                            <Cell row={row} record={record} />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              {records.every((r) => !COMPUTATION_FIELDS.some((f) => (r.computation[f.key] || []).length)) && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                  None of these records has calculation details yet.
                </Typography>
              )}
            </>
          )}
        </Box>
      </Container>
    </Fragment>
  );
};

export default ComparePage;
