import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import NextLink from "next/link";
import axios from "axios";

import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Container,
  FormControlLabel,
  IconButton,
  InputAdornment,
  LinearProgress,
  Link,
  Pagination,
  Paper,
  TextField,
  Typography,
} from "@mui/material";
import { Clear, Search as SearchIcon, Tune } from "@mui/icons-material";

import SEO from "../components/seo";
import ExploreTabs from "../components/Explore/ExploreTabs";
import { COMPUTATION_FIELDS, compareHref, hasComputation } from "../Utils/computation";
import { FILTERS, MAX_COMPARE, PAGE_SIZE, discoverParams, readQuery, toQuery } from "../Utils/discover";

const MAROON = "#800000";

const ResultCard = ({ record, selected, onToggle, canSelect, onFilter }) => {
  const comp = record.computation || {};
  const meta = [record.authors.slice(0, 4).join(", ") + (record.authors.length > 4 ? " et al." : ""),
                record.journal, record.year].filter(Boolean).join(" · ");
  return (
    <Paper
      variant="outlined"
      sx={{ p: 2, display: "flex", gap: 1.5, alignItems: "flex-start",
            borderColor: selected ? MAROON : undefined }}
      data-testid="discover-result"
    >
      <Checkbox
        checked={selected}
        disabled={!selected && !canSelect}
        onChange={() => onToggle(record)}
        slotProps={{ input: { "aria-label": `Compare ${record.title || "this record"}` } }}
        sx={{ mt: -0.5 }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Link
          component={NextLink}
          href={`/paperdetails/${record.id}`}
          underline="hover"
          sx={{ fontWeight: 600, color: "#222", fontSize: "1.05rem" }}
        >
          {record.title || "Untitled record"}
        </Link>
        {meta && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {meta}
          </Typography>
        )}
        {hasComputation(comp) ? (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mt: 1 }}>
            {COMPUTATION_FIELDS.map(({ key, filter, singular }) =>
              (comp[key] || []).map((value) => (
                <Chip
                  key={key + value}
                  size="small"
                  label={value}
                  title={`${singular}: show records with ${value}`}
                  onClick={() => onFilter(filter, value)}
                  variant="outlined"
                />
              ))
            )}
            {(record.codes || []).map((c) => (
              <Chip
                key={"code" + c.name}
                size="small"
                label={c.version ? `${c.name} ${c.version}` : c.name}
                title={`Code: show records using ${c.name}`}
                onClick={() => onFilter("code", c.name)}
                sx={{ bgcolor: "#f3ecec" }}
              />
            ))}
          </Box>
        ) : (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
            No calculation details yet
            {record.codes && record.codes.length
              ? ` · codes: ${record.codes.map((c) => c.name).join(", ")}`
              : ""}
          </Typography>
        )}
      </Box>
    </Paper>
  );
};

const DiscoverPage = () => {
  const router = useRouter();
  const current = useMemo(() => readQuery(router.query || {}), [router.query]);
  const [text, setText] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState([]);

  useEffect(() => {
    setText(current.q);
  }, [current.q]);

  const key = JSON.stringify(discoverParams(current));
  useEffect(() => {
    if (!router.isReady) return undefined;
    let live = true;
    setLoading(true);
    setError("");
    axios
      .get("/api/discover", { params: discoverParams(current) })
      .then((res) => {
        if (live) setData(res.data || null);
      })
      .catch((err) => {
        if (!live) return;
        const status = err && err.response && err.response.status;
        setError(
          status === 404
            ? "This Qresp server does not offer calculation discovery yet. If it was just updated, the backend needs a restart."
            : (err && err.response && err.response.data && err.response.data.error) ||
                "Records could not be loaded. Please try again."
        );
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [router.isReady, key]);

  const go = (next) => {
    router.push({ pathname: "/discover", query: toQuery(next) }, undefined, { shallow: true, scroll: false });
  };

  const setFilter = (param, value) => {
    const same = (current[param] || "").toLowerCase() === String(value || "").toLowerCase();
    go({ ...current, [param]: same ? "" : value, page: 1 });
  };

  const submit = (event) => {
    event.preventDefault();
    go({ ...current, q: text.trim(), page: 1 });
  };

  const toggle = (record) => {
    setSelected((prev) =>
      prev.some((r) => r.id === record.id)
        ? prev.filter((r) => r.id !== record.id)
        : prev.length >= MAX_COMPARE
        ? prev
        : [...prev, { id: record.id, title: record.title }]
    );
  };

  const active = FILTERS.filter(({ param }) => current[param]);
  const results = (data && data.results) || [];
  const total = (data && data.total) || 0;
  const coverage = (data && data.coverage) || { records: 0, with_details: 0 };
  const facets = (data && data.facets) || {};

  return (
    <Fragment>
      <SEO
        title="Qresp | Compare calculations"
        description="Find curated records by material, method, functional, pseudopotential or code, and compare them side by side."
        author="Qresp"
      />
      <Container maxWidth="lg">
        <Box sx={{ display: "flex", flexDirection: "column", mt: 4, mb: 12 }}>
          <Typography
            variant="overline"
            component="div"
            sx={{ color: MAROON, letterSpacing: "0.1em", fontWeight: 700, lineHeight: 1.8 }}
          >
            Explore
          </Typography>
          <ExploreTabs current="discover" />
          <Typography
            variant="h4"
            component="h1"
            sx={{ fontWeight: 700, color: "#222", fontSize: { xs: "1.6rem", md: "2.1rem" } }}
          >
            Compare calculations across records
          </Typography>
          <Typography variant="body1" sx={{ color: "#555", mt: 0.75, mb: 2.5, maxWidth: 760 }}>
            Find published records that studied the same material, or used the
            same method, functional, pseudopotential or code. Tick two to five
            records to see their setups and figures side by side.
          </Typography>

          <Paper
            component="form"
            role="search"
            onSubmit={submit}
            elevation={0}
            sx={{ border: "1px solid #ddd", borderRadius: 2, p: 1.5, mb: 2 }}
          >
            <TextField
              fullWidth
              size="small"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Optional question, e.g. band gaps of spin defects"
              slotProps={{
                htmlInput: { "aria-label": "Search records", maxLength: 300 },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon />
                    </InputAdornment>
                  ),
                  endAdornment: text ? (
                    <InputAdornment position="end">
                      <IconButton
                        aria-label="Clear search"
                        size="small"
                        onClick={() => {
                          setText("");
                          go({ ...current, q: "", page: 1 });
                        }}
                      >
                        <Clear fontSize="small" />
                      </IconButton>
                    </InputAdornment>
                  ) : null,
                },
              }}
            />
          </Paper>

          {active.length > 0 && (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 2, alignItems: "center" }}>
              <Typography variant="body2" color="text.secondary">
                Showing records with
              </Typography>
              {active.map(({ param, label }) => (
                <Chip
                  key={param}
                  label={`${label}: ${current[param]}`}
                  onDelete={() => setFilter(param, current[param])}
                  sx={{ bgcolor: MAROON, color: "#fff", "& .MuiChip-deleteIcon": { color: "#fff" } }}
                  data-testid={`discover-active-${param}`}
                />
              ))}
              <Button size="small" onClick={() => go({ q: current.q, page: 1 })}>
                Clear filters
              </Button>
            </Box>
          )}

          {loading && <LinearProgress sx={{ mb: 1 }} />}
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

          {data && coverage.with_details === 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              No published record has calculation details yet. Curators can
              add them in the <strong>Calculation Details</strong>{" "}
              section of
              the curator, which can also suggest them from the record&apos;s
              input files. Until then, filtering by code still works.
            </Alert>
          )}

          <Box sx={{ display: "flex", gap: 3, flexDirection: { xs: "column", md: "row" } }}>
            <Box component="aside" sx={{ width: { md: 260 }, flexShrink: 0 }} aria-label="Filters">
              {FILTERS.map(({ param, facet, label }) => {
                const options = facets[facet] || [];
                if (!options.length) return null;
                return (
                  <Box key={param} sx={{ mb: 2 }} data-testid={`discover-facet-${param}`}>
                    <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                      {label}
                    </Typography>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                      {options.slice(0, 15).map(({ value, count }) => {
                        const on = (current[param] || "").toLowerCase() === value.toLowerCase();
                        return (
                          <Chip
                            key={value}
                            size="small"
                            label={`${value} (${count})`}
                            onClick={() => setFilter(param, value)}
                            variant={on ? "filled" : "outlined"}
                            sx={on ? { bgcolor: MAROON, color: "#fff" } : undefined}
                            aria-pressed={on}
                          />
                        );
                      })}
                    </Box>
                  </Box>
                );
              })}
            </Box>

            <Box sx={{ flex: 1, minWidth: 0 }}>
              {data && (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }} data-testid="discover-total">
                  {total} record{total === 1 ? "" : "s"}
                  {coverage.records
                    ? ` · ${coverage.with_details} of ${coverage.records} published records have calculation details`
                    : ""}
                </Typography>
              )}
              <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
                {results.map((record) => (
                  <ResultCard
                    key={record.id}
                    record={record}
                    selected={selected.some((r) => r.id === record.id)}
                    canSelect={selected.length < MAX_COMPARE}
                    onToggle={toggle}
                    onFilter={setFilter}
                  />
                ))}
              </Box>
              {data && !results.length && !loading && (
                <Typography sx={{ mt: 2 }} color="text.secondary">
                  No records match. Try removing a filter.
                </Typography>
              )}
              {total > PAGE_SIZE && (
                <Pagination
                  sx={{ mt: 2 }}
                  count={Math.ceil(total / PAGE_SIZE)}
                  page={current.page}
                  onChange={(_e, page) => go({ ...current, page })}
                />
              )}
            </Box>
          </Box>
        </Box>
      </Container>

      {selected.length > 0 && (
        <Paper
          elevation={6}
          sx={{ position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)",
                px: 2, py: 1.25, display: "flex", alignItems: "center", gap: 1.5, zIndex: 1200,
                maxWidth: "calc(100% - 32px)", flexWrap: "wrap" }}
          data-testid="compare-bar"
        >
          <Typography variant="body2">
            {selected.length} selected
            {selected.length < 2 ? " · pick at least 2" : ""}
            {selected.length >= MAX_COMPARE ? ` · ${MAX_COMPARE} at most` : ""}
          </Typography>
          <Button size="small" onClick={() => setSelected([])}>
            Clear
          </Button>
          <Button
            variant="contained"
            disableElevation
            startIcon={<Tune />}
            disabled={selected.length < 2}
            component={NextLink}
            href={compareHref(selected.map((r) => r.id))}
            sx={{ bgcolor: MAROON, "&:hover": { bgcolor: "#5c0000" } }}
            data-testid="compare-open"
          >
            Compare
          </Button>
        </Paper>
      )}
    </Fragment>
  );
};

export default DiscoverPage;
