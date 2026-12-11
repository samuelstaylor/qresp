"""Roadmap Idea 4 -- cross-paper discovery and calculation details.

Covers the deterministic input-file parsers, the stored `computation`
shape, GET /api/discover (filters, facets, coverage, public-only),
GET /api/discover/compare, POST /api/curation/suggest-computation (files,
prose, optional Claude through the shared quota gate), publish/edit
storing the cleaned shape, and the reviewed-manifest backfill tool.
"""
import json
import os
import unittest
from unittest import mock

from project import artifact_search
from project import compare_ai
from project import discovery as disc
from project.paperdao import Paper
from project.tests.test_curation_ai import AiTestBase
from project.tests.test_ownership_rules import load_fixture
from project.tests.test_permissions import OWNER, PermissionTestBase
from project.tools import backfill_computation as backfill

QE_INPUT = """&control
  calculation = 'scf'
/
&system
  ibrav=0, nat=8, ntyp=2, ecutwfc = 60.0, ecutrho=240, nspin=2
  input_dft='pbe0'
/
&electrons
/
ATOMIC_SPECIES
Mg 24.305 Mg_ONCV_PBE-1.2.upf
O  15.999 O_ONCV_PBE-1.2.upf
ATOMIC_POSITIONS crystal
Mg 0 0 0
Mg 0.5 0.5 0
Mg 0.5 0 0.5
Mg 0 0.5 0.5
O 0.5 0 0
O 0 0.5 0
O 0 0 0.5
O 0.5 0.5 0.5
K_POINTS automatic
4 4 4 0 0 0
"""

QBOX_INPUT = ("set cell 10 0 0 0 10 0 0 0 10\nspecies silicon Si_SG15.xml\n"
              "atom Si1 silicon 0 0 0\natom Si2 silicon 1 1 1\nset ecut 25\n"
              "set xc PBE\nset atoms_dyn MD\nrun 10\n")

WEST_INPUT = ("wstat_control:\n  wstat_calculation: S\n  n_pdep_eigen: 512\n"
              "wfreq_control:\n  wfreq_calculation: XWGQ\n")


def values(found, field):
    return [e["value"] for e in found.get(field, [])]


def params(found):
    return {p["name"]: p["value"] for p in found.get("parameters", [])}


def reset_caches():
    disc._CACHE.update(records=None, built=0.0, signature=None)
    artifact_search._CACHE["index"] = None
    artifact_search._CACHE["built"] = 0.0
    artifact_search._CACHE["signature"] = None


# ---- pure functions ------------------------------------------------------------

class TestVocabularyAndCleaning(unittest.TestCase):
    def test_aliases_map_to_one_spelling(self):
        self.assertEqual("PBE0", disc.canonical("functionals", "pbe0"))
        self.assertEqual("HSE06", disc.canonical("functionals", "hse"))
        self.assertEqual("GW", disc.canonical("methods", "G0W0"))
        self.assertEqual("SG15 ONCV", disc.canonical("pseudopotentials", "sg15"))

    def test_unknown_values_are_kept_as_typed(self):
        self.assertEqual("My Functional", disc.canonical("functionals", "  My   Functional "))
        self.assertEqual("", disc.canonical("methods", "   "))

    def test_clean_shape_dedupes_and_drops_junk(self):
        clean = disc.clean_computation({
            "functionals": ["pbe0", "PBE0", " hse "],
            "methods": "dft; g0w0",
            "materials": ["MgO", "", None, {"x": 1}],
            "parameters": [{"name": "ecut", "value": "60 Ry"}, {"name": "", "value": "x"},
                           {"name": "ECUT", "value": "dup"}, "bad"],
            "junk": 1,
        })
        self.assertEqual(["PBE0", "HSE06"], clean["functionals"])
        self.assertEqual(["DFT", "GW"], clean["methods"])
        self.assertEqual(["MgO"], clean["materials"])
        self.assertEqual([], clean["pseudopotentials"])
        self.assertEqual([{"name": "ecut", "value": "60 Ry"}], clean["parameters"])
        self.assertNotIn("junk", clean)

    def test_limits(self):
        clean = disc.clean_computation({
            "materials": ["M%d" % i for i in range(50)],
            "parameters": [{"name": "p%d" % i, "value": "v"} for i in range(50)],
        })
        self.assertEqual(disc.MAX_VALUES, len(clean["materials"]))
        self.assertEqual(disc.MAX_PARAMETERS, len(clean["parameters"]))
        long = disc.clean_computation({"materials": ["x" * 500]})
        self.assertEqual(disc.MAX_VALUE_CHARS, len(long["materials"][0]))

    def test_non_dict_is_empty_shape(self):
        for raw in (None, "text", [1, 2], 5):
            clean = disc.clean_computation(raw)
            self.assertFalse(disc.has_computation(clean))
            self.assertEqual(set(disc.FIELDS) | {"parameters"}, set(clean))


class TestInputParsers(unittest.TestCase):
    def test_quantum_espresso(self):
        found = disc.parse_input("run/scf.in", QE_INPUT)
        self.assertEqual(["DFT"], values(found, "methods"))
        self.assertEqual(["PBE0"], values(found, "functionals"))
        self.assertEqual(["SG15 ONCV"], values(found, "pseudopotentials"))
        self.assertEqual(["MgO"], values(found, "materials"))
        p = params(found)
        self.assertEqual("60 Ry", p["Wavefunction cutoff (ecutwfc)"])
        self.assertEqual("240 Ry", p["Density cutoff (ecutrho)"])
        self.assertEqual("4×4×4", p["k-points"])
        self.assertIn("Spin", p)
        self.assertTrue(all(e["source"] == "run/scf.in" for e in found["methods"]))

    def test_quantum_espresso_functional_from_pseudo_and_gamma(self):
        text = (QE_INPUT.replace("  input_dft='pbe0'\n", "")
                .replace("Mg_ONCV_PBE-1.2.upf", "Mg.pbe-spnl-kjpaw_psl.1.0.0.UPF")
                .replace("K_POINTS automatic\n4 4 4 0 0 0", "K_POINTS gamma"))
        found = disc.parse_input("relax.in", text)
        self.assertEqual(["PBE"], values(found, "functionals"))
        self.assertIn("PSlibrary", values(found, "pseudopotentials"))
        self.assertEqual("Gamma only", params(found)["k-points"])

    def test_convergence_thresholds(self):
        text = QE_INPUT.replace("&electrons\n", "&electrons\n  conv_thr = 1.0d-10\n")
        p = params(disc.parse_qe(text.replace("'scf'", "'relax', etot_conv_thr=1e-5"), "relax.in"))
        self.assertEqual("1e-10 Ry", p["SCF energy convergence (conv_thr)"])
        self.assertEqual("1e-05 Ry", p["Relaxation energy convergence (etot_conv_thr)"])
        q = params(disc.parse_qbox(QBOX_INPUT + "set scf_tol 1.e-8\n", "md.i"))
        self.assertEqual("1e-08", q["SCF convergence (scf_tol)"])

    def test_qe_md_is_aimd(self):
        found = disc.parse_qe(QE_INPUT.replace("'scf'", "'md'"), "md.in")
        self.assertIn("AIMD", values(found, "methods"))

    def test_qbox(self):
        found = disc.parse_input("md.i", QBOX_INPUT)
        self.assertEqual(["DFT", "AIMD"], values(found, "methods"))
        self.assertEqual(["PBE"], values(found, "functionals"))
        self.assertEqual(["Si"], values(found, "materials"))
        self.assertEqual(["SG15 ONCV"], values(found, "pseudopotentials"))
        self.assertEqual("25 Ry", params(found)["Wavefunction cutoff (ecut)"])

    def test_west(self):
        found = disc.parse_input("west.in", WEST_INPUT)
        self.assertEqual(["GW"], values(found, "methods"))
        self.assertEqual("512", params(found)["PDEP eigenpotentials (n_pdep_eigen)"])

    def test_unrecognized_text_gives_nothing(self):
        self.assertEqual({}, disc.parse_input("notes.in", "hello world\n"))

    def test_pseudo_families(self):
        self.assertEqual("SG15 ONCV", disc.pseudo_family("O_ONCV_PBE-1.2.upf"))
        self.assertEqual("PSlibrary", disc.pseudo_family("Si.pbe-n-rrkjus_psl.1.0.0.UPF"))
        self.assertEqual("PseudoDojo", disc.pseudo_family("nc-sr-04_pbe_standard/Si_pseudodojo.upf"))
        self.assertEqual("", disc.pseudo_family("Si.upf"))

    def test_candidate_inputs_skip_outputs_and_rank_inputs_first(self):
        picked = disc.candidate_inputs(["README.md", "scf.in", "out/scf.out", "west.in",
                                        "plot.py", "inputs/relax.pwi", "data.dat"])
        self.assertEqual({"scf.in", "west.in", "inputs/relax.pwi"}, set(picked))
        self.assertNotIn("out/scf.out", picked)
        many = disc.candidate_inputs(["r%d/scf.in" % i for i in range(40)])
        self.assertEqual(disc.MAX_INPUT_FILES, len(many))

    def test_prose_mentions_without_false_positives(self):
        found = disc.text_mentions(
            "We scan defects using G0W0 and the DDH functional; PBE0 and "
            "time-dependent density functional theory.", "text")
        self.assertIn("GW", values(found, "methods"))
        self.assertIn("TDDFT", values(found, "methods"))
        self.assertIn("PBE0", values(found, "functionals"))
        self.assertIn("DDH", values(found, "functionals"))
        self.assertNotIn("SCAN", values(found, "functionals"))
        self.assertIn("SCAN", values(disc.text_mentions("the SCAN functional", "t"), "functionals"))

    def test_merge_keeps_first_source(self):
        merged = disc.merge({"methods": [{"value": "DFT", "source": "a"}]},
                            {"methods": [{"value": "dft", "source": "b"},
                                         {"value": "GW", "source": "b"}]})
        self.assertEqual([{"value": "DFT", "source": "a"}, {"value": "GW", "source": "b"}],
                         merged["methods"])


# ---- discovery + compare over real (mongomock) records -------------------------

def make_paper(title, computation=None, tools=None, year=2020, **flags):
    data = load_fixture()
    data["reference"]["title"] = title
    data["reference"]["year"] = year
    if tools is not None:
        data["tools"] = tools
    paper = Paper(**data)
    if computation is not None:
        paper.computation = disc.clean_computation(computation)
    for key, value in flags.items():
        setattr(paper, key, value)
    paper.save()
    return str(paper.id)


class DiscoveryBase(PermissionTestBase):
    def setUp(self):
        super().setUp()
        Paper.drop_collection()
        reset_caches()
        self.mgo = make_paper("Spin defects in MgO", {
            "materials": ["MgO"], "methods": ["DFT", "GW"], "functionals": ["PBE0"],
            "pseudopotentials": ["SG15 ONCV"],
            "parameters": [{"name": "ecutwfc", "value": "60 Ry"}]}, year=2021)
        self.sic = make_paper("Divacancies in SiC", {
            "materials": ["SiC"], "methods": ["DFT"], "functionals": ["HSE06"],
            "parameters": [{"name": "ecutwfc", "value": "80 Ry"}, {"name": "k-points", "value": "Gamma only"}]},
            tools=[{"id": "t0", "kind": "software", "packageName": "Quantum ESPRESSO", "version": "7.2"}],
            year=2023)
        self.plain = make_paper("A record without details", year=2024)
        self.hidden = make_paper("Hidden MgO record", {"materials": ["MgO"]}, is_active=False)
        self.private = make_paper("Private MgO record", {"materials": ["MgO"]}, is_private=True)

    def tearDown(self):
        reset_caches()
        super().tearDown()

    def get(self, path):
        response = self.client.get(path)
        return response.status_code, response.json()


class TestDiscover(DiscoveryBase):
    def test_lists_public_records_with_details_first(self):
        status, body = self.get("/api/discover")
        self.assertEqual(200, status, body)
        ids = [r["id"] for r in body["results"]]
        self.assertEqual([self.sic, self.mgo, self.plain], ids)
        self.assertNotIn(self.hidden, ids)
        self.assertNotIn(self.private, ids)
        self.assertEqual({"records": 3, "with_details": 2}, body["coverage"])

    def test_filters_use_canonical_names(self):
        status, body = self.get("/api/discover?functional=pbe0")
        self.assertEqual(200, status)
        self.assertEqual([self.mgo], [r["id"] for r in body["results"]])
        self.assertEqual({"functionals": "PBE0"}, body["filters"])
        _, body = self.get("/api/discover?method=dft&material=sic")
        self.assertEqual([self.sic], [r["id"] for r in body["results"]])
        _, body = self.get("/api/discover?code=quantum%20espresso")
        self.assertEqual([self.sic], [r["id"] for r in body["results"]])

    def test_facets_count_public_records_and_ignore_their_own_filter(self):
        _, body = self.get("/api/discover?material=MgO")
        materials = {f["value"]: f["count"] for f in body["facets"]["materials"]}
        # The hidden and private MgO records are never counted.
        self.assertEqual({"MgO": 1, "SiC": 1}, materials)
        functionals = {f["value"]: f["count"] for f in body["facets"]["functionals"]}
        self.assertEqual({"PBE0": 1}, functionals)
        codes = {f["value"]: f["count"] for f in body["facets"]["codes"]}
        self.assertNotIn("Quantum ESPRESSO", codes)

    def test_free_text_question(self):
        status, body = self.get("/api/discover?q=divacancies")
        self.assertEqual(200, status)
        self.assertEqual([self.sic], [r["id"] for r in body["results"]])
        _, body = self.get("/api/discover?q=hidden")
        self.assertEqual([], body["results"])

    def test_paging_is_bounded(self):
        _, body = self.get("/api/discover?limit=1&offset=1")
        self.assertEqual(3, body["total"])
        self.assertEqual([self.mgo], [r["id"] for r in body["results"]])
        _, body = self.get("/api/discover?limit=100000")
        self.assertEqual(3, len(body["results"]))

    def test_summary_shape(self):
        _, body = self.get("/api/discover?material=SiC")
        card = body["results"][0]
        for key in ("id", "title", "authors", "year", "doi", "journal", "work_type",
                    "abstract", "tags", "computation", "codes", "figure_count"):
            self.assertIn(key, card)
        self.assertEqual([{"name": "Quantum ESPRESSO", "version": "7.2"}], card["codes"])
        self.assertNotIn("owner_email", card)

    def test_corpus_failure_is_503(self):
        with mock.patch.object(disc, "_load_records", side_effect=RuntimeError("db down")):
            status, body = self.get("/api/discover")
        self.assertEqual(503, status)
        self.assertNotIn("db down", json.dumps(body))

    def test_cache_refreshes_when_a_record_changes(self):
        _, body = self.get("/api/discover")
        self.assertEqual(3, body["total"])
        make_paper("A new public record")
        _, body = self.get("/api/discover")
        self.assertEqual(4, body["total"])


class TestCompare(DiscoveryBase):
    def test_two_public_records_side_by_side(self):
        status, body = self.get("/api/discover/compare?ids=%s,%s" % (self.mgo, self.sic))
        self.assertEqual(200, status, body)
        self.assertEqual([self.mgo, self.sic], [r["id"] for r in body["records"]])
        self.assertEqual(["ecutwfc", "k-points"], body["parameter_names"])
        self.assertEqual(0, body["missing"])
        for record in body["records"]:
            self.assertIn("figures", record)
            self.assertLessEqual(len(record["figures"]), 6)
            for figure in record["figures"]:
                self.assertEqual("figure", figure["type"])
                self.assertFalse([k for k in figure if k.startswith("_")])

    def test_hidden_and_private_records_are_missing_not_shown(self):
        status, body = self.get("/api/discover/compare?ids=%s,%s,%s"
                                % (self.mgo, self.hidden, self.private))
        self.assertEqual(200, status)
        self.assertEqual([self.mgo], [r["id"] for r in body["records"]])
        self.assertEqual(2, body["missing"])

    def test_bounds(self):
        for ids in ("", self.mgo, "%s,%s" % (self.mgo, self.mgo), "not-an-id,also-bad",
                    ",".join(["%024x" % i for i in range(6)])):
            status, _ = self.get("/api/discover/compare?ids=" + ids)
            self.assertEqual(400, status, ids)


# ---- curator suggestions -------------------------------------------------------

class TestSuggestComputation(AiTestBase):
    PATH = "/api/curation/suggest-computation"

    def test_requires_sign_in(self):
        response = self.client.post(self.PATH, json={"paper": {"title": "PBE0"}})
        self.assertIn(response.status_code, (401, 403))

    def test_files_and_text_without_ai(self):
        self.login()
        found = disc.parse_input("scf.in", QE_INPUT)
        with mock.patch.object(disc, "read_folder_inputs",
                               return_value=(found, ["scf.in"], "")) as reader, \
                mock.patch("project.assist.call_gemini") as gemini:
            response = self.post(self.PATH, {
                "path": "https://example.org/data/run", "use_ai": False,
                "paper": {"title": "GW band gaps", "abstract": "Using the r2SCAN functional."}})
        self.assertEqual(200, response.status_code, response.text)
        reader.assert_called_once_with("https://example.org/data/run")
        gemini.assert_not_called()
        body = response.json()
        s = body["suggestions"]
        self.assertEqual(["scf.in"], body["files_read"])
        self.assertFalse(body["used_ai"])
        self.assertIn({"value": "PBE0", "source": "scf.in"}, s["functionals"])
        self.assertIn({"value": "r2SCAN", "source": disc.SOURCE_TEXT}, s["functionals"])
        self.assertIn("GW", [e["value"] for e in s["methods"]])
        self.assertEqual(set(disc.FIELDS) | {"parameters"}, set(s))

    def test_no_path_reads_no_folder(self):
        self.login()
        with mock.patch.object(disc, "read_folder_inputs") as reader:
            response = self.post(self.PATH, {"paper": {"title": "x"}})
        self.assertEqual(200, response.status_code)
        reader.assert_not_called()

    def test_ai_suggestions_are_cleaned_and_labelled(self):
        self.login()
        answer = json.dumps({"materials": ["NV center in diamond"], "methods": ["many-body perturbation theory"],
                             "functionals": [], "pseudopotentials": [],
                             "parameters": [{"name": "Supercell", "value": "512 atoms"}]})
        with mock.patch("project.assist.call_gemini", return_value=(answer, None)) as gemini:
            response = self.post(self.PATH, {"use_ai": True, "consent": True,
                                             "paper": {"title": "Spin defects"}})
        self.assertEqual(200, response.status_code, response.text)
        gemini.assert_called_once()
        body = response.json()
        self.assertTrue(body["used_ai"])
        self.assertIsNone(body["ai_error"])
        self.assertIn({"value": "MBPT", "source": disc.SOURCE_AI}, body["suggestions"]["methods"])
        self.assertIn({"name": "Supercell", "value": "512 atoms", "source": disc.SOURCE_AI},
                      body["suggestions"]["parameters"])

    def test_ai_needs_consent_and_still_returns_file_suggestions(self):
        self.login()
        with mock.patch("project.assist.call_gemini") as gemini:
            response = self.post(self.PATH, {"use_ai": True, "consent": False,
                                             "paper": {"title": "PBE0 study"}})
        self.assertEqual(200, response.status_code)
        gemini.assert_not_called()
        body = response.json()
        self.assertFalse(body["used_ai"])
        self.assertTrue(body["ai_error"])
        self.assertIn("PBE0", [e["value"] for e in body["suggestions"]["functionals"]])

    def test_failed_ai_call_is_refunded(self):
        self.login()
        with mock.patch("project.assist.call_gemini", return_value=("not json", None)), \
                mock.patch("project.curation_ai._refund") as refund:
            response = self.post(self.PATH, {"use_ai": True, "consent": True,
                                             "paper": {"title": "x"}})
        self.assertEqual(200, response.status_code)
        self.assertFalse(response.json()["used_ai"])
        refund.assert_called_once()
        self.assertEqual(1, refund.call_args[0][1])


# ---- storage: publish, edit, details -------------------------------------------

class TestStoredComputation(PermissionTestBase):
    def headers(self):
        return {"X-CSRF-Token": self.csrf}

    def test_publish_stores_the_clean_shape(self):
        self.login(OWNER)
        payload = load_fixture()
        payload["computation"] = {"functionals": ["pbe0", "PBE0"], "methods": "gw",
                                  "parameters": [{"name": "ecut", "value": "60 Ry"}], "evil": "x"}
        with mock.patch("project.utils.mail.mailClient"):
            response = self.client.post("/api/publish", json=payload, headers=self.headers())
        self.assertEqual(200, response.status_code, response.text)
        stored = Paper.objects.get(id=response.json()["id"]).computation
        self.assertEqual(["PBE0"], stored["functionals"])
        self.assertEqual(["GW"], stored["methods"])
        self.assertNotIn("evil", stored)

    def test_edit_stores_the_clean_shape_and_details_return_it(self):
        self.login(OWNER)
        response = self.client.put("/api/paper/%s" % self.owned_id, headers=self.headers(),
                                   json={"computation": {"materials": ["MgO", "mgo"]}})
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual(["MgO"], Paper.objects.get(id=self.owned_id).computation["materials"])
        details = self.client.get("/api/paper/%s" % self.owned_id).json()
        self.assertEqual(["MgO"], details["computation"]["materials"])
        self.assertEqual([], details["computation"]["methods"])

    def test_legacy_record_details_have_the_empty_shape(self):
        details = self.client.get("/api/paper/%s" % self.ownerless_id).json()
        self.assertFalse(disc.has_computation(details["computation"]))
        self.assertEqual(set(disc.FIELDS) | {"parameters"}, set(details["computation"]))


# ---- backfill tool -------------------------------------------------------------

class TestBackfill(PermissionTestBase):
    def raw(self, paper_id):
        return Paper.objects.get(id=paper_id).to_mongo().to_dict()

    def test_plan_suggests_from_text_and_skips_records_with_details(self):
        paper = Paper.objects.get(id=self.owned_id)
        paper.reference.title = "Hybrid functional PBE0 and G0W0 study"
        paper.save()
        done = Paper.objects.get(id=self.ownerless_id)
        done.computation = disc.clean_computation({"materials": ["MgO"]})
        done.save()
        rows, skipped = backfill.plan([self.raw(self.owned_id), self.raw(self.ownerless_id)],
                                      read_folders=False)
        self.assertEqual(1, skipped)
        self.assertEqual([self.owned_id], [r["id"] for r in rows])
        self.assertIn("PBE0", rows[0]["computation"]["functionals"])
        self.assertEqual([disc.SOURCE_TEXT], rows[0]["sources"]["functionals"])

    def test_plan_reads_folders_only_when_asked(self):
        with mock.patch.object(disc, "read_folder_inputs", return_value=({}, [], "")) as reader:
            backfill.plan([self.raw(self.owned_id)], read_folders=False)
            reader.assert_not_called()

    def test_apply_writes_only_records_still_without_details(self):
        done = Paper.objects.get(id=self.ownerless_id)
        done.computation = disc.clean_computation({"materials": ["Kept"]})
        done.save()
        rows = [{"id": self.owned_id, "computation": {"functionals": ["pbe0"]}},
                {"id": self.ownerless_id, "computation": {"materials": ["Overwrite"]}},
                {"id": "0" * 24, "computation": {"materials": ["Nobody"]}},
                {"id": self.owned_id, "computation": {}}]
        written = backfill.apply_manifest(rows)
        self.assertEqual([self.owned_id], written)
        self.assertEqual(["PBE0"], Paper.objects.get(id=self.owned_id).computation["functionals"])
        self.assertEqual(["Kept"], Paper.objects.get(id=self.ownerless_id).computation["materials"])


# ---- Claude compares records ---------------------------------------------------

class TestCompareWithAi(AiTestBase):
    PATH = "/api/assist/compare-records"

    def setUp(self):
        super().setUp()
        Paper.drop_collection()
        compare_ai._EXCERPTS.clear()
        self.a = make_paper("Spin defects in MgO", {"materials": ["MgO"], "functionals": ["PBE0"]})
        self.b = make_paper("Divacancies in SiC", {"materials": ["SiC"], "functionals": ["HSE06"]})
        self.hidden = make_paper("Hidden record", is_active=False)
        self.excerpts = mock.patch.object(compare_ai, "folder_excerpts", return_value=[
            ("scf.in", "&electrons\n  conv_thr = 1.0d-10\n/",
             {"parameters": [{"name": "SCF energy convergence (conv_thr)", "value": "1e-10 Ry",
                              "source": "scf.in"}]})])
        self.excerpts.start()

    def tearDown(self):
        self.excerpts.stop()
        Paper.drop_collection()
        super().tearDown()

    def ask(self, body, answer=None, error=None):
        with mock.patch("project.assist.call_gemini",
                        return_value=(json.dumps(answer) if answer is not None else None, error)) as call:
            response = self.post(self.PATH, body)
        return response, call

    def test_overview_maps_refs_to_records_and_lists_files_read(self):
        self.login()
        answer = {"summary": "MgO vs SiC.", "similarities": ["Both hybrid DFT."],
                  "differences": [{"aspect": "Functional", "values": [
                      {"ref": "R1", "value": "PBE0", "evidence": "calculation details"},
                      {"ref": "R9", "value": "bogus", "evidence": ""}]}],
                  "caveats": []}
        response, call = self.ask({"consent": True, "ids": [self.a, self.b, self.hidden]}, answer)
        self.assertEqual(200, response.status_code, response.text)
        body = response.json()
        self.assertEqual("overview", body["mode"])
        values = body["differences"][0]["values"]
        self.assertEqual([self.a, self.b], [v["id"] for v in values])
        self.assertEqual("PBE0", values[0]["value"])
        self.assertEqual("not given", values[1]["value"])
        self.assertEqual([["scf.in"], ["scf.in"]], [s["files_read"] for s in body["sources"]])
        payload = call.call_args[0][1]
        self.assertEqual(["R1", "R2"], [r["ref"] for r in payload["records"]])
        self.assertNotIn("Hidden record", json.dumps(payload))
        self.assertNotIn("curator@example.com", json.dumps(payload))
        self.assertEqual("1e-10 Ry",
                         payload["records"][0]["input_files"][0]["extracted_parameters"][0]["value"])

    def test_question_answers_per_record(self):
        self.login()
        answer = {"answer": "R1 used 1e-10 Ry; R2 is not given.",
                  "per_record": [{"ref": "R1", "answer": "1e-10 Ry", "evidence": "scf.in conv_thr",
                                  "found": True}],
                  "caveats": []}
        response, call = self.ask({"consent": True, "ids": [self.a, self.b],
                                   "question": "What energy convergence threshold?",
                                   "history": [{"question": "q0", "answer": "a0"}] * 5}, answer)
        self.assertEqual(200, response.status_code, response.text)
        body = response.json()
        self.assertEqual("question", body["mode"])
        self.assertEqual([self.a, self.b], [r["id"] for r in body["per_record"]])
        self.assertTrue(body["per_record"][0]["found"])
        self.assertFalse(body["per_record"][1]["found"])
        payload = call.call_args[0][1]
        self.assertEqual("What energy convergence threshold?", payload["question"])
        self.assertEqual(compare_ai.MAX_HISTORY, len(payload["history"]))

    def test_needs_consent_sign_in_and_two_public_records(self):
        with mock.patch("project.assist.call_gemini") as call:
            response = self.client.post(self.PATH, json={"consent": True, "ids": [self.a, self.b]})
        self.assertIn(response.status_code, (401, 403))
        call.assert_not_called()
        self.login()
        response, call = self.ask({"consent": False, "ids": [self.a, self.b]}, {})
        self.assertEqual(400, response.status_code)
        call.assert_not_called()
        response, call = self.ask({"consent": True, "ids": [self.a]}, {})
        self.assertEqual(400, response.status_code)
        call.assert_not_called()
        with mock.patch("project.curation_ai._refund") as refund:
            response, call = self.ask({"consent": True, "ids": [self.a, self.hidden]}, {})
        self.assertEqual(400, response.status_code)
        call.assert_not_called()
        refund.assert_called_once()

    def test_unusable_answer_is_refunded(self):
        self.login()
        with mock.patch("project.curation_ai._refund") as refund:
            response, _call = self.ask({"consent": True, "ids": [self.a, self.b]}, None)
        self.assertGreaterEqual(response.status_code, 500)
        refund.assert_called_once()

    def test_excerpt_shortens_coordinate_lists(self):
        text = "ATOMIC_POSITIONS crystal\n" + "\n".join("C 0.%d 0.1 0.2" % i for i in range(20)) + "\nK_POINTS gamma\n"
        out = compare_ai.excerpt(text)
        self.assertIn("... (16 more coordinate lines)", out)
        self.assertIn("K_POINTS gamma", out)
        self.assertLessEqual(len(compare_ai.excerpt("x" * 9000)), compare_ai.MAX_EXCERPT_CHARS + 20)


if __name__ == "__main__":
    unittest.main()
