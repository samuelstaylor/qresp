# Change Log

## Unreleased

Feature Update

- Research assistant (roadmap Idea 5): a new Explore tab, "Research assistant", and "Ask the assistant about this
  record" on record pages. Describe a problem or ask about a paper; Claude searches the curated records through
  read-only tools (records, scripts, figures, datasets, workflows, provenance, curated files) and answers with
  numbered steps, each linked to its Source (record | artifact | file path). Citations are checked against what was
  actually retrieved; anything beyond the records is badged "AI suggestion"; uncited answers are flagged; a "verify
  before running" banner is always shown. Signed in, with consent; streamed; one AI request per question;
  per-conversation token cap (`QRESP_AI_CHAT_MAX_TOKENS_PER_CONVERSATION`); private records only when the reader opts
  in and may view them; no web access or code execution. Needs `QRESP_AI_PROVIDER=bedrock`
- Admin Tools: "Research Assistant Usage" shows token counts and estimated cost per day and per person
  (`GET /api/admin/chat-usage`; prices from `QRESP_AI_PRICE_INPUT_PER_M` / `QRESP_AI_PRICE_OUTPUT_PER_M`); questions
  and answers are never stored
- `python -m project.tools.chat_eval`: runs realistic group questions against the live assistant and checks citations
- Cross-paper discovery (roadmap Idea 4): a new Explore tab, "Compare calculations", finds published records by
  material, method, functional, pseudopotential or code, with live counts and an optional question, and compares
  two to five records side by side (details, code versions, parameters and figures; differences highlighted)
- "Compare with Claude" on the comparison page (optional: off until switched on; signed in, with consent; nothing
  is sent until the reader asks): an overview of how the records differ
  (summary, what they share, a table of differences with evidence), then questions such as "which energy
  convergence threshold did each use?" answered record by record, from the curated details and excerpts of the
  input files in each public folder; one AI request per overview or question, overview reused within the session
- Input-file parsing also reads convergence thresholds (QE `conv_thr`, `etot_conv_thr`, `forc_conv_thr`; Qbox `scf_tol`)
- Optional "Calculation Details" section in the curator (controlled vocabulary with autocomplete, free parameters),
  shown on the record page with each value linking to records that share it
  - "Suggest details" reads Quantum ESPRESSO, Qbox and WEST input files in the record's folder and its title and
    abstract; nothing is added until the curator ticks it. Claude can be asked too, with consent, within the daily
    AI limits
- Script and figure search also matches the new calculation details
- `python -m project.tools.backfill_computation`: suggests details for existing public records into a manifest
  that a person reviews; `--execute` applies only reviewed rows, only to records that still have none (no AI)

## v3.1.0 (2026/12/07)

Feature Update

- Script and figure search: a new Explore tab, "Scripts, figures & data", finds the figures, scripts, datasets and
  tools inside published records by their captions, descriptions, keywords, file names, linked artifacts and the codes
  used, with kind and code filters, figure previews (PDF included) and direct file links
  - Optional "Rank with Claude" for signed-in users: Claude expands the question and re-ranks the matches with a
    one-line reason each (opt-in, consent once per session; only the question and public records' metadata are sent)
- Claude on Amazon Bedrock as the AI provider (`QRESP_AI_PROVIDER=bedrock`), named in the UI with where requests go
  - Admins have no daily AI limit; `QRESP_AI_UNLIMITED_EMAILS` lifts it for chosen non-admins
- NERSC added as a file server alongside RCC; Explore filters and tags records by file server
- Papers and other works can keep their files in a GitHub/GitLab repository, pinned to a commit
- Workflow editor
  - Box positions are saved with the record; mouse-wheel zoom; a controls bar shows the gestures
  - The view no longer zooms out after each new arrow; boxes show real script names; layout options (columns,
    direction, spacing); select several boxes and link them all at once
- Publishing
  - Line breaks in captions, READMEs and abstracts no longer fail validation
  - Publish runs once per click (no duplicate records) and saves the draft first; errors point at their section
- Curation: a figure's PDF is preferred over a redundant preview.png; accepting the guided setup no longer crashes
- Editing a published record: "Save & publish changes" at the top and the bottom of the page
- Explore: Back from a record keeps the results; newest-curated first by default
- Documentation: how the group moves data to Midway or NERSC before curating
- Removed the Duke federation node

## v3.0.0 (2026/10/21)

Major Update

- Modernized the whole stack
  - Backend: Python 3.14 (3.11 also supported), Flask 3, Connexion 3 (ASGI, served by gunicorn with uvicorn workers), MongoEngine 0.29, PyMongo 4.17
  - Frontend: Next.js 16, React 19, MUI 9, React Hook Form 7, Jest 30, Node 24
  - MongoDB 4.4 (the server must be 4.0 or newer; 3.6 is no longer supported)
  - nginx: per-traffic-class rate limits, HTTP to HTTPS redirect
  - Configuration through `QRESP_*` environment variables (`.env.prod.example`) instead of editing `config.ini`
- Added accounts
  - Sign in with Google, Microsoft (work/school accounts), GitHub, or an email/password account confirmed by an emailed link
  - Account pages: profile (affiliation, ORCID, Google Scholar, website, avatar), My Records, drafts, favorites
  - Record ownership, editor and viewer roles, owner reassignment and an audit trail
  - Admin pages for all records and ownerless records
  - Owners and admins can deactivate, reactivate and permanently delete records
- Added private records, shared with chosen collaborators as viewers or editors
- Curate more than published papers: unpublished papers and reports, code repositories, datasets and other works
- Curator
  - Guided setup that fills in the record from a DOI, an arXiv link, a GitHub/GitLab repository or an RCC project folder
  - RCC folder analysis (Qresp Folder Standard v1) that proposes figures, datasets, scripts, tools and a workflow for review
  - NERSC file server: curate files in the m542 project's public Science Gateway folder (`portal.nersc.gov/cfs/m542/qresp`) without copying them to Midway
  - Server-side drafts, unsaved-changes guards, editing of published records
  - Workflow built with buttons, shown as a left-to-right graph and described in words
  - Nothing a curator types is required to publish
  - Publishing is immediate for a signed-in curator; the per-record email verification link is gone (old links still work)
  - Optional, consent-gated Gemini suggestions for keywords and RCC descriptions
- Explorer
  - Filter by record type: published papers, unpublished papers and reports, code repositories, datasets, other works, or all (default)
  - Filter by where the files are (RCC, NERSC, GitHub/GitLab) and an RCC/NERSC tag on each record
  - Sort by title, author, year and journal; Advanced Search with node selector
  - Work-type badges, lock badges for private records, "Your record" / "Shared with you" labels
  - Related Research for each record
- Redesigned home, record, search and documentation pages; the full qresp.org manual is now part of the site
- CI on every push: backend tests on Python 3.11 and 3.14, frontend Jest tests
- Removed CILogon and the manuscript upload

## v2.0.5 (2021/02/21)

Patch Update

- Fixed typos, missing commas in list of collections
- Fixed missing middle names
- Fixed critical bug causing crashes on clicking external nodes in the workflow graph.
## v2.0.4 (2021/01/09)

Patch Update

- Fixed bug causing workflow graph to break on deleting nodes.
- Added new warnings when using start from scratch button to avoid accidental deletion of work.
## v2.0.3 (2020/11/27)

Patch Update

- Fixed missing download paths of papers after publishing on Qresp
- Fixed social preview link image display
- Other minor styling and stability improvements & bugfixes
- Dropped support for Python 3.5, only 3.6 and above supported now
## v2.0.2 (2020/11/16)

Patch Update

- Added new warnings/alerts when publishing on Qresp
- Fixed minor bug in the schema definition
- Other minor styling and stability improvements & bugfixes

## v2.0.1 (2020/10/21)

Patch Update

- Added Abbreviations for CC Licenses
- Added workaround for webp images on Safari (iOS + MacOS)
- Clarified error messages
- Requests get upgraded from http to https by default
- Other minor styling and stability improvements

## v2.0.0 (2020/10/19)

Major Update

- Added new frontend service, using NextJS(React)

  - Improved UI using Material UI
  - Updated outdated packages
  - Reduced external dependencies
  - Fixed search by tags
  - And added various small quality of life improvements for users

- Added new API routes, to publish and verify humans
- Updated schema from v1.1 to v1.2, added new License field.

## v1.2.2 (2020/09/25)

- Fixed bug impacting workflow hover info cards.
- Updated File server parser to make compatible with new file server.

## v1.2.1 (2020/05/26)

- Fixed bug causing edit workflow functionality to break.
- Fixed bugs breaking DOI minting.
- Fixed python's package version incompatibilities causing build to break.

## v1.2.0 (2019/09/20)

- Updated Curator UI
- Added Preview Functionality
- Added Share Functionality
- Changed configuration scheme
- Moved qresp schema to v1.1 from v1.0
- Added more sections into Qresp explorer
- Removed ssh connection and added Zenodo & HTTP connection
- New unit tests

## v1.1.0 (2019/01/25)

- Fixed bugs related to port number
- Fixed bugs related to DOI minting and search functionality
- Added REST API functionality - Swagger
- Added Docker file containing embedded Http server(Nginx) and Mongo DB
- Added unit test cases
- Added CI(Travis)

## v1.0.0 (2018/12/18)

- Initial Qresp release
