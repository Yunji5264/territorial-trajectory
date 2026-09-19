"""Metadata-driven candidate discovery for trajectory construction.

This module deliberately delegates filtering and prepare-zone persistence to
``metadata-usage/metadata_usage.py`` so the interactive workflow and
the research notebook use exactly the same matching rules.
"""
from __future__ import annotations

import importlib.util
import inspect
import json
import re
import sys
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional

from reference import (
    CATALOG_PATH,
    GOV_PREPARE_ASSOCIATION_DIR,
    GOV_PREPARE_CANDIDATE_METADATA_DIR,
    GOV_PREPARE_PERF_DIR,
    GOV_PREPARE_REQUIREMENT_DIR,
    GOV_RAW_METADATA_DIR,
    LAKE_BUCKET,
    PREPARE_CANDIDATE_DIR,
    RAW_DIR,
    THEME_FOLDER_STRUCTURE,
    metadata_usage_module_candidates,
    minio_key,
)


@lru_cache(maxsize=1)
def _load_metadata_usage():
    # The first path is the canonical JupyterHub deployment location. The
    # repository-relative fallback only supports local development checkouts.
    candidates = metadata_usage_module_candidates()
    path = next((candidate for candidate in candidates if candidate.is_file()), None)
    if path is None:
        attempted = "\n - ".join(str(candidate) for candidate in candidates)
        raise ImportError(f"Cannot find metadata_usage.py. Attempted:\n - {attempted}")
    spec = importlib.util.spec_from_file_location("trajectory_metadata_usage", path)
    if spec is None or spec.loader is None:
        raise ImportError(f"Cannot load metadata usage module from {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def scope_to_requirement(scope: Dict[str, Any], requirement_id: str = "trajectory") -> Dict[str, Dict[str, Any]]:
    """Convert a trajectory Scope dictionary into metadata_usage NEEDS format."""
    spatial = scope.get("spatialScope", {})
    temporal = scope.get("temporalScope", {})
    themes = scope.get("themes", [])
    theme_names = [
        item.get("themeName", "") if isinstance(item, dict) else str(item)
        for item in themes
    ]
    periods = [
        (str(period.get("startTime", "")), str(period.get("endTime", "")))
        for period in temporal.get("timePeriods", [])
    ]
    return {
        requirement_id: {
            "description": f"Candidate data for trajectory {requirement_id}",
            "themes": [name for name in theme_names if name],
            "theme_mode": "any",
            "spatial": {
                "level": spatial.get("spatialScopeLevel"),
                "values": spatial.get("spatialValue", []),
            },
            "temporal": {
                "level": temporal.get("temporalScopeLevel"),
                "periods": periods,
                "interval": temporal.get("timeInterval") or {
                    "unit": temporal.get("temporalScopeLevel"),
                    "value": 1,
                },
            },
        }
    }


def _matching_theme_names(themes: List[Dict[str, Any]]) -> List[str]:
    """Expand reduced parent themes only for metadata matching."""
    names = []

    def locate(tree, name):
        for label, children in tree.items():
            if label == name:
                return children
            found = locate(children, name)
            if found is not None:
                return found
        return None

    def descendants(tree):
        for label, children in tree.items():
            names.append(label)
            descendants(children)

    for theme in themes:
        name = theme.get("themeName") if isinstance(theme, dict) else str(theme)
        if name:
            names.append(name)
            branch = locate(THEME_FOLDER_STRUCTURE, name)
            if branch is not None:
                descendants(branch)
    return list(dict.fromkeys(names))


def _matching_needs(scope: Dict[str, Any], requirement_id: str) -> Dict[str, Dict[str, Any]]:
    """Translate mixed-level coverage into matching branches without broadening it."""
    spatial = scope.get("spatialScope") or {}
    temporal = scope.get("temporalScope") or {}
    members = spatial.get("spatialMembers") or [
        {"spatialScopeLevel": spatial.get("spatialScopeLevel"), "spatialValue": value}
        for value in spatial.get("spatialValue") or []
    ]
    periods = temporal.get("temporalMembers") or [
        {**period, "temporalScopeLevel": temporal.get("temporalScopeLevel")}
        for period in temporal.get("timePeriods") or []
    ]
    spatial_groups, temporal_groups = {}, {}
    for member in members:
        spatial_groups.setdefault(member["spatialScopeLevel"], []).append(member["spatialValue"])
    for period in periods:
        temporal_groups.setdefault(period["temporalScopeLevel"], []).append(
            {"startTime": period["startTime"], "endTime": period["endTime"]}
        )
    branch_count = len(spatial_groups) * len(temporal_groups)
    needs = {}
    for spatial_level, values in spatial_groups.items():
        for temporal_level, grouped_periods in temporal_groups.items():
            branch_id = (requirement_id if branch_count == 1
                         else f"{requirement_id}_B{len(needs) + 1}")
            branch_scope = {
                "spatialScope": {"spatialScopeLevel": spatial_level, "spatialValue": values},
                "temporalScope": {"temporalScopeLevel": temporal_level,
                                  "timePeriods": grouped_periods,
                                  "timeInterval": temporal.get("timeInterval")},
                "themes": scope.get("themes") or [],
            }
            need = scope_to_requirement(branch_scope, branch_id)[branch_id]
            need["themes"] = _matching_theme_names(branch_scope["themes"])
            needs[branch_id] = need
    return needs


def next_trajectory_id(catalog: Dict[str, Any]) -> str:
    """Allocate from trajectories that already exist in the analytical catalog.

    Prepare candidates and unfinished requirements do not reserve trajectory
    numbers. An empty analytical trajectory list therefore starts at TRAJ1.
    """
    return trajectory_id_allocation(catalog)["allocated_id"]


def trajectory_id_allocation(catalog: Dict[str, Any]) -> Dict[str, Any]:
    """Return the evidence and result used by automatic trajectory numbering."""
    analytical = (catalog or {}).get("analytical") or {}
    trajectories = analytical.get("trajectories") or []
    identifiers = [
        item.get("trajID")
        for item in trajectories
        if isinstance(item, dict) and isinstance(item.get("trajID"), str)
    ]
    numbers = []
    for identifier in identifiers:
        match = re.fullmatch(r"TRAJ(\d+)", identifier.strip(), flags=re.IGNORECASE)
        if match:
            numbers.append(int(match.group(1)))
    return {
        "existing_trajectory_ids": identifiers,
        "valid_existing_numbers": numbers,
        "allocated_id": f"TRAJ{max(numbers, default=0) + 1}",
    }


def _subset_row_count(subset: Dict[str, Any]) -> int:
    """Read row count across metadata_usage versions, falling back to DataFrame."""
    for key in ("rows_after_filtering", "rowsAfterFiltering", "rowCount", "rows"):
        value = subset.get(key)
        if value is not None:
            try:
                return int(value)
            except (TypeError, ValueError):
                pass
    data = subset.get("data")
    try:
        return len(data)
    except TypeError:
        return 0


def _install_path_resolution_compat(usage, bucket_name: str) -> None:
    """Fix path lookup for deployed metadata_usage versions that search by title."""
    def metadata_path_for_dataset(dataset, s3_client, metadata_dir=None, bucket_name=bucket_name):
        explicit = usage.clean_minio_object_key(dataset.get("metadataPath"), bucket_name)
        if explicit and usage.minio_object_exists(s3_client, explicit, bucket_name):
            return explicit
        directory = metadata_dir or minio_key(GOV_RAW_METADATA_DIR)
        filename = Path(explicit).name if explicit else f"{dataset.get('fileName', '')}.metadata.json"
        candidate = usage.s3_join(directory, filename) if filename else None
        return candidate if candidate and usage.minio_object_exists(s3_client, candidate, bucket_name) else None

    def raw_path_for_dataset(dataset, s3_client, raw_dir=None, bucket_name=bucket_name):
        for field in ("rawzonePath", "inputObjectKey"):
            explicit = usage.clean_minio_object_key(dataset.get(field), bucket_name)
            if explicit and usage.minio_object_exists(s3_client, explicit, bucket_name):
                return explicit
        directory = raw_dir or minio_key(RAW_DIR)
        filename = dataset.get("fileName")
        if filename:
            return usage.find_object_by_filename(s3_client, directory, filename, bucket_name)
        return None

    usage.metadata_path_for_dataset = metadata_path_for_dataset
    usage.raw_path_for_dataset = raw_path_for_dataset


def find_candidates(
    scope: Dict[str, Any],
    s3_client=None,
    requirement_id: str = "trajectory",
    nrows: Optional[int] = None,
    persist: bool = True,
    bucket_name: str = LAKE_BUCKET,
    state_scopes: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Filter raw metadata, extract matching rows and persist candidates.

    Candidate data is stored directly below ``.../prepare``. Candidate,
    requirement, and association metadata are stored only in governance; the
    unified catalog contains lightweight lookup records.
    """
    usage = _load_metadata_usage()
    client = s3_client or usage.connect_minio()
    _install_path_resolution_compat(usage, bucket_name)
    catalog_key = minio_key(CATALOG_PATH)
    # Deployed metadata_usage versions call this argument either ``bucket`` or
    # ``bucket_name``. Select the supported spelling at runtime.
    load_catalog_parameters = inspect.signature(usage.load_catalog).parameters
    catalog_kwargs = {"path": catalog_key}
    if "bucket_name" in load_catalog_parameters:
        catalog_kwargs["bucket_name"] = bucket_name
    elif "bucket" in load_catalog_parameters:
        catalog_kwargs["bucket"] = bucket_name
    catalog = usage.load_catalog(client, **catalog_kwargs)
    id_allocation = trajectory_id_allocation(catalog)
    resolved_trajectory_id = (
        id_allocation["allocated_id"]
        if not requirement_id or str(requirement_id).strip().upper() == "AUTO"
        else str(requirement_id).strip().upper()
    )
    if not re.fullmatch(r"TRAJ\d+", resolved_trajectory_id):
        raise ValueError("Trajectory ID must use the TRAJ<number> format.")
    resolved_requirement_id = f"REQ_{resolved_trajectory_id}"
    needs = _matching_needs(scope, resolved_requirement_id)
    datasets = catalog.get("datasets") or catalog.get("raw", {}).get("datasets", [])
    ref_bytes = usage.load_ref_spatial_complet(client)
    step1, filtering_counts, step1_elapsed = usage.run_step1_filtering(datasets, needs, ref_bytes)
    subsets, extraction_logs, extraction_frame, timing, step2_elapsed = usage.run_step2_extraction(
        step1, needs, client, ref_bytes, nrows=nrows
    )
    positive = [item for item in subsets if _subset_row_count(item) > 0]
    diagnostics = {
        "requirement": scope,
        "matching_branches": needs,
        "step1_counts": filtering_counts.to_dict(orient="records") if hasattr(filtering_counts, "to_dict") else [],
        "step2_subset_count": len(subsets),
        "step2_positive_subset_count": len(positive),
        "step2_exceptions": [
            log for log in extraction_logs
            if str(log.get("status", "")).lower() not in {"ok", "success"}
        ],
        "step2_empty_subsets": [
            {"title": item.get("title"), "dataset_id": item.get("dataset_id"),
             "rows": _subset_row_count(item), "spatial_column": item.get("spatial_column"),
             "temporal_column": item.get("temporal_column")}
            for item in subsets if _subset_row_count(item) == 0
        ],
    }
    manifests, manifest_frame = [], None
    if persist and positive:
        export_kwargs = {
            "progressive_results_ref_spatial": step1,
            "bucket_name": bucket_name,
            "dataset_dir": minio_key(PREPARE_CANDIDATE_DIR),
            "metadata_dir": minio_key(GOV_PREPARE_CANDIDATE_METADATA_DIR),
            "perf_dir": minio_key(GOV_PREPARE_PERF_DIR),
            "catalog_key": catalog_key,
        }
        export_parameters = inspect.signature(
            usage.export_step2_candidate_subsets_to_prepare
        ).parameters
        export_kwargs = {
            key: value for key, value in export_kwargs.items()
            if key in export_parameters
        }
        manifests, manifest_frame = usage.export_step2_candidate_subsets_to_prepare(
            positive, needs, client,
            **export_kwargs,
        )
    requirement_record = None
    associations = []
    final_catalog = catalog
    if persist:
        now = datetime.now(timezone.utc).isoformat()
        requirement_metadata_key = minio_key(
            GOV_PREPARE_REQUIREMENT_DIR
            / f"{resolved_requirement_id}.metadata.json"
        )
        association_metadata_key = minio_key(
            GOV_PREPARE_ASSOCIATION_DIR
            / f"{resolved_requirement_id}.associations.metadata.json"
        )
        ordered_scopes = state_scopes or [scope]
        requirement_record = {
            "recordType": "trajectory_requirement",
            "requirementId": resolved_requirement_id,
            "trajectoryId": resolved_trajectory_id,
            "description": f"State scope collection for {resolved_trajectory_id}",
            "stateScopes": [
                {"stateId": f"{resolved_trajectory_id}-S{index}", "scope": state_scope}
                for index, state_scope in enumerate(ordered_scopes, 1)
            ],
            "overallScope": scope,
            "stateCount": len(ordered_scopes),
            "metadataPath": requirement_metadata_key,
            "associationMetadataPath": association_metadata_key,
            "generatedAt": now,
        }
        candidate_ids = list(dict.fromkeys(
            item.get("candidateId") for item in manifests if item.get("candidateId")
        ))
        associations = [
            {
                "associationId": f"{resolved_requirement_id}::{candidate_id}",
                "requirementId": resolved_requirement_id,
                "trajectoryId": resolved_trajectory_id,
                "candidateId": candidate_id,
                "relationType": "candidate_satisfies_requirement",
                "metadataPath": association_metadata_key,
                "generatedAt": now,
            }
            for candidate_id in candidate_ids
        ]
        requirement_bytes = json.dumps(
            requirement_record, ensure_ascii=False, indent=2
        ).encode("utf-8")
        association_record = {
            "recordType": "candidate_requirement_associations",
            "requirementId": resolved_requirement_id,
            "associations": associations,
            "metadataPath": association_metadata_key,
            "generatedAt": now,
        }
        association_bytes = json.dumps(
            association_record, ensure_ascii=False, indent=2
        ).encode("utf-8")
        for key, body in (
            (requirement_metadata_key, requirement_bytes),
            (association_metadata_key, association_bytes),
        ):
            client.put_object(
                Bucket=bucket_name, Key=key, Body=body,
                ContentType="application/json; charset=utf-8",
            )
        latest_catalog = json.loads(
            client.get_object(Bucket=bucket_name, Key=catalog_key)["Body"].read().decode("utf-8")
        )
        prepare_catalog = latest_catalog.setdefault("prepare", {})
        requirements = prepare_catalog.setdefault("requirements", [])
        requirements[:] = [
            item for item in requirements
            if item.get("requirementId") != resolved_requirement_id
        ]
        requirements.append({
            "requirementId": resolved_requirement_id,
            "trajectoryId": resolved_trajectory_id,
            "metadataPath": requirement_metadata_key,
            "stateCount": len(ordered_scopes),
            "status": "completed",
            "generatedAt": now,
        })
        relations = prepare_catalog.setdefault("candidateRequirementAssociations", [])
        relations[:] = [
            item for item in relations
            if item.get("requirementId") != resolved_requirement_id
        ]
        relations.extend(
            {
                "associationId": item["associationId"],
                "requirementId": item["requirementId"],
                "trajectoryId": item["trajectoryId"],
                "candidateId": item["candidateId"],
                "relationType": item["relationType"],
                "metadataPath": association_metadata_key,
            }
            for item in associations
        )
        prepare_catalog["requirementCount"] = len(requirements)
        prepare_catalog["candidateRequirementAssociationCount"] = len(relations)
        prepare_catalog["generatedAt"] = now
        client.put_object(
            Bucket=bucket_name, Key=catalog_key,
            Body=json.dumps(latest_catalog, ensure_ascii=False, indent=2).encode("utf-8"),
            ContentType="application/json; charset=utf-8",
        )
        final_catalog = latest_catalog
    return {
        "s3": client,
        "needs": needs,
        "trajectory_id": resolved_trajectory_id,
        "requirement_id": resolved_requirement_id,
        "requirement": requirement_record,
        "candidate_requirement_associations": associations,
        "trajectory_id_allocation": {
            **id_allocation,
            "bucket": bucket_name,
            "catalog_key": catalog_key,
            "metadata_usage_module": str(getattr(usage, "__file__", "")),
        },
        "catalog": final_catalog,
        "datasets": datasets,
        "ref_spatial_complet_bytes": ref_bytes,
        "progressive_results_ref_spatial": step1,
        "filtering_counts_ref_spatial": filtering_counts,
        "extracted_subsets": subsets,
        "extracted_subsets_positive": positive,
        "extraction_logs": extraction_logs,
        "df_extraction_logs": extraction_frame,
        "candidate_diagnostics": diagnostics,
        "timing_by_need": timing,
        "timing": {"step1_filtering": step1_elapsed, "step2_extraction": step2_elapsed},
        "prepare_candidate_subset_manifest": manifests,
        "df_prepare_candidate_subset_manifest": manifest_frame,
    }
