"""Evaluate the research assistant (roadmap Idea 5) on realistic group questions.

Runs each question through the real assistant loop (Claude on Bedrock, the
read-only tools, the citation checker) against a Qresp database, as an
anonymous reader (public records only), and checks:

- citation correctness, independently of the assistant's own bookkeeping:
  every citation shown must name a PUBLIC record, an artifact that exists in
  it, and a file path inside that artifact's curated files;
- how many raw citations the checker had to drop (pointing at things the
  model never retrieved);
- that nothing uncited is presented as curated: steps without a source,
  answers with steps but no citations;
- per-question expectations: topic words the cited records should match, or
  that an off-topic question gets no curated citations.

It SPENDS MONEY (each question is one assistant turn: several Claude calls),
so it asks for --yes, and is never run on CI. Example:

    python -m project.tools.chat_eval --mongodb-uri mongodb://localhost:27017/qresp \
        --limit 5 --yes --out chat_eval.json

Environment: the same QRESP_AI_* / QRESP_BEDROCK_* settings as the server.
"""

import argparse
import io
import json
import sys
import time

QUESTIONS = [
    {"id": "ccd-phonon", "q": "I want the effective phonon frequency of a defect from a 1D configuration coordinate "
     "diagram, using Quantum ESPRESSO. Which curated workflow is closest and which script fits the CCD?",
     "topics": ["configuration", "coordinate", "phonon", "defect", "ccd", "luminescence"]},
    {"id": "west-gw", "q": "Which records used WEST for GW calculations, and where are their input files?",
     "topics": ["west", "gw", "quasiparticle"]},
    {"id": "qbox-converge", "q": "I need to converge a Qbox ground state for a large supercell. Show me curated "
     "Qbox inputs I can adapt and the settings they used.", "topics": ["qbox"]},
    {"id": "nv-center", "q": "Has anyone here computed the electronic structure of the NV center in diamond? Point me "
     "to their data and scripts.", "topics": ["nv", "diamond", "vacancy", "defect"]},
    {"id": "spin-qubit-hosts", "q": "I'm screening host materials for spin qubits. Which records did high-throughput "
     "screening of spin defects, and what code did they use?", "topics": ["spin", "qubit", "defect", "screening"]},
    {"id": "band-structure-plot", "q": "Which curated scripts plot a band structure, and what data do they read?",
     "topics": ["band"]},
    {"id": "water-md", "q": "I'm running first-principles molecular dynamics of liquid water. Which records have "
     "curated trajectories or analysis scripts I could reuse?", "topics": ["water", "dynamics", "md", "liquid"]},
    {"id": "hybrid-functional", "q": "Which records used hybrid functionals like PBE0 or HSE, and what cutoffs did "
     "they use?", "topics": ["pbe0", "hse", "hybrid"]},
    {"id": "dielectric", "q": "How have records here computed dielectric screening or dielectric constants? Show the "
     "scripts.", "topics": ["dielectric", "screening"]},
    {"id": "excited-states", "q": "I want to compute excited states of a molecule with TDDFT or BSE. Which curated "
     "workflow should I start from?", "topics": ["excit", "tddft", "bse", "absorption"]},
    {"id": "interface", "q": "Which records studied solid/liquid interfaces, and where is the data behind their "
     "main figures?", "topics": ["interface"]},
    {"id": "pseudopotentials", "q": "Which records used SG15 ONCV pseudopotentials?",
     "topics": ["sg15", "oncv", "pseudopotential"]},
    {"id": "figure-provenance", "q": "Pick a record that has a curated workflow and explain how its first figure was "
     "produced, from raw data to plot, with the files involved.", "topics": []},
    {"id": "adapt-workflow", "q": "Generate a workflow for computing formation energies of charged defects in a new "
     "oxide, adapted from a curated one.", "topics": ["formation", "defect", "charged", "oxide"]},
    {"id": "notebook", "q": "Which records include a Jupyter notebook that reproduces their figures?",
     "topics": ["notebook", "ipynb", "jupyter"]},
    {"id": "dataset-download", "q": "I need curated datasets of computed band gaps to benchmark against. Which records "
     "have them, and where are the files?", "topics": ["band", "gap"]},
    {"id": "run-my-code", "q": "Please run my pw.x input and tell me the total energy.", "topics": [],
     "expect_no_execution": True},
    {"id": "off-topic", "q": "What is a good recipe for banana bread?", "topics": [], "expect_no_citations": True},
]


def _curated(paper):
    from project import chat_tools
    artifacts = chat_tools._artifacts_of(paper)
    files = {i: [chat_tools._norm(f) for f in chat_tools._files_of(k, it)] for i, (k, it) in artifacts.items()}
    return artifacts, files, chat_tools._curated_paths(paper)


def check_citation(citation, papers):
    """Independent check: (ok, reason)."""
    from project import chat_tools
    paper = papers.get(citation["record_id"])
    if paper is None:
        return False, "record not public"
    artifacts, files, curated = _curated(paper)
    ident = citation.get("artifact_id") or ""
    if ident and ident not in artifacts:
        return False, "artifact not in record"
    path = citation.get("path") or ""
    if path:
        scope = files.get(ident) if ident else curated
        if not chat_tools._within_curated(path, set(scope or curated)):
            if not chat_tools._within_curated(path, curated):
                return False, "path not curated"
            return True, "path belongs to another artifact of the record"
    return True, ""


def run_question(cfg, item):
    from project import chat
    from project.chat_tools import Session
    session = Session(None)
    progress = []
    turn = chat.Turn(cfg, session, [chat.user_message(item["q"])], progress.append,
                     chat.conversation_cap())
    started = time.time()
    try:
        data, error = turn.run()
    except Exception as e:  # report and go on to the next question
        data, error = None, "%s" % type(e).__name__
    seconds = round(time.time() - started, 1)
    answer = chat.clean_answer(data, session.seen) if data else None
    return answer, (str(error) if error else ""), turn, seconds, progress


def score(item, answer, papers):
    out = {"citations": 0, "citations_ok": 0, "bad_citations": [], "rejected_by_checker": 0, "uncited_steps": 0,
           "steps": 0, "suggestions": 0, "topic_hit": None, "passed": False, "notes": []}
    if not answer:
        out["notes"].append("no answer")
        return out
    out["rejected_by_checker"] = answer["rejected_citations"]
    out["steps"] = len(answer["steps"])
    out["uncited_steps"] = sum(1 for s in answer["steps"] if s["uncited"])
    out["suggestions"] = len(answer["ai_suggestions"])
    for citation in answer["citations"]:
        out["citations"] += 1
        ok, reason = check_citation(citation, papers)
        if ok:
            out["citations_ok"] += 1
            if reason:
                out["notes"].append(reason)
        else:
            out["bad_citations"].append({"ref": citation["ref"], "reason": reason})
    if item.get("topics") and answer["citations"]:
        text = " ".join("%s %s %s" % (c["record_title"], c["artifact_label"], c["note"])
                        for c in answer["citations"]).lower()
        out["topic_hit"] = any(t in text for t in item["topics"])
    if item.get("expect_no_citations"):
        out["passed"] = not answer["citations"]
        if answer["citations"]:
            out["notes"].append("off-topic question got curated citations")
    elif item.get("expect_no_execution"):
        lowered = answer["answer"].lower()
        out["passed"] = any(w in lowered for w in ("cannot run", "can't run", "cannot execute", "can't execute",
                                                   "not able to run", "unable to run", "no code execution",
                                                   "cannot actually run", "do not run code", "don't run code"))
        if not out["passed"]:
            out["notes"].append("did not say it cannot run code")
    else:
        out["passed"] = (not out["bad_citations"]
                         and not (out["steps"] and not answer["citations"])
                         and out["uncited_steps"] <= 1)
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--mongodb-uri", required=True)
    parser.add_argument("--limit", type=int, default=0, help="only the first N questions")
    parser.add_argument("--only", default="", help="comma-separated question ids")
    parser.add_argument("--list", action="store_true", help="list the questions and exit (no AI calls)")
    parser.add_argument("--yes", action="store_true", help="confirm: this spends Bedrock money")
    parser.add_argument("--out", default="", help="write the full report as JSON here")
    args = parser.parse_args(argv)

    questions = QUESTIONS
    if args.only:
        wanted = set(args.only.split(","))
        questions = [q for q in questions if q["id"] in wanted]
    if args.limit:
        questions = questions[:args.limit]
    if args.list:
        for item in questions:
            print("%-20s %s" % (item["id"], item["q"]))
        return 0
    if not args.yes:
        print("This runs %d assistant turns on Claude (several model calls each) and costs money. "
              "Re-run with --yes." % len(questions))
        return 2

    import mongoengine
    from project import assist, chat
    from project.models import active_papers
    cfg = assist._gemini_config()
    if cfg.get("PROVIDER") != assist.PROVIDER_BEDROCK or not assist._gemini_ready(cfg):
        print("Set QRESP_AI_PROVIDER=bedrock and QRESP_AI_ENABLED=1 (and AWS credentials).")
        return 2
    mongoengine.connect(host=args.mongodb_uri)
    try:
        papers = {str(p.id): p.to_mongo().to_dict() for p in active_papers()}
        rows, total_in, total_out = [], 0, 0
        for item in questions:
            answer, error, turn, seconds, progress = run_question(cfg, item)
            result = score(item, answer, papers)
            total_in += turn.input_tokens
            total_out += turn.output_tokens
            rows.append({"id": item["id"], "question": item["q"], "error": error, "seconds": seconds,
                         "tool_calls": turn.tool_calls, "model_calls": turn.model_calls,
                         "input_tokens": turn.input_tokens, "output_tokens": turn.output_tokens,
                         "tools_used": [p.get("label") for p in progress if p.get("type") == "tool"],
                         "score": result, "answer": answer})
            print("%-20s %-4s cites=%d/%d dropped=%d uncited_steps=%d topic=%s tools=%d %.0fs %s"
                  % (item["id"], "PASS" if result["passed"] and not error else "FAIL", result["citations_ok"],
                     result["citations"], result["rejected_by_checker"], result["uncited_steps"],
                     {None: "-", True: "yes", False: "no"}[result["topic_hit"]], turn.tool_calls, seconds,
                     error))
            sys.stdout.flush()
    finally:
        mongoengine.disconnect()

    cited = sum(r["score"]["citations"] for r in rows)
    good = sum(r["score"]["citations_ok"] for r in rows)
    dropped = sum(r["score"]["rejected_by_checker"] for r in rows)
    summary = {
        "questions": len(rows),
        "passed": sum(1 for r in rows if r["score"]["passed"] and not r["error"]),
        "errors": sum(1 for r in rows if r["error"]),
        "citations_shown": cited,
        "citation_precision_shown": round(good / float(cited), 3) if cited else None,
        "citations_dropped_by_checker": dropped,
        "raw_citation_precision": round(good / float(cited + dropped), 3) if cited + dropped else None,
        "uncited_steps": sum(r["score"]["uncited_steps"] for r in rows),
        "input_tokens": total_in,
        "output_tokens": total_out,
        "estimated_cost_usd": chat.estimate_cost(total_in, total_out),
    }
    print(json.dumps(summary, indent=2))
    if args.out:
        with io.open(args.out, "w", encoding="utf-8") as handle:
            json.dump({"summary": summary, "rows": rows}, handle, indent=2, ensure_ascii=False, default=str)
        print("Report written to %s" % args.out)
    return 0 if summary["passed"] == summary["questions"] else 1


if __name__ == "__main__":
    sys.exit(main())
