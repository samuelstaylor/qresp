import PropTypes from "prop-types";
import NextLink from "next/link";

import {
  Box,
  Chip,
  Grid,
  Link,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography,
} from "@mui/material";

import Drawer from "../drawer";
import {
  COMPUTATION_FIELDS,
  discoverHref,
  hasComputation,
} from "../../Utils/computation";

// Calculation details (roadmap Idea 4) on the record page and in the
// curator's display mode. Every value links to the records that share it.
export const ComputationChips = ({ fieldKey, values, size = "small" }) => (
  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
    {values.map((value) => (
      <Chip
        key={value}
        label={value}
        size={size}
        component={NextLink}
        href={discoverHref(fieldKey, value)}
        clickable
        variant="outlined"
        title={`Other records with ${value}`}
        sx={{ borderColor: "#80000055" }}
      />
    ))}
  </Box>
);

ComputationChips.propTypes = {
  fieldKey: PropTypes.string.isRequired,
  values: PropTypes.arrayOf(PropTypes.string).isRequired,
  size: PropTypes.string,
};

const Computation = ({ computation, editor, defaultOpen, showEmpty }) => {
  const comp = computation || {};
  const filled = hasComputation(comp);
  if (!filled && !showEmpty) return null;
  const parameters = Array.isArray(comp.parameters) ? comp.parameters : [];

  return (
    <Drawer
      heading="Calculation Details"
      editor={editor}
      defaultOpen={defaultOpen}
      status={filled ? undefined : "optional"}
    >
      <Box data-testid="computation-details">
        {!filled ? (
          <Typography color="text.secondary">
            Optional. Add the materials, methods, functionals and
            pseudopotentials used, so readers can find and compare records
            with the same setup.
          </Typography>
        ) : (
          <Grid container spacing={2}>
            {COMPUTATION_FIELDS.map(({ key, label }) => {
              const values = Array.isArray(comp[key]) ? comp[key] : [];
              if (!values.length) return null;
              return (
                <Grid key={key} size={{ xs: 12, sm: 6 }}>
                  <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                    {label}
                  </Typography>
                  <ComputationChips fieldKey={key} values={values} />
                </Grid>
              );
            })}
            {parameters.length > 0 && (
              <Grid size={12}>
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                  Parameters
                </Typography>
                <Table size="small" aria-label="Calculation parameters">
                  <TableBody>
                    {parameters.map((p) => (
                      <TableRow key={p.name}>
                        <TableCell sx={{ width: "40%", color: "text.secondary" }}>
                          {p.name}
                        </TableCell>
                        <TableCell>{p.value}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Grid>
            )}
            <Grid size={12}>
              <Link component={NextLink} href="/discover" variant="body2">
                Find and compare records by calculation details
              </Link>
            </Grid>
          </Grid>
        )}
      </Box>
    </Drawer>
  );
};

Computation.propTypes = {
  computation: PropTypes.object,
  editor: PropTypes.func,
  defaultOpen: PropTypes.bool,
  showEmpty: PropTypes.bool,
};

export default Computation;
