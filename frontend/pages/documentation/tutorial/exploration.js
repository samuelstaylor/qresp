import { Box } from "@mui/material";

import DocsLayout from "../../../components/Docs/DocsLayout";
import { CHART_ACTIONS } from "../../../components/Paper/ChartActions";
import {
  Bullets,
  DocLink,
  Fields,
  P,
  PageTitle,
  Section,
} from "../../../components/Docs/elements";

const Exploration = () => (
  <DocsLayout
    href="/documentation/tutorial/exploration"
    title="Paper Exploration"
    description="How to search Qresp servers and explore the charts, datasets, scripts, tools and workflows of a curated paper."
  >
    <PageTitle eyebrow="Tutorial · Step 4" title="Paper Exploration">
      The <DocLink href="/explorer">Qresp Explorer</DocLink> is a GUI to explore
      and make available data on a per-publication basis. It provides a portal
      for the scientific community to access datasets, tools and workflows of a
      published scientific paper, enabling the reproducibility and validation
      of the paper results.
    </PageTitle>

    <Section title="Access a Qresp server instance">
      <P>
        This step allows the user to choose one or all Qresp instances to
        explore the curated papers. See the{" "}
        <DocLink href="/documentation/curation-and-exploration#the-qresp-ecosystem">
          Qresp ecosystem
        </DocLink>{" "}
        for the list of active nodes.
      </P>
    </Section>

    <Section title="Search and filtered search">
      <P>
        This step allows the user to filter their search results by entering
        any of the following:
      </P>
      <Bullets
        items={[
          "General keyword search",
          "Collection names",
          "DOI of the paper",
          "Tags of the paper",
          "Title of the paper",
          "Authors of the paper",
          "Publication source",
        ]}
      />
      <P>
        Alternatively, the user can click the search button to view all papers
        without applying any filter.
      </P>
      <P>
        The buttons above the results show one kind of record at a time:
        published papers, unpublished papers and reports, code repositories,
        datasets or other works. Each shows how many records it holds;{" "}
        <strong>All</strong> (the default) shows every kind. The choice also
        applies to the results of an advanced search.
      </P>
    </Section>

    <Section title="Compare calculations across records">
      <P>
        The <DocLink href="/discover">Compare calculations</DocLink> tab finds
        published records by their <strong>calculation details</strong>: the
        materials studied and the methods, exchange-correlation functionals,
        pseudopotentials and codes used. Click a value to show only the
        records that share it; the counts beside each value already take the
        other filters into account. An optional question narrows the list
        further.
      </P>
      <P>
        Tick two to five records and press <strong>Compare</strong> to see
        them side by side: details, code versions, every parameter any of
        them gives (cutoffs, k-points, supercell size) and their figures.
        Rows where the records differ are highlighted, and a switch hides the
        rows that agree. A dash means the curator did not give that detail,
        not that it was absent from the work.
      </P>
      <P>
        <strong>Compare with Claude</strong> above the table is optional and
        off until you turn it on. Signed in, switch on{" "}
        <strong>Use Claude</strong> and press{" "}
        <strong>Summarize the differences</strong>: Claude summarizes how the
        records differ and lists the differences with the file or field each
        value came from. Then ask about anything specific,
        for example which energy convergence threshold or k-point grid each
        calculation used: Claude answers for every record, quoting its
        evidence, or says the value is not in the curated record or the input
        files it read. It reads only public records and the input files in
        their public folders, after the same consent as the other AI
        features; each overview or question uses one AI request.
      </P>
      <P>
        Curators add these details in the optional{" "}
        <strong>Calculation Details</strong> section of the curator.{" "}
        <strong>Suggest details</strong> reads the Quantum ESPRESSO, Qbox and
        WEST input files in the record&rsquo;s file-server folder, plus its
        title, abstract and keywords, and lists what it found with where each
        value came from. Nothing is added until the curator ticks it. Claude
        can be asked as well, from the title and abstract only, after the
        same consent as the other AI features.
      </P>
    </Section>

    <Section title="Ask the research assistant">
      <P>
        The <DocLink href="/assistant">Research assistant</DocLink> tab answers
        questions from the curated records. Describe the problem you are
        working on, for example computing the effective phonon frequency of a
        defect from a configuration coordinate diagram, or ask about one
        paper with <strong>Ask the assistant about this record</strong> on
        its page. Claude searches the records, scripts, figures and datasets,
        reads the curated workflows and scripts, and answers with the records
        that tackled something similar and the code and data they used.
      </P>
      <P>
        Every step taken from a record links its <strong>Source</strong>: the
        record, the figure, script or dataset, and the file path on the file
        server. Only items the assistant actually retrieved can be cited;
        anything else is removed before you see it. Anything Claude adds
        beyond the records, such as a script adapted to your system, is
        marked <strong>AI suggestion</strong> and is not part of any record,
        and an answer with no curated source says so. Verify before running:
        open the sources and check them first. The assistant cannot browse
        the web or run code.
      </P>
      <P>
        It needs a signed-in account and the same consent as the other AI
        features, and each question uses one AI request from your daily
        limit. It reads public records, plus private records you can view if
        you switch on <strong>Include private records I can view</strong>.
        Follow-up questions keep the conversation&rsquo;s context; a long
        conversation eventually reaches its length limit, and{" "}
        <strong>New conversation</strong> starts over. Only token counts are
        logged, never your questions or the answers.
      </P>
    </Section>

    <Section title="View paper information">
      <P>
        This step allows the user to view and download the files that generated
        each figure or table, and the paper&rsquo;s datasets, scripts, tools and
        workflow.
      </P>
      <P>
        Under every figure or table there is a row of labelled buttons. Hover
        over any of them to see what it does; a button only appears when the
        curator provided what it links to.
      </P>
      <Fields
        items={["files", "workflow", "download", "notebook"].map((key) => {
          const { label, Icon, description } = CHART_ACTIONS[key];
          return [
            <Box
              key={key}
              component="span"
              sx={{ display: "inline-flex", alignItems: "center", gap: 1 }}
            >
              <Icon fontSize="small" color="primary" aria-hidden="true" />
              {label}
            </Box>,
            description,
          ];
        })}
      />
    </Section>
  </DocsLayout>
);

export default Exploration;
