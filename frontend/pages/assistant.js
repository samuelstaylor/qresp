import { Fragment } from "react";
import { useRouter } from "next/router";

import { Box, Container, Typography } from "@mui/material";

import SEO from "../components/seo";
import ExploreTabs from "../components/Explore/ExploreTabs";
import AssistantChat from "../components/Assistant/AssistantChat";

const MAROON = "#800000";
const RECORD_ID = /^[0-9a-f]{24}$/;

// The research assistant (roadmap Idea 5). /assistant?record=<id> asks
// about one record; without it, about any problem.
const AssistantPage = () => {
  const router = useRouter();
  const query = router.query || {};
  const recordId = RECORD_ID.test(String(query.record || "")) ? String(query.record) : "";
  const recordTitle = typeof query.title === "string" ? query.title.slice(0, 160) : "";

  return (
    <Fragment>
      <SEO
        title="Qresp | Research assistant"
        description="Ask about a research problem or a paper and get curated records, scripts and data that tackled it."
        author="Qresp"
      />
      <Container maxWidth="lg">
        <Box sx={{ display: "flex", flexDirection: "column", mt: 4, mb: 8 }}>
          <Typography
            variant="overline"
            component="div"
            sx={{ color: MAROON, letterSpacing: "0.1em", fontWeight: 700, lineHeight: 1.8 }}
          >
            Explore
          </Typography>
          <ExploreTabs current="assistant" />
          <Typography
            variant="h4"
            component="h1"
            sx={{ fontWeight: 700, color: "#222", fontSize: { xs: "1.5rem", md: "2rem" }, mb: 1 }}
          >
            Research assistant
          </Typography>
          <Typography variant="body1" sx={{ color: "#555", mb: 2.5, maxWidth: 860 }}>
            Describe the problem you are working on, or ask about a specific paper. Claude searches the curated
            records, reads their scripts and workflows, and answers with the records that tackled something
            similar, the code and data they used, and steps adapted from their workflows. Every curated step
            links to its source.
          </Typography>
          <AssistantChat
            key={recordId}
            recordId={recordId}
            recordTitle={recordTitle}
            loginHref={`/login?next=${encodeURIComponent(router.asPath || "/assistant")}`}
          />
        </Box>
      </Container>
    </Fragment>
  );
};

export default AssistantPage;
