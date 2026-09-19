"""JSON-lines boundary for the visualization backend; no storage access here."""
import ast
import json
import math
import pathlib
import sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pandas as pd
from calculated_indicator_service import create_definition, evaluate_context


def hierarchy():
    source = pathlib.Path(__file__).with_name("reference.py").read_text(encoding="utf-8-sig")
    for node in ast.parse(source).body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "HIER" for t in node.targets):
            return ast.literal_eval(node.value)
    raise ValueError("Spatial/temporal hierarchy missing")


def selection(item):
    return {"candidate_id": item["candidateId"], "formula_table_name": item["formulaTableName"],
            "formula_table_aliases": item.get("formulaTableAliases") or [],
            "spatial_granularity": item["spatialGranularity"],
            "temporal_granularity": item["temporalGranularity"],
            "attribute_property_map": item.get("attributePropertyMap") or {},
            "spatial_parent_maps": item.get("spatialParentMaps") or {},
            "data": pd.DataFrame(item.get("rows") or [], columns=item.get("columns") or None)}


def main(request):
    selections = [selection(s) for s in request["sources"]]
    if request["action"] == "create":
        return create_definition(request["trajectoryId"], request["name"], request["formula"],
                                 selections, hierarchy(), source_indicator_ids=request["sourceIndicatorIds"],
                                 description=request.get("description", ""), creation_source=request.get("creationSource", "visualization"),
                                 thematic_scope=request.get("thematicScope") or [], lineage=request.get("lineage") or [],
                                 applicable_state_ids=request.get("applicableStateIds") or [])
    if request["action"] == "evaluate":
        return evaluate_context(request["definition"], selections, hierarchy(),
                                spatial_level=request["spatialLevel"], temporal_level=request["temporalLevel"],
                                selected_codes=request.get("selectedCodes"), selection_level=request.get("selectionLevel"))
    raise ValueError("Unknown calculated indicator action")


if __name__ == "__main__":
    try:
        result = main(json.load(sys.stdin))
        print(json.dumps(result, ensure_ascii=False, allow_nan=False,
                         default=lambda v: None if isinstance(v, float) and not math.isfinite(v) else str(v)))
    except (ValueError, KeyError, TypeError, ArithmeticError, SyntaxError) as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        sys.exit(1)
