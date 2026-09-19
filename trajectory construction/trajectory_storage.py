"""Build and persist a galaxy-style analytical trajectory package."""
from __future__ import annotations

import ast
import hashlib
import io
import json
import operator
import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List

import pandas as pd
from calculated_indicator_service import evaluate_formula, create_definition

from reference import (
    HIER,
    ANALYTICAL_TRAJECTORY_DIR,
    CATALOG_PATH,
    GOV_ANALYTICAL_METADATA_DIR,
    GOV_ANALYTICAL_PERF_DIR,
    LAKE_BUCKET,
    minio_key,
)

BUCKET = LAKE_BUCKET
ANALYTICAL_PREFIX = minio_key(ANALYTICAL_TRAJECTORY_DIR)
GOVERNANCE_PREFIX = minio_key(GOV_ANALYTICAL_METADATA_DIR)
PERFORMANCE_PREFIX = minio_key(GOV_ANALYTICAL_PERF_DIR)
CATALOG_KEY = minio_key(CATALOG_PATH)


def _safe(value: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]+", "_", value).strip("_") or "trajectory"


def _parquet_bytes(frame: pd.DataFrame) -> bytes:
    buffer = io.BytesIO()
    frame.to_parquet(buffer, index=False)
    return buffer.getvalue()


def _put(client, key: str, body: bytes, content_type: str) -> None:
    client.put_object(Bucket=BUCKET, Key=key, Body=body, ContentType=content_type)


def _period_rows(scope: Dict[str, Any]) -> List[Dict[str, Any]]:
    temporal = scope.get("temporalScope", {})
    return [
        {"temporal_key": i, "start_time": p.get("startTime"), "end_time": p.get("endTime"),
         "temporal_level": temporal.get("temporalScopeLevel")}
        for i, p in enumerate(temporal.get("timePeriods", []), 1)
    ]


def _theme_name(theme: Any) -> str:
    if isinstance(theme, dict):
        return str(theme.get("themeName") or theme.get("themeDescription") or "").strip()
    return str(theme or "").strip()


def build_galaxy_tables(trajectory: Dict[str, Any], selections: List[Dict[str, Any]],
                        spatial_references: Dict[str, pd.DataFrame] | None = None) -> Dict[str, pd.DataFrame]:
    """Create conformed dimensions plus one fact table per selected candidate."""
    states = trajectory.get("states", [])
    spatial_rows, temporal_rows, theme_rows = [], [], []
    seen_spatial = set()

    def add_spatial(state_no, level, value, role, parents=None):
        value = str(value).strip()
        if not value or value.lower() in {"nan", "none"}:
            return
        identity = (state_no, level, value, role)
        if identity in seen_spatial:
            return
        seen_spatial.add(identity)
        row = {"spatial_key": len(spatial_rows) + 1, "state_no": state_no,
               "spatial_value": value, "spatial_code": value,
               "spatial_name": value,
               "spatial_level": level, "dimension_role": role}
        for parent_level, parent_code in (parents or {}).items():
            if parent_code:
                row[f"{parent_level}_code"] = parent_code
                row[f"{parent_level}_name"] = parent_code
        spatial_rows.append(row)

    native_columns = {
        "region": ["REG", "Code région Insee"],
        "academie": ["ACA", "Code académie"],
        "departement": ["DEP", "Code département"],
        "arrondissement_departemental": ["ARR", "Code arrondissement départemental"],
        "canton": ["CAN", "Code canton"],
        "commune": ["CODGEO", "Code commune", "commune_code", "COM"],
        "epci": ["EPCI", "Code EPCI"],
        "arrondissement_communal": ["ARM", "Code arrondissement communal"],
        "iris": ["IRIS", "CODE_IRIS"],
    }
    for state_no, state in enumerate(states, 1):
        scope = state["stateScope"]
        spatial = scope["spatialScope"]
        for value in spatial.get("spatialValue", []):
            add_spatial(state_no, spatial.get("spatialScopeLevel"), value, "scope")
        for row in _period_rows(scope):
            row.update({"temporal_key": len(temporal_rows) + 1, "state_no": state_no, "dimension_role": "scope"})
            temporal_rows.append(row)
        for theme in scope.get("themes", []):
            theme_rows.append({"thematic_key": len(theme_rows) + 1, "state_no": state_no,
                               "theme_name": theme.get("themeName"),
                               "theme_description": theme.get("themeDescription", ""),
                               "theme_source": "trajectory_scope"})
        for selection in selections:
            if selection.get("applicable_states") and state.get("stateID") not in selection["applicable_states"]:
                continue
            level = selection.get("spatial_granularity") or selection.get("spatialGranularity")
            frame = selection.get("state_data", {}).get(state.get("stateID"), selection.get("data"))
            if not level or frame is None or frame.empty:
                continue
            properties = selection.get("attribute_property_map") or {}
            preferred = [column for column, info in properties.items()
                         if info.get("spatialLevel") == level and "code" in column.lower()]
            column = next((name for name in preferred + native_columns.get(level, []) if name in frame.columns), None)
            if not column:
                continue
            mappings = selection.get("spatial_parent_maps") or {}
            for value in frame[column].dropna().astype(str).unique():
                parents = {parent: str(mapping[value]) for parent, mapping in mappings.items()
                           if value in mapping and mapping[value] is not None}
                add_spatial(state_no, level, value, "member", parents)
                for parent, parent_code in parents.items():
                    add_spatial(state_no, parent, parent_code, "member")
    # Resolve only codes that occur in this trajectory. The complete reference,
    # especially IRIS, can be much larger than the resulting dimension.
    needed_codes: Dict[str, set] = {}
    for row in spatial_rows:
        needed_codes.setdefault(row["spatial_level"], set()).add(row["spatial_code"])
        for key, value in row.items():
            if key.endswith("_code") and key != "spatial_code":
                needed_codes.setdefault(key[:-5], set()).add(value)
    reference_names = {}
    for level, frame in (spatial_references or {}).items():
        wanted = needed_codes.get(level)
        if not wanted or frame is None or not {"code", "nom"}.issubset(frame.columns):
            continue
        matched = frame.loc[frame["code"].isin(wanted), ["code", "nom"]]
        reference_names[level] = dict(zip(matched["code"].astype(str), matched["nom"].astype(str)))
    for row in spatial_rows:
        row["spatial_name"] = reference_names.get(row["spatial_level"], {}).get(row["spatial_code"], row["spatial_code"])
        for key, value in list(row.items()):
            if key.endswith("_code") and key != "spatial_code":
                level = key[:-5]
                row[f"{level}_name"] = reference_names.get(level, {}).get(value, value)
    # Candidate themes are first-class members of the thematic dimension. A
    # derived indicator can therefore bridge to themes from several candidates.
    known_themes = {
        (row["state_no"], str(row["theme_name"]).casefold()) for row in theme_rows
    }
    for selection in selections:
        applicable_states = set(selection.get("applicable_states") or [])
        for state_no, state in enumerate(states, 1):
            if applicable_states and state.get("stateID") not in applicable_states:
                continue
            for theme in selection.get("candidate_themes") or []:
                name = _theme_name(theme)
                identity = (state_no, name.casefold())
                if not name or identity in known_themes:
                    continue
                known_themes.add(identity)
                theme_rows.append({
                    "thematic_key": len(theme_rows) + 1,
                    "state_no": state_no,
                    "theme_name": name,
                    "theme_description": "",
                    "theme_source": "candidate_metadata",
                })
    tables = {
        "dim_spatial": pd.DataFrame(spatial_rows),
        "dim_temporal": pd.DataFrame(temporal_rows),
        "dim_thematic": pd.DataFrame(theme_rows),
    }
    bridge_rows = []
    for index, selection in enumerate(selections, 1):
        frame = selection["data"].copy()
        columns = list(dict.fromkeys(selection.get("dimension_columns", []) + selection.get("selected_columns", [])))
        if columns:
            frame = frame[[column for column in columns if column in frame.columns]]
        frame.insert(0, "candidate_id", selection.get("candidate_id"))
        tables[f"fact_{index}_{_safe(selection.get('candidate_id', 'candidate'))}"] = frame
        candidate_id = selection.get("candidate_id")
        applicable_states = set(selection.get("applicable_states") or [])
        for state_no, state in enumerate(states, 1):
            if "applicable_states" in selection and state.get("stateID") not in applicable_states:
                continue
            spatial_keys = [r["spatial_key"] for r in spatial_rows
                            if r["state_no"] == state_no and r["dimension_role"] == "scope"] or [None]
            temporal_keys = [r["temporal_key"] for r in temporal_rows if r["state_no"] == state_no] or [None]
            candidate_theme_names = {
                _theme_name(theme).casefold()
                for theme in selection.get("candidate_themes") or []
                if _theme_name(theme)
            }
            thematic_keys = [
                r["thematic_key"] for r in theme_rows
                if r["state_no"] == state_no
                and (not candidate_theme_names
                     or str(r["theme_name"]).casefold() in candidate_theme_names)
            ] or [None]
            for spatial_key in spatial_keys:
                for temporal_key in temporal_keys:
                    for thematic_key in thematic_keys:
                        bridge_rows.append({"candidate_id": candidate_id, "state_no": state_no,
                                            "spatial_key": spatial_key, "temporal_key": temporal_key,
                                            "thematic_key": thematic_key})
    tables["bridge_candidate_state"] = pd.DataFrame(bridge_rows)

    return tables


def _upsert_catalog(client, entry: Dict[str, Any]) -> None:
    try:
        raw = client.get_object(Bucket=BUCKET, Key=CATALOG_KEY)["Body"].read()
        catalog = json.loads(raw.decode("utf-8"))
    except Exception:
        catalog = {}
    analytical = catalog.setdefault("analytical", {})
    trajectories = analytical.setdefault("trajectories", [])
    trajectories[:] = [item for item in trajectories if item.get("trajID") != entry["trajID"]]
    trajectories.append(entry)
    analytical["trajectoryCount"] = len(trajectories)
    analytical["generatedAt"] = datetime.now(timezone.utc).isoformat()
    _put(client, CATALOG_KEY, json.dumps(catalog, ensure_ascii=False, indent=2).encode(), "application/json")


def _unique_dicts(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Deduplicate JSON-like scope records while preserving state order."""
    result, seen = [], set()
    for item in items:
        key = json.dumps(item, ensure_ascii=False, sort_keys=True, default=str)
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


def _normalise_trajectory_metadata(trajectory: Dict[str, Any]) -> Dict[str, Any]:
    """Store shared entities once and let each state reference their IDs."""
    traj_id = str(trajectory["trajID"])
    states, indicators, attributes = [], [], []
    indicator_ids: Dict[str, str] = {}
    attribute_ids: Dict[str, str] = {}

    def entity_id(
        entity: Dict[str, Any], prefix: str, id_field: str,
        registry: Dict[str, str], target: List[Dict[str, Any]],
    ) -> str:
        identity = json.dumps(entity, ensure_ascii=False, sort_keys=True, default=str)
        if identity not in registry:
            identifier = f"{traj_id}-{prefix}{len(registry) + 1}"
            registry[identity] = identifier
            target.append({**entity, id_field: identifier})
        return registry[identity]

    for state in trajectory.get("states", []):
        state_id = state["stateID"]
        state_indicator_ids, state_attribute_ids = [], []
        for indicator in state.get("indicators") or []:
            indicator_id = entity_id(
                indicator, "I", "indicatorID", indicator_ids, indicators
            )
            if indicator_id not in state_indicator_ids:
                state_indicator_ids.append(indicator_id)
        for attribute in state.get("attributes") or []:
            attribute_id = entity_id(
                attribute, "A", "attributeID", attribute_ids, attributes
            )
            if attribute_id not in state_attribute_ids:
                state_attribute_ids.append(attribute_id)
        states.append({
            "stateID": state_id,
            "stateScope": state["stateScope"],
            "indicatorIds": state_indicator_ids,
            "attributeIds": state_attribute_ids,
        })

    result = {
        key: value for key, value in trajectory.items()
        if key not in {"states", "derivedIndicators", "indicators", "attributes",
                       "stateIndicatorAssociations", "stateAttributeAssociations"}
    }
    result.update({
        "metadataSchemaVersion": "3.0",
        "relationshipModel": "state_entity_id_references",
        "states": states,
        "indicators": indicators,
        "attributes": attributes,
    })
    return result


def _candidate_selection_metadata(selection: Dict[str, Any]) -> Dict[str, Any]:
    """Keep provenance and user choices, excluding runtime lookup structures."""
    return {
        "candidateId": selection.get("candidate_id"),
        "candidateName": selection.get("candidate_name"),
        "formulaTableName": selection.get("formula_table_name"),
        "formulaTableAliases": selection.get("formula_table_aliases") or [],
        "attributePropertyMap": selection.get("attribute_property_map") or {},
        "dimensionColumns": selection.get("dimension_columns") or [],
        "spatialParentMaps": selection.get("spatial_parent_maps") or {},
        "selectedColumns": selection.get("selected_columns") or [],
        "selectedIndicators": selection.get("selected_indicators") or [],
        "indicatorAggregationMap": selection.get("indicator_aggregation_map") or {},
        "selectedComplementaryInformation": (
            selection.get("selected_complementary_information") or []
        ),
        "spatialGranularity": selection.get("spatial_granularity"),
        "temporalGranularity": selection.get("temporal_granularity"),
        "thematicScope": [
            _theme_name(theme) for theme in selection.get("candidate_themes") or []
            if _theme_name(theme)
        ],
        "applicableStateIds": selection.get("applicable_states") or [],
    }


def _trajectory_catalog_scopes(trajectory: Dict[str, Any]) -> Dict[str, Any]:
    """Build the three catalog scopes from ordered trajectory states."""
    spatial_scopes, temporal_scopes, themes = [], [], []
    for state in trajectory.get("states", []):
        scope = state.get("stateScope") or {}
        spatial = scope.get("spatialScope") or {}
        # Geometry remains in trajectory metadata; the catalog keeps a compact
        # searchable spatial scope equivalent to raw-dataset catalog entries.
        spatial_scopes.append({
            "spatialScopeLevel": spatial.get("spatialScopeLevel"),
            "spatialValue": spatial.get("spatialValue") or [],
        })
        temporal_scopes.append(scope.get("temporalScope") or {})
        themes.extend(scope.get("themes") or [])
    return {
        "spatialScope": _unique_dicts(spatial_scopes),
        "temporalScope": _unique_dicts(temporal_scopes),
        "themes": _unique_dicts(themes),
        "thematicScope": _unique_dicts(themes),
    }


def store_trajectory(trajectory: Dict[str, Any], selections: List[Dict[str, Any]], s3_client,
                     spatial_references: Dict[str, pd.DataFrame] | None = None) -> Dict[str, Any]:
    """Persist dimensions/facts, trajectory metadata and unified catalog entry."""
    total_t0 = time.perf_counter()
    execution_start = datetime.now(timezone.utc)
    steps: Dict[str, Any] = {}
    if not selections:
        raise ValueError("At least one candidate indicator or complementary field must be selected.")
    if not re.fullmatch(r"TRAJ\d+", str(trajectory.get("trajID") or "")):
        raise ValueError("Trajectory ID must use the TRAJ<number> format.")
    expected_state_ids = [f"{trajectory['trajID']}-S{index}" for index in range(1, len(trajectory.get("states", [])) + 1)]
    actual_state_ids = [state.get("stateID") for state in trajectory.get("states", [])]
    if actual_state_ids != expected_state_ids:
        raise ValueError(f"State IDs must preserve trajectory order: {expected_state_ids}")
    traj_id = _safe(trajectory["trajID"])
    base = f"{ANALYTICAL_PREFIX}/{traj_id}"
    step_t0 = time.perf_counter()
    tables = build_galaxy_tables(trajectory, selections, spatial_references)
    steps["build_galaxy_tables_sec"] = time.perf_counter() - step_t0
    objects, checksums = {}, {}
    object_metrics = {}
    for name, frame in tables.items():
        step_t0 = time.perf_counter()
        payload = _parquet_bytes(frame)
        serialize_sec = time.perf_counter() - step_t0
        key = f"{base}/{name}.parquet"
        step_t0 = time.perf_counter()
        _put(s3_client, key, payload, "application/vnd.apache.parquet")
        upload_sec = time.perf_counter() - step_t0
        objects[name] = key
        checksums[name] = hashlib.sha256(payload).hexdigest()
        object_metrics[name] = {
            "path": key,
            "rowCount": int(len(frame)),
            "colCount": int(len(frame.columns)),
            "sizeBytes": len(payload),
            "serializeSec": serialize_sec,
            "uploadSec": upload_sec,
        }
    steps["serialize_analytical_objects_sec"] = sum(
        item["serializeSec"] for item in object_metrics.values()
    )
    steps["upload_analytical_objects_sec"] = sum(
        item["uploadSec"] for item in object_metrics.values()
    )
    now = datetime.now(timezone.utc).isoformat()
    metadata_key = f"{GOVERNANCE_PREFIX}/{traj_id}.metadata.json"
    performance_key = f"{PERFORMANCE_PREFIX}/{traj_id}.perf.json"
    scopes = _trajectory_catalog_scopes(trajectory)
    normalised_trajectory = _normalise_trajectory_metadata(trajectory)
    calculated = []
    for indicator in normalised_trajectory["indicators"]:
        if not indicator.get("derived"):
            continue
        aggregate_fields = re.findall(
            r"\b(?:sum|average|avg|min|max|count)\s*\(\s*([A-Za-z_][A-Za-z0-9_-]*)\s*\[([^\]]+)\]",
            indicator["formula"], re.I,
        )
        source_ids = []
        for table, field in aggregate_fields:
            matching = [source["indicatorID"] for source in normalised_trajectory["indicators"]
                        if not source.get("derived") and source.get("name") == field
                        and any(selection.get("candidate_id") == source.get("sourceCandidateId")
                                and table.casefold() in {alias.casefold() for alias in
                                (selection.get("formula_table_aliases") or [selection["formula_table_name"]])}
                                for selection in selections)]
            if not matching:
                raise ValueError(f"Calculated indicator requires an existing source indicator for {table}[{field}]")
            source_ids.extend(matching)
        definition = create_definition(trajectory["trajID"], indicator["name"], indicator["formula"],
                                       selections, HIER, source_indicator_ids=source_ids,
                                       description=indicator.get("description", ""), creation_source="window2",
                                       indicator_id=indicator["indicatorID"], thematic_scope=indicator.get("thematicScope"),
                                       lineage=indicator.get("lineage"),
                                       applicable_state_ids=[state["stateID"] for state in normalised_trajectory["states"]
                                                             if indicator["indicatorID"] in state["indicatorIds"]])
        indicator.update(definition)
        calculated.append(definition)
    normalised_trajectory["calculatedIndicators"] = calculated
    step_t0 = time.perf_counter()
    metadata = {
        **normalised_trajectory,
        **scopes,
        "status": "analytical",
        "creationTime": now,
        "storageModel": "galaxy_schema",
        "analyticalObjects": objects,
        "checksums": checksums,
        "candidateSelections": [
            _candidate_selection_metadata(selection) for selection in selections
        ],
        "metadataPath": metadata_key,
        "performancePath": performance_key,
    }
    metadata_payload = json.dumps(metadata, ensure_ascii=False, indent=2).encode()
    steps["build_metadata_sec"] = time.perf_counter() - step_t0
    step_t0 = time.perf_counter()
    _put(s3_client, metadata_key, metadata_payload, "application/json")
    steps["upload_metadata_sec"] = time.perf_counter() - step_t0
    entry = {"trajID": trajectory["trajID"], "type": trajectory["type"], "datasetZone": "analytical",
             "storageModel": "galaxy_schema", "metadataPath": metadata_key,
             "performancePath": performance_key, "perfPath": performance_key,
             "analyticalObjects": objects, "generatedAt": now,
             "calculatedIndicatorIds": [definition["indicatorID"] for definition in calculated], **scopes}
    step_t0 = time.perf_counter()
    _upsert_catalog(s3_client, entry)
    steps["update_catalog_sec"] = time.perf_counter() - step_t0
    performance = {
        "recordType": "trajectory_construction_performance",
        "trajID": trajectory["trajID"],
        "executionStatus": "success",
        "executionStartTime": execution_start.isoformat(),
        "executionEndTime": datetime.now(timezone.utc).isoformat(),
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "metadataPath": metadata_key,
        "performancePath": performance_key,
        "analyticalObjectCount": len(objects),
        "candidateSelectionCount": len(selections),
        "stateCount": len(trajectory.get("states", [])),
        "objects": object_metrics,
        "steps": steps,
        "total_before_performance_upload_sec": time.perf_counter() - total_t0,
    }
    step_t0 = time.perf_counter()
    _put(
        s3_client,
        performance_key,
        json.dumps(performance, ensure_ascii=False, indent=2).encode(),
        "application/json",
    )
    steps["upload_performance_sec"] = time.perf_counter() - step_t0
    return metadata
