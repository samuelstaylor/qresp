"""Read-only tools over curated records, for the research assistant (Idea 5).

Written to be shared: the assistant calls them in-process today, and the MCP
server (roadmap Idea 2) can expose the same functions later.

Every tool:
- reads only PUBLIC, active records, plus private records the signed-in
  person may view (auth.can_view_paper) when they opt in with
  `include_private`;
- returns plain JSON-able dicts, bounded in size;
- records in `Session.seen` what it showed (records, artifact ids, file
  paths), so the assistant's citations can be verified against what was
  actually retrieved -- nothing else may be cited as curated.

Nothing here writes, executes, or reaches anything but the configured file
servers (through project.curation's allow-list and TLS handling).
"""

import posixpath
import re

from project import artifact_search as search
from project import discovery

MAX_RESULTS = 8
MAX_TEXT = 400
MAX_FILE_CHARS = 12000
MAX_LISTING = 60
BINARY_EXTENSIONS = (
    ".png", ".jpg", ".jpeg", ".gif", ".pdf", ".eps", ".svg", ".tif", ".tiff", ".bmp",
    ".h5", ".hdf5", ".npy", ".npz", ".pkl", ".pickle", ".zip", ".tar", ".gz", ".tgz",
    ".bz2", ".xz", ".7z", ".mat", ".nc", ".cube", ".bin", ".dat.gz", ".so", ".o",
    ".exe", ".save", ".wfc", ".hdf",
)
KINDS = ("figure", "script", "dataset", "tool")
_ID = re.compile(r"^[0-9a-f]{24}$")


def _clip(value, limit=MAX_TEXT):
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


class ToolError(Exception):
    """A user-facing reason a tool call could not be served."""


class Session(object):
    """What one assistant turn may read, and everything it has shown."""

    def __init__(self, user, include_private=False):
        self.user = user
        self.include_private = bool(include_private and user)
        self.seen = {}          # record id -> {"title", "file_root", "artifacts": {id: label}, "paths": set()}
        self._papers = {}
        self._private_index = None

    # ---- access ---------------------------------------------------------

    def paper(self, record_id):
        """The raw record if this person may read it here, else ToolError."""
        record_id = str(record_id or "").strip()
        if not _ID.match(record_id):
            raise ToolError("Unknown record id.")
        if record_id in self._papers:
            return self._papers[record_id]
        from project.auth import can_view_paper
        from project.models import Paper
        doc = Paper.objects(id=record_id).first()
        if doc is None:
            raise ToolError("Unknown record id.")
        public = (getattr(doc, "is_active", None) is not False
                  and getattr(doc, "is_private", None) is not True)
        if not public:
            allowed, _reason = can_view_paper(doc, self.user)
            if not (allowed and self.include_private and getattr(doc, "is_active", None) is not False):
                raise ToolError("Unknown record id.")
        raw = doc.to_mongo().to_dict()
        self._papers[record_id] = raw
        return raw

    def private_papers(self):
        if not self.include_private:
            return []
        from project.auth import can_view_paper
        from project.models import Paper
        out = []
        for doc in Paper.objects(is_private=True, is_active__ne=False)[:200]:
            allowed, _reason = can_view_paper(doc, self.user)
            if allowed:
                raw = doc.to_mongo().to_dict()
                self._papers[str(doc.id)] = raw
                out.append(raw)
        return out

    def private_index(self):
        if self._private_index is None:
            self._private_index = search.Index(search.build_documents(self.private_papers()))
        return self._private_index

    # ---- what was shown -------------------------------------------------

    def remember(self, paper, artifacts=(), paths=()):
        record_id = str(paper.get("_id"))
        entry = self.seen.setdefault(record_id, {
            "title": _clip((paper.get("reference") or {}).get("title"), 300),
            "file_root": str((paper.get("info") or {}).get("fileServerPath") or "").strip(),
            "artifacts": {},
            "paths": set(),
        })
        for ident, label in artifacts:
            entry["artifacts"][str(ident)] = label
        for path in paths:
            if path:
                entry["paths"].add(_norm(path))
        return entry


# ---- helpers ------------------------------------------------------------

def _norm(path):
    return str(path or "").strip().strip("/")


def _artifacts_of(paper):
    """{id: (kind, item)} for every artifact of a raw record."""
    out = {}
    for list_name, kind in search.LIST_TYPE.items():
        for item in paper.get(list_name) or []:
            if isinstance(item, dict) and item.get("id"):
                out[str(item["id"])] = (kind, item)
    for item in paper.get("heads") or []:
        if isinstance(item, dict) and item.get("id"):
            out[str(item["id"])] = ("external", item)
    return out


def _files_of(kind, item):
    files = [str(f) for f in (item.get("files") or []) if str(f).strip()]
    if kind == "figure" and item.get("imageFile"):
        files = [str(item["imageFile"])] + [f for f in files if f != item["imageFile"]]
    return files[:20]


def _label(kind, item):
    return search._label(kind, item) if kind in KINDS else _clip(item.get("label") or item.get("readme"), 80)


def _curated_paths(paper):
    paths = set()
    for kind, item in _artifacts_of(paper).values():
        for f in _files_of(kind, item):
            paths.add(_norm(f))
    nb = (paper.get("info") or {}).get("notebookFile")
    if nb:
        paths.add(_norm(nb))
    return paths


def _within_curated(path, curated):
    """A path equal to, or inside, a curated artifact file or folder."""
    path = _norm(path)
    return any(path == c or path.startswith(c + "/") for c in curated if c)


def _safe_relative(path):
    path = _norm(path)
    if not path or "\\" in path or re.match(r"^[a-z]+:", path, re.I):
        raise ToolError("Give a path relative to the record's folder.")
    norm = posixpath.normpath(path)
    if norm.startswith("..") or norm.startswith("/") or "/../" in "/" + norm + "/":
        raise ToolError("Give a path inside the record's folder.")
    return norm


def _record_card(summary):
    return {
        "record_id": summary["id"],
        "title": summary["title"],
        "authors": summary["authors"][:4],
        "year": summary["year"],
        "journal": summary["journal"],
        "work_type": summary["work_type"],
        "abstract": _clip(summary["abstract"], 350),
        "keywords": summary["tags"][:10],
        "calculation_details": {k: v for k, v in summary["computation"].items() if v},
        "codes": summary["codes"][:6],
    }


def _hit(doc, score, matched):
    return {
        "record_id": doc["record"]["id"],
        "record_title": _clip(doc["record"]["title"], 200),
        "year": doc["record"]["year"],
        "artifact_id": doc["id"],
        "type": doc["type"],
        "label": doc["label"],
        "description": _clip(doc["text"], MAX_TEXT),
        "keywords": doc["keywords"][:8],
        "files": doc["files"][:6],
        "codes_in_record": doc["codes"][:6],
        "linked": [l["label"] for l in doc["linked"][:5]],
        "matched": matched[:4],
        "score": round(score, 3),
    }


# ---- the tools ----------------------------------------------------------

def search_records(session, query, limit=MAX_RESULTS):
    """Records (papers, code, datasets...) about a problem, best first."""
    query = _clip(query, 300)
    if len(query) < 2:
        raise ToolError("Describe the problem in a few words.")
    records = list(discovery.get_records())
    records += [discovery.record_summary(p) for p in session.private_papers()]
    scores = discovery._text_scores(records, query)
    ranked = sorted((r for r in records if r["id"] in scores), key=lambda r: -scores[r["id"]])
    out = []
    for summary in ranked[:max(1, min(int(limit or MAX_RESULTS), MAX_RESULTS))]:
        paper = session.paper(summary["id"])
        session.remember(paper)
        out.append(_record_card(summary))
    return {"query": query, "records": out, "total_matches": len(ranked)}


def search_artifacts(session, query, kind="", code="", limit=MAX_RESULTS):
    """Figures, scripts, datasets or tools inside records, best first."""
    query = _clip(query, 300)
    if len(query) < 2:
        raise ToolError("Describe what the artifact does in a few words.")
    kind = kind if kind in KINDS else ""
    code = _clip(code, 80)
    scored, _counts, _hint = search.run_search(search.get_index(), query, kind, code)
    if session.include_private:
        more, _c, _h = search.run_search(session.private_index(), query, kind, code)
        scored = sorted(scored + more, key=lambda r: -r[1])
    out = []
    for doc, score, matched in scored[:max(1, min(int(limit or MAX_RESULTS), MAX_RESULTS))]:
        try:
            paper = session.paper(doc["record"]["id"])
        except ToolError:
            continue
        session.remember(paper, [(doc["id"], doc["label"])], doc["files"][:20])
        out.append(_hit(doc, score, matched))
    return {"query": query, "kind": kind or "any", "results": out}


def get_record(session, record_id):
    """One record: summary, every artifact with its files, and its links."""
    paper = session.paper(record_id)
    summary = discovery.record_summary(paper)
    artifacts = _artifacts_of(paper)
    groups = {"figures": [], "scripts": [], "datasets": [], "tools": [], "external": []}
    shown = []
    for ident, (kind, item) in artifacts.items():
        label = _label(kind, item)
        shown.append((ident, label))
        entry = {"artifact_id": ident, "label": label}
        if kind == "figure":
            entry.update(number=str(item.get("number") or ""), caption=_clip(item.get("caption"), 500),
                         files=_files_of(kind, item))
            groups["figures"].append(entry)
        elif kind == "script":
            entry.update(description=_clip(item.get("readme"), 400), files=_files_of(kind, item))
            groups["scripts"].append(entry)
        elif kind == "dataset":
            entry.update(description=_clip(item.get("readme"), 400), files=_files_of(kind, item))
            groups["datasets"].append(entry)
        elif kind == "tool":
            entry.update(name=search._tool_name(item), version=_clip(item.get("version"), 40),
                         description=_clip(item.get("description"), 300))
            groups["tools"].append(entry)
        else:
            entry.update(url=_clip((item.get("URLs") or [""])[0] if isinstance(item.get("URLs"), list) else "", 300))
            groups["external"].append(entry)
    for key in groups:
        groups[key] = groups[key][:25]
    session.remember(paper, shown, _curated_paths(paper))
    card = _record_card(summary)
    card.update(groups)
    card["abstract"] = _clip((paper.get("reference") or {}).get("publishedAbstract"), 1500)
    card["doi"] = summary["doi"]
    card["has_folder"] = bool(str((paper.get("info") or {}).get("fileServerPath") or "").strip())
    card["workflow_edges"] = len(((paper.get("workflow") or {}).get("edges") or []))
    return card


def _edges(paper):
    out = []
    for raw in ((paper.get("workflow") or {}).get("edges") or []):
        if isinstance(raw, dict):
            source, target, kind = raw.get("from"), raw.get("to"), raw.get("type") or "links_to"
        elif isinstance(raw, (list, tuple)) and len(raw) >= 2:
            source, target, kind = raw[0], raw[1], "links_to"
        else:
            continue
        if source and target:
            out.append((str(source), str(target), str(kind)))
    return out


def get_workflow(session, record_id):
    """The record's workflow: every connection, with readable labels."""
    paper = session.paper(record_id)
    artifacts = _artifacts_of(paper)
    names = {i: "%s (%s)" % (_label(k, it), k) for i, (k, it) in artifacts.items()}
    edges = [{"from": s, "from_label": names.get(s, s), "to": t, "to_label": names.get(t, t), "type": k}
             for s, t, k in _edges(paper)][:80]
    session.remember(paper, [(i, _label(k, it)) for i, (k, it) in artifacts.items()])
    return {"record_id": str(paper.get("_id")), "edges": edges,
            "note": "" if edges else "This record has no curated workflow."}


def get_provenance_graph(session, record_id, artifact_id):
    """What led to one artifact (upstream) and what it led to (downstream)."""
    paper = session.paper(record_id)
    artifacts = _artifacts_of(paper)
    artifact_id = str(artifact_id or "")
    if artifact_id not in artifacts:
        raise ToolError("That artifact is not in this record.")
    edges = _edges(paper)

    def walk(start, forward):
        seen, frontier, out = {start}, [start], []
        while frontier and len(out) < 40:
            node = frontier.pop()
            for s, t, k in edges:
                nxt = t if forward and s == node else s if not forward and t == node else None
                if nxt and nxt not in seen:
                    seen.add(nxt)
                    frontier.append(nxt)
                    kind, item = artifacts.get(nxt, ("unknown", {}))
                    out.append({"artifact_id": nxt, "type": kind, "label": _label(kind, item) if item else nxt,
                                "files": _files_of(kind, item) if item else [], "via": k})
        return out

    kind, item = artifacts[artifact_id]
    upstream, downstream = walk(artifact_id, False), walk(artifact_id, True)
    session.remember(paper, [(artifact_id, _label(kind, item))]
                     + [(n["artifact_id"], n["label"]) for n in upstream + downstream],
                     _files_of(kind, item) + [f for n in upstream + downstream for f in n["files"]])
    return {"record_id": str(paper.get("_id")), "artifact": {"artifact_id": artifact_id, "type": kind,
                                                               "label": _label(kind, item),
                                                               "files": _files_of(kind, item)},
            "upstream": upstream, "downstream": downstream}


def _folder_url(paper):
    from project import curation
    root = str((paper.get("info") or {}).get("fileServerPath") or "").strip()
    if not root or "/blob/" in root:
        raise ToolError("This record's files are not on a readable file server.")
    try:
        return curation.resolve_folder_url(root)
    except curation.FolderError as e:
        raise ToolError(str(e))


def list_files(session, record_id, path=""):
    """Files inside one of the record's curated folders."""
    from project import curation
    paper = session.paper(record_id)
    curated = _curated_paths(paper)
    path = _safe_relative(path) if _norm(path) else ""
    if path and not _within_curated(path, curated):
        raise ToolError("Only the record's curated files and folders can be listed.")
    root_url = _folder_url(paper)
    url = root_url + ("/" + path if path else "")
    with curation.tls_exception_scope(root_url):
        try:
            dirs, files = curation._list_directory(url)
        except Exception as e:
            print("Assistant: listing failed (%s)" % type(e).__name__)
            raise ToolError("That folder could not be listed.")
    prefix = (path + "/") if path else ""
    entries = [prefix + f for f in sorted(files)[:MAX_LISTING]]
    folders = [prefix + d.rstrip("/") + "/" for d in sorted(dirs)[:MAX_LISTING]]
    if not path:
        # The top level is shown, but only curated paths may be read later.
        entries = [e for e in entries if _within_curated(e, curated)] or entries[:MAX_LISTING]
    session.remember(paper, paths=[e for e in entries if _within_curated(e, curated)])
    return {"record_id": str(paper.get("_id")), "path": path or ".", "files": entries, "folders": folders}


def read_script(session, record_id, path):
    """The text of one curated script or input file (size-capped)."""
    from project import curation
    paper = session.paper(record_id)
    path = _safe_relative(path)
    if path.lower().endswith(BINARY_EXTENSIONS):
        raise ToolError("That is not a text file.")
    if not _within_curated(path, _curated_paths(paper)):
        raise ToolError("Only files that belong to the record's curated scripts, data or figures can be read.")
    root_url = _folder_url(paper)
    with curation.tls_exception_scope(root_url):
        try:
            text, truncated = curation._fetch_text_sized(root_url + "/" + path)
        except Exception as e:
            print("Assistant: read failed (%s)" % type(e).__name__)
            raise ToolError("That file could not be read.")
    if "\x00" in text[:2000]:
        raise ToolError("That is not a text file.")
    cut = truncated or len(text) > MAX_FILE_CHARS
    session.remember(paper, paths=[path])
    return {"record_id": str(paper.get("_id")), "path": path, "text": text[:MAX_FILE_CHARS],
            "truncated": bool(cut)}


# ---- definitions for Claude -------------------------------------------------

def _schema(props, required):
    return {"type": "object", "properties": props, "required": required}


_S = {"type": "string"}
TOOLS = [
    {
        "name": "search_records",
        "description": "Find curated research records (papers, code repositories, datasets) that tackled a "
                       "problem similar to the user's. Returns title, authors, year, abstract excerpt, "
                       "keywords, calculation details (materials, methods, functionals, pseudopotentials) and "
                       "codes. Use first for 'who has done X' questions.",
        "input_schema": _schema({"query": dict(_S, description="The problem in a few words"),
                                 "limit": {"type": "integer", "description": "1-8"}}, ["query"]),
    },
    {
        "name": "search_scripts",
        "description": "Find curated scripts by what they do (captions, descriptions, file names, codes). "
                       "Returns record, script id, description and file paths.",
        "input_schema": _schema({"query": _S, "code": dict(_S, description="Optional code name, e.g. WEST"),
                                 "limit": {"type": "integer"}}, ["query"]),
    },
    {
        "name": "search_figures",
        "description": "Find curated figures by what they show. Returns record, figure id/number, caption "
                       "and files.",
        "input_schema": _schema({"query": _S, "limit": {"type": "integer"}}, ["query"]),
    },
    {
        "name": "search_datasets",
        "description": "Find curated datasets and simulation tools by what they contain.",
        "input_schema": _schema({"query": _S, "kind": dict(_S, description="dataset or tool"),
                                 "limit": {"type": "integer"}}, ["query"]),
    },
    {
        "name": "get_record",
        "description": "Everything curated in one record: abstract, calculation details, and every figure, "
                       "script, dataset and tool with its id and file paths.",
        "input_schema": _schema({"record_id": _S}, ["record_id"]),
    },
    {
        "name": "get_workflow",
        "description": "The record's curated workflow: which data and tools went into which scripts, and "
                       "which scripts made which figures.",
        "input_schema": _schema({"record_id": _S}, ["record_id"]),
    },
    {
        "name": "get_provenance_graph",
        "description": "For one artifact (e.g. a figure), everything upstream that produced it and "
                       "downstream that used it, with file paths.",
        "input_schema": _schema({"record_id": _S, "artifact_id": _S}, ["record_id", "artifact_id"]),
    },
    {
        "name": "list_files",
        "description": "List files inside one of a record's curated folders (e.g. a script folder), to find "
                       "the exact file to read.",
        "input_schema": _schema({"record_id": _S, "path": dict(_S, description="Relative folder path; "
                                                                                 "empty for the top")},
                                ["record_id"]),
    },
    {
        "name": "read_script",
        "description": "Read the text of one curated script or input file (first %d characters). Only files "
                       "belonging to the record's curated artifacts can be read." % MAX_FILE_CHARS,
        "input_schema": _schema({"record_id": _S, "path": dict(_S, description="Path relative to the "
                                                                                 "record's folder")},
                                ["record_id", "path"]),
    },
]
TOOL_NAMES = tuple(t["name"] for t in TOOLS)


def run_tool(session, name, args):
    """(result dict, is_error). Never raises for a bad call."""
    args = args if isinstance(args, dict) else {}
    try:
        if name == "search_records":
            return search_records(session, args.get("query"), args.get("limit")), False
        if name == "search_scripts":
            return search_artifacts(session, args.get("query"), "script", args.get("code"), args.get("limit")), False
        if name == "search_figures":
            return search_artifacts(session, args.get("query"), "figure", "", args.get("limit")), False
        if name == "search_datasets":
            kind = args.get("kind") if args.get("kind") in ("dataset", "tool") else "dataset"
            return search_artifacts(session, args.get("query"), kind, "", args.get("limit")), False
        if name == "get_record":
            return get_record(session, args.get("record_id")), False
        if name == "get_workflow":
            return get_workflow(session, args.get("record_id")), False
        if name == "get_provenance_graph":
            return get_provenance_graph(session, args.get("record_id"), args.get("artifact_id")), False
        if name == "list_files":
            return list_files(session, args.get("record_id"), args.get("path") or ""), False
        if name == "read_script":
            return read_script(session, args.get("record_id"), args.get("path")), False
        return {"error": "Unknown tool."}, True
    except ToolError as e:
        return {"error": str(e)}, True
    except (TypeError, ValueError):
        return {"error": "Invalid arguments."}, True
    except Exception as e:
        print("Assistant tool %s failed (%s)" % (name, type(e).__name__))
        return {"error": "The tool failed. Try a different request."}, True
