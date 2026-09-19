"""Offline regression tests; never import the network-backed reference module."""
import ast
import copy
import io
import json
import math
import pathlib
import sys
import types
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import pandas as pd

reference = types.ModuleType("reference")
for node in ast.parse((ROOT / "reference.py").read_text(encoding="utf-8-sig")).body:
    if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "HIER" for t in node.targets):
        reference.HIER = ast.literal_eval(node.value)
for name in ("ANALYTICAL_TRAJECTORY_DIR", "CATALOG_PATH", "GOV_ANALYTICAL_METADATA_DIR", "GOV_ANALYTICAL_PERF_DIR", "LAKE_BUCKET"):
    setattr(reference, name, name.lower())
reference.minio_key = str
sys.modules["reference"] = reference
from trajectory_storage import build_galaxy_tables, _normalise_trajectory_metadata, _parquet_bytes
from derived_granularity import resolve_derived_granularity, attach_reference_mappings


def selection(identifier, rows, spatial="commune", temporal="year"):
    frame = pd.DataFrame(rows)
    return {"candidate_id": identifier, "formula_table_name": identifier,
            "spatial_granularity": spatial, "temporal_granularity": temporal,
            "data": frame, "state_data": {"TRAJ9-S1": frame},
            "applicable_states": ["TRAJ9-S1"], "candidate_themes": [],
            "selected_columns": list(frame.columns), "dimension_columns": [],
            "attribute_property_map": {}}


def trajectory(formula="SUM(pop[value])"):
    definition = {"name": "Derived test", "formula": formula,
                  "applicable_states": ["TRAJ9-S1"],
                  "lineage": [{"candidateId": "pop"}]}
    return {"trajID": "TRAJ9", "type": "natural", "derivedIndicators": [definition],
            "states": [{"stateID": "TRAJ9-S1", "stateScope": {
                "spatialScope": {"spatialScopeLevel": "departement", "spatialValue": ["40"]},
                "temporalScope": {"temporalScopeLevel": "year", "timePeriods": [{"startTime": "2020", "endTime": "2020"}]},
                "themes": []}, "indicators": [{**definition, "derived": True,
                    "granularity": {"spatialGranularity": "departement", "temporalGranularity": "year"}}]}]}


class DerivedStorageTests(unittest.TestCase):
    def test_spatial_dimension_uses_reference_names_and_parent_codes(self):
        item = selection("pop", [{"CODGEO": "40001", "year": 2020, "value": 4},
                                 {"CODGEO": "40002", "year": 2020, "value": 6}])
        item["spatial_parent_maps"] = {"departement": {"40001": "40", "40002": "40"},
                                       "region": {"40001": "75", "40002": "75"}}
        references = {"region": pd.DataFrame([{"code": "75", "nom": "Nouvelle-Aquitaine"}]),
                      "departement": pd.DataFrame([{"code": "40", "nom": "Landes"}]),
                      "commune": pd.DataFrame([{"code": "40001", "nom": "Aire-sur-l'Adour"},
                                                {"code": "40002", "nom": "Amou"}])}
        tables = build_galaxy_tables(trajectory(), [item], references)
        dimension = tables["dim_spatial"]
        scope = dimension[(dimension.spatial_level == "departement") &
                          (dimension.dimension_role == "scope")].iloc[0]
        self.assertEqual((scope.spatial_code, scope.spatial_name), ("40", "Landes"))
        commune = dimension[(dimension.spatial_code == "40001")].iloc[0]
        self.assertEqual((commune.spatial_name, commune.departement_code,
                          commune.departement_name, commune.region_name),
                         ("Aire-sur-l'Adour", "40", "Landes", "Nouvelle-Aquitaine"))
        self.assertEqual(len(tables["bridge_candidate_state"]), 1)

    def test_finest_capability_and_contextual_levels(self):
        from calculated_indicator_service import create_definition, evaluate_context
        a = selection("pop", [{"CODGEO": "40001", "year": 2020, "value": 4},
                              {"CODGEO": "40002", "year": 2020, "value": 6}])
        a["selected_indicators"] = ["value"]
        formula = "SUM(pop[value])"
        definition = create_definition("TRAJ9", "Population", formula, [a], reference.HIER,
                                       source_indicator_ids=["TRAJ9-I1"])
        self.assertEqual(definition["finestReachableSpatialLevel"], "commune")
        self.assertEqual(definition["finestReachableTemporalLevel"], "year")
        self.assertEqual(definition["sourceIndicatorIds"], ["TRAJ9-I1"])
        self.assertEqual(definition["evaluationMode"], "contextual")
        self.assertEqual(evaluate_context(definition, [a], reference.HIER,
            spatial_level="commune", temporal_level="year")["groups"][0]["value"], 4)
        department = evaluate_context(definition, [a], reference.HIER,
            spatial_level="departement", temporal_level="year")
        self.assertEqual(department["value"], 10)
        self.assertEqual(department["groups"], [{"code":"40", "temporalValue":"2020", "value":10.0, "level":"departement"}])
        selection_result = evaluate_context(definition, [a], reference.HIER,
            spatial_level="commune", temporal_level="year", selected_codes=["40001"])
        self.assertEqual(selection_result["value"], 4)
        with self.assertRaisesRegex(ValueError, "finer"):
            evaluate_context(definition, [a], reference.HIER,
                spatial_level="iris", temporal_level="year")

    def test_mixed_spatial_temporal_and_rate_reaggregation(self):
        from calculated_indicator_service import create_definition, evaluate_context
        a = selection("pop", [{"CODGEO":"40001", "month":"2020-01", "value":4},
                              {"CODGEO":"40002", "month":"2020-02", "value":6}], temporal="month")
        b = selection("department", [{"DEP":"40", "year":2020, "value":20}], spatial="departement")
        definition = create_definition("TRAJ9", "Rate", "DIVIDE(SUM(pop[value]),SUM(department[value]))",
            [a,b], reference.HIER, source_indicator_ids=["A","B"])
        self.assertEqual(definition["finestReachableSpatialLevel"], "departement")
        self.assertEqual(definition["finestReachableTemporalLevel"], "year")
        self.assertEqual(evaluate_context(definition,[a,b],reference.HIER,
            spatial_level="departement",temporal_level="year")["value"], .5)
        with self.assertRaisesRegex(ValueError, "finer"):
            evaluate_context(definition,[a,b],reference.HIER,
                spatial_level="commune",temporal_level="year")
        with self.assertRaisesRegex(ValueError, "finer"):
            evaluate_context(definition,[a,b],reference.HIER,
                spatial_level="departement",temporal_level="month")
        with self.assertRaisesRegex(ValueError, "Cannot apply commune filter"):
            evaluate_context(definition,[a,b],reference.HIER,spatial_level="departement",
                temporal_level="year",selected_codes=["40001"],selection_level="commune")

    def test_window2_persists_definition_without_derived_fact_values(self):
        class Client:
            def __init__(self): self.objects={}
            def put_object(self, **kw): self.objects[kw["Key"]]=kw["Body"]
            def get_object(self, **kw): raise KeyError(kw["Key"])
        from trajectory_storage import store_trajectory
        a=selection("pop",[{"CODGEO":"40001","year":2020,"value":4}])
        a["selected_indicators"]=["value"]
        traj=trajectory()
        traj["states"][0]["indicators"].insert(0,{"name":"value","formula":"SUM(pop[value])",
            "sourceCandidateId":"pop","granularity":{"spatialGranularity":"commune","temporalGranularity":"year"}})
        client=Client()
        metadata=store_trajectory(traj,[a],client)
        definitions=metadata["calculatedIndicators"]
        self.assertEqual(len(definitions),1)
        self.assertEqual(definitions[0]["sourceIndicatorIds"],[metadata["indicators"][0]["indicatorID"]])
        self.assertEqual(definitions[0]["finestReachableSpatialLevel"],"commune")
        self.assertEqual(definitions[0]["persistenceStatus"],"saved")
        catalog=json.loads(client.objects["catalog_path"].decode())
        self.assertEqual(catalog["analytical"]["trajectories"][0]["calculatedIndicatorIds"],
                         [definitions[0]["indicatorID"]])
        self.assertNotIn("fact_derived_indicators",metadata["analyticalObjects"])
        self.assertEqual(metadata["states"][0]["stateScope"]["spatialScope"]["spatialScopeLevel"],"departement")

    def test_cross_branch_reference_mapping_must_be_unambiguous(self):
        from derived_granularity import attach_reference_mappings
        from calculated_indicator_service import create_definition
        a=selection("pop",[{"CODGEO":"40001","year":2020,"value":10}])
        b=selection("area",[{"EPCI":"20001","year":2020,"value":20}],spatial="epci")
        attach_reference_mappings([a,b],b"Code Officiel Commune,Code Officiel EPCI\n40001,20001\n",reference.HIER)
        definition=create_definition("TRAJ9","Rate","DIVIDE(SUM(pop[value]),SUM(area[value]))",
            [a,b],reference.HIER,source_indicator_ids=["A","B"])
        self.assertEqual(definition["finestReachableSpatialLevel"],"epci")
        a.pop("spatial_parent_maps")
        attach_reference_mappings([a,b],b"Code Officiel Commune,Code Officiel EPCI\n40001,20001\n40001,20002\n",reference.HIER)
        with self.assertRaisesRegex(ValueError,"reachable"):
            create_definition("TRAJ9","Rate","DIVIDE(SUM(pop[value]),SUM(area[value]))",
                [a,b],reference.HIER,source_indicator_ids=["A","B"])

    def test_formula_engine_filters_and_invalid_syntax(self):
        from calculated_indicator_service import evaluate_formula, create_definition
        frame=pd.DataFrame({"NB":[2,3,7],"AGE":["11","14","15"]})
        self.assertEqual(evaluate_formula("CALCULATE(SUM(pop[NB]), pop[AGE] >= 11, pop[AGE] < 15)",{"pop":frame}),5)
        self.assertEqual(evaluate_formula("SUM(pop[NB]) +\nSUM(pop[AGE])",{"pop":frame}),52)
        self.assertTrue(math.isnan(evaluate_formula("SUM(pop[NB])",{"pop":pd.DataFrame(columns=["NB"])})))
        a=selection("pop",[{"CODGEO":"40001","year":2020,"value":1}])
        with self.assertRaises(ValueError):
            create_definition("TRAJ9","Bad","eval(pop[value])",[a],reference.HIER,source_indicator_ids=["A"])
        with self.assertRaisesRegex(ValueError,"trailing operator"):
            create_definition("TRAJ9","Incomplete","SUM(pop[value]) +",[a],reference.HIER,source_indicator_ids=["A"])


if __name__ == "__main__":
    unittest.main()
