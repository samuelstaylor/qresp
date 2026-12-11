"""Suggest calculation details for existing records, then apply the reviewed ones.

Roadmap Idea 4 asks for the new `computation` fields to be backfilled as
SUGGESTIONS a person confirms. This tool does exactly that, in two steps,
and nothing in the running application calls it.

1. Look (default, writes nothing). For every public, active record that has
   no calculation details yet, read its file-server folder's input files
   (Quantum ESPRESSO, Qbox, WEST) and scan its title, abstract and keywords,
   with the same deterministic code the curator's "Suggest from files" button
   uses (project.discovery). The result is a manifest: one entry per record,
   with each suggested value and where it came from.

2. Apply, only after a person has read and edited that manifest (delete any
   value that is wrong, or a whole record). `--execute --manifest FILE`
   writes the manifest's values to records that STILL have no calculation
   details. An existing value is never overwritten.

No AI is used here: a batch over every record would spend the AI budget
without a person looking at each call. Curators can ask Claude from the
curator page, one record at a time.

USAGE
=====
    # 1. Look (needs the same QRESP_FILESERVER_ROOTS as the site to read folders).
    python -m project.tools.backfill_computation \\
        --mongodb-uri "mongodb://localhost:27017/explorer" \\
        --manifest /tmp/computation-backfill.json

    # 2. Edit /tmp/computation-backfill.json, then:
    python -m project.tools.backfill_computation \\
        --mongodb-uri "mongodb://localhost:27017/explorer" \\
        --manifest /tmp/computation-backfill.json --execute
"""

import argparse
import io
import json

import mongoengine

from project import discovery


def _suggest_for(paper, read_folders=True):
    """The suggestion entry for one record (raw dict), or None."""
    reference = paper.get("reference") or {}
    info = paper.get("info") or {}
    text = " \n".join(str(x) for x in [reference.get("title"), reference.get("publishedAbstract")]
                      + list(paper.get("tags") or []) if x)
    found, files_read, note = {}, [], ""
    path = str(info.get("fileServerPath") or "").strip()
    if read_folders and path and "/blob/" not in path:
        found, files_read, note = discovery.read_folder_inputs(path)
    found = discovery.merge(found, discovery.text_mentions(text, discovery.SOURCE_TEXT))
    if not any(found.get(f) for f in discovery.FIELDS + ("parameters",)):
        return None
    computation = {f: [e["value"] for e in found.get(f, [])] for f in discovery.FIELDS}
    computation["parameters"] = [{"name": p["name"], "value": p["value"]}
                                 for p in found.get("parameters", [])]
    return {
        "id": str(paper.get("_id")),
        "title": str(reference.get("title") or "")[:200],
        "computation": discovery.clean_computation(computation),
        "sources": {f: sorted({e["source"] for e in found.get(f, [])})
                    for f in discovery.FIELDS + ("parameters",) if found.get(f)},
        "files_read": files_read,
        "note": note,
    }


def plan(papers, read_folders=True):
    rows, skipped = [], 0
    for paper in papers:
        if discovery.has_computation(paper.get("computation")):
            skipped += 1
            continue
        row = _suggest_for(paper, read_folders=read_folders)
        if row:
            rows.append(row)
    return rows, skipped


def apply_manifest(rows):
    """Write reviewed rows to records that still have no details; returns ids written."""
    from project.models import Paper
    written = []
    for row in rows:
        computation = discovery.clean_computation((row or {}).get("computation"))
        if not discovery.has_computation(computation):
            continue
        paper = Paper.objects(id=str(row.get("id"))).first()
        if paper is None or discovery.has_computation(getattr(paper, "computation", None)):
            continue
        paper.computation = computation
        paper.save()
        written.append(str(paper.id))
    return written


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Suggest calculation details for existing public records; "
                    "writes only with --execute and a reviewed manifest.")
    parser.add_argument("--mongodb-uri", required=True)
    parser.add_argument("--manifest", required=True,
                        help="Where to write the suggestions (look) or read the reviewed ones (--execute)")
    parser.add_argument("--execute", action="store_true",
                        help="Apply the reviewed manifest to records that still have no details")
    parser.add_argument("--no-folders", action="store_true",
                        help="Only scan titles, abstracts and keywords; do not read file servers")
    args = parser.parse_args(argv)

    mongoengine.connect(host=args.mongodb_uri)
    try:
        if args.execute:
            with io.open(args.manifest, encoding="utf-8") as handle:
                rows = json.load(handle)
            written = apply_manifest(rows)
            print("Wrote calculation details to %d record(s): %s"
                  % (len(written), ", ".join(written) or "none"))
            return 0
        from project.models import active_papers
        papers = [p.to_mongo().to_dict() for p in active_papers()]
        rows, skipped = plan(papers, read_folders=not args.no_folders)
    finally:
        mongoengine.disconnect()

    with io.open(args.manifest, "w", encoding="utf-8") as handle:
        handle.write(json.dumps(rows, indent=2, ensure_ascii=False))
    print("%d public record(s) checked; %d already have details; %d have suggestions."
          % (len(papers), skipped, len(rows)))
    print("Suggestions written to %s. Nothing was changed. Review the file, delete wrong "
          "values, then re-run with --execute." % args.manifest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
