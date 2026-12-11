import PropTypes from "prop-types";
import NextLink from "next/link";

import { Box, Tab, Tabs } from "@mui/material";
import { AutoAwesome, CodeOutlined, LibraryBooksOutlined, Tune } from "@mui/icons-material";

// Explore searches whole RECORDS (/search), the figures, scripts, datasets
// and tools inside them (/artifacts), and records by calculation details
// (/discover). One switch at the top
// of both pages, so neither is a page a reader has to know exists.
export const EXPLORE_TABS = [
  {
    value: "records", label: "Records", href: "/explorer", Icon: LibraryBooksOutlined,
    description: "Search curated papers, code, datasets and other works.",
  },
  {
    value: "artifacts", label: "Scripts, figures & data", href: "/artifacts", Icon: CodeOutlined,
    description: "Find the figures, scripts, datasets and tools inside records by what they do.",
  },
  // Records side by side by calculation details (roadmap Idea 4).
  {
    value: "discover", label: "Compare calculations", href: "/discover", Icon: Tune,
    description: "Find records by material, method or functional and compare them side by side.",
  },
  // Ask about a problem or a paper; answers cite curated sources (Idea 5).
  {
    value: "assistant", label: "Research assistant", href: "/assistant", Icon: AutoAwesome,
    description: "Describe your problem: Claude finds records that tackled it and the scripts and data they used.",
  },
];

const ExploreTabs = ({ current }) => (
  <Box sx={{ borderBottom: 1, borderColor: "divider", mb: 2.5 }}>
    <Tabs
      value={current}
      aria-label="What to search"
      textColor="inherit"
      sx={{
        minHeight: 42,
        "& .MuiTabs-indicator": { backgroundColor: "#800000", height: 3 },
        "& .MuiTab-root": {
          minHeight: 42,
          textTransform: "none",
          fontWeight: 600,
          fontSize: "0.95rem",
          color: "#555",
          px: 1.5,
        },
        "& .Mui-selected": { color: "#800000 !important" },
      }}
    >
      {EXPLORE_TABS.map(({ value, label, href, Icon }) => (
        <Tab
          key={value}
          value={value}
          label={label}
          icon={<Icon sx={{ fontSize: 18 }} />}
          iconPosition="start"
          component={NextLink}
          href={href}
          data-testid={`explore-tab-${value}`}
        />
      ))}
    </Tabs>
  </Box>
);

ExploreTabs.propTypes = { current: PropTypes.oneOf(["records", "artifacts", "discover", "assistant"]).isRequired };

export default ExploreTabs;
