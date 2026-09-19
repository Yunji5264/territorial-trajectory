import os
import json
import inspect
import hashlib
import io
import time
from pathlib import Path
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor, as_completed
from collections.abc import Generator, Iterable
from typing import Any, Dict, List, Optional, Tuple

from uml_class import Dataset
from metadata_selector import construct_dataset
from reference import (
    DATA_DIR,
    METADATA_DIR,
    CATALOG_PATH,
    PERF_DIR,
    DEFAULT_EXTS,
    LAKE_BUCKET,
    s3,
    minio_key,
    object_exists as ref_object_exists,
)
from general_function import (
    copy_input_object_to_rawzone,
    uncompressed_zip_size,
)

DATASET_ID_VERSION = 2


# ----------------------------- Small utilities -----------------------------

def make_json_safe(obj):
    """
    Recursively convert sets and other non-serialisable types to JSON-safe ones.
    """
    if isinstance(obj, dict):
        return {k: make_json_safe(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [make_json_safe(v) for v in obj]
    elif isinstance(obj, set):
        return sorted(make_json_safe(v) for v in obj)
    else:
        return obj


def read_json_object(path_obj) -> Any:
    """
    Read one JSON object from MinIO and return the parsed Python object.
    """
    obj = s3.get_object(Bucket=LAKE_BUCKET, Key=minio_key(path_obj))
    return json.loads(obj["Body"].read().decode("utf-8"))


def write_json_object(path_obj, payload: Any, indent: Optional[int] = 2) -> None:
    """
    Write one JSON object to MinIO.
    """
    body = json.dumps(
        make_json_safe(payload),
        ensure_ascii=False,
        indent=indent
    ).encode("utf-8")

    s3.put_object(
        Bucket=LAKE_BUCKET,
        Key=minio_key(path_obj),
        Body=body,
        ContentType="application/json"
    )


def get_object_head(path_obj) -> Optional[dict]:
    """
    Return MinIO object metadata if the object exists, else None.
    """
    try:
        return s3.head_object(Bucket=LAKE_BUCKET, Key=minio_key(path_obj))
    except Exception:
        return None


def file_checksum(path: str, algo: str = "sha256", chunk_size: int = 1 << 20) -> str:
    """
    Compute a reproducible checksum for a MinIO object.

    The input `path` is a MinIO object key such as:
    'input_data/fr-esr-parcoursup_2021.csv'
    """
    h = hashlib.new(algo)
    obj = s3.get_object(Bucket=LAKE_BUCKET, Key=minio_key(path))

    stream = obj["Body"]
    while True:
        chunk = stream.read(chunk_size)
        if not chunk:
            break
        h.update(chunk)

    return h.hexdigest()


def dataset_id_from_path(path: str) -> str:
    """
    Derive a stable dataset ID from the MinIO object key.

    Since input files are stored in MinIO, we should not use os.path.abspath().
    """
    return hashlib.sha1(minio_key(path).encode("utf-8")).hexdigest()[:16]


def iter_data_files(root, allow_exts=None):
    """
    Yield MinIO object keys under the given prefix filtered by extensions.

    Example input root:
        DATA_DIR = Path("input_data")

    Example yielded key:
        input_data/fr-esr-parcoursup_2021.csv
    """

    def _is_sidecar_metadata_file(filename: str) -> bool:
        lower = filename.lower()
        return (
            lower.endswith("_metadata.csv")
            or lower.endswith("_metadata.tsv")
            or lower.endswith(".metadata.csv")
            or lower.endswith(".metadata.tsv")
        )

    allow = {e.lower() for e in (allow_exts or DEFAULT_EXTS)}
    prefix = minio_key(root).rstrip("/") + "/"

    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=LAKE_BUCKET, Prefix=prefix):
        for obj in page.get("Contents", []):
            key = obj["Key"]

            # skip directory placeholders
            if key.endswith("/"):
                continue

            filename = key.split("/")[-1]
            if filename.startswith(".") or filename.endswith(".ini"):
                continue
            if _is_sidecar_metadata_file(filename):
                continue

            ext = "." + filename.split(".")[-1].lower() if "." in filename else ""
            if ext in allow:
                yield key


def _file_mtime_int(p: str) -> int:
    """
    Return object LastModified as integer epoch seconds.
    """
    head = get_object_head(p)
    if not head:
        return -1

    last_modified = head.get("LastModified")
    if last_modified is None:
        return -1

    try:
        return int(last_modified.timestamp())
    except Exception:
        return -1


def _file_size_int(p: str) -> int:
    """
    Return object ContentLength as integer bytes.
    """
    head = get_object_head(p)
    if not head:
        return -1

    try:
        return int(head.get("ContentLength", -1))
    except Exception:
        return -1


def _outputs_exist_for(p: str) -> bool:
    """
    Fallback existence check:
    both metadata and perf outputs must exist in MinIO for a file
    to count as processed.
    """
    meta_path, perf_path = _output_paths_for(p)
    return ref_object_exists(meta_path) and ref_object_exists(perf_path)


def _output_paths_for(p: str) -> Tuple[str, str]:
    """
    Return the metadata/performance output paths for input object `p`.
    """
    filename = p.split("/")[-1]
    meta_path = METADATA_DIR / f"{filename}.metadata.json"
    perf_path = PERF_DIR / f"{filename}.perf.json"
    return str(meta_path), str(perf_path)


def _rawzone_object_exists(entry: Dict[str, Any]) -> bool:
    """
    Check whether the target raw-zone object exists according to the catalog entry.
    """
    rawzone_path = entry.get("rawzonePath")
    if not rawzone_path:
        return False

    try:
        return ref_object_exists(rawzone_path)
    except Exception:
        return False


def _catalog_entries_for_path(p: str, catalog: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Return raw catalog entries that refer to input object `p`.

    The ID match is the normal path. The inputObjectKey fallback makes migrated
    catalogs more tolerant of older ID-generation variants.
    """
    if not isinstance(catalog, dict):
        return []

    pid = dataset_id_from_path(p)
    p_key = minio_key(p)
    datasets = catalog.get("datasets", []) or catalog.get("raw", {}).get("datasets", []) or []

    matches = []
    for entry in datasets:
        if not isinstance(entry, dict):
            continue

        entry_key = entry.get("inputObjectKey")
        if entry.get("id") == pid or (entry_key and minio_key(entry_key) == p_key):
            matches.append(entry)

    return matches


def _entry_outputs_ready(entry: Dict[str, Any]) -> Tuple[bool, str]:
    """
    Check whether the metadata, performance, and raw-zone objects exist.
    """
    if str(entry.get("status", "")).lower() != "ok":
        return False, f"catalog status is {entry.get('status')!r}"

    if entry.get("idVersion") != DATASET_ID_VERSION:
        return False, "dataset ID was generated by an obsolete algorithm"

    meta_path = entry.get("metadataPath")
    perf_path = entry.get("perfPath")

    if not meta_path or not ref_object_exists(meta_path):
        return False, "metadata object is missing"

    if not perf_path or not ref_object_exists(perf_path):
        return False, "performance object is missing"

    if not entry.get("rawzoneCopied", False):
        return False, "rawzoneCopied is false"

    if not _rawzone_object_exists(entry):
        return False, "raw-zone object is missing"

    return True, "outputs are ready"


def _catalog_checksum_matches(p: str, entry: Dict[str, Any]) -> bool:
    """
    Return True when the current source object has the same checksum as catalog.
    """
    expected_checksum = entry.get("checksum")
    if not expected_checksum:
        return False

    expected_size = entry.get("fileSizeBytes")
    if expected_size is not None:
        try:
            if int(expected_size) != _file_size_int(p):
                return False
        except Exception:
            return False

    try:
        return file_checksum(p) == expected_checksum
    except Exception:
        return False


def _source_matches_when_mtime_changed(
    p: str,
    entry: Dict[str, Any],
    mtime_mismatch_policy: str,
) -> Tuple[bool, str]:
    """
    Decide whether an existing catalog entry can be reused after mtime changed.

    Policies:
    - mtime: strict old behavior; changed mtime means not reusable.
    - size: fast migration behavior; reuse when ContentLength matches catalog.
    - checksum: safest but slow; reads the whole object and compares SHA256.
    - trust_existing: fastest; reuse if catalog outputs are present.
    """
    policy = (mtime_mismatch_policy or "size").lower()

    if policy == "mtime":
        return False, "none"

    if policy == "trust_existing":
        return True, "trust_existing"

    if policy == "size":
        expected_size = entry.get("fileSizeBytes")
        if expected_size is None:
            return False, "none"
        try:
            return int(expected_size) == _file_size_int(p), "size"
        except Exception:
            return False, "none"

    if policy == "checksum":
        return _catalog_checksum_matches(p, entry), "checksum"

    raise ValueError(
        "mtime_mismatch_policy must be one of: "
        "mtime, size, checksum, trust_existing"
    )


def was_processed_successfully(
    p: str,
    catalog: Dict[str, Any],
    mtime_mismatch_policy: str = "size",
) -> bool:
    """
    Decide whether to skip processing for file `p`.

    A file is considered successfully processed only if:
    - matching catalog entry exists
    - status == "ok"
    - metadata object exists
    - perf object exists
    - raw-zone object exists
    - source mtime matches, or the configured mtime mismatch policy allows reuse
    """
    mtime = _file_mtime_int(p)

    try:
        for e in _catalog_entries_for_path(p, catalog):
            outputs_ready, _ = _entry_outputs_ready(e)
            if not outputs_ready:
                continue

            if int(e.get("sourceMtime", -2)) != mtime:
                reusable, _ = _source_matches_when_mtime_changed(
                    p,
                    e,
                    mtime_mismatch_policy,
                )
                if not reusable:
                    continue

            return True
    except Exception:
        pass

    return _outputs_exist_for(p)


def skip_decision_report(
    p: str,
    catalog: Dict[str, Any],
    mtime_mismatch_policy: str = "size",
) -> Dict[str, Any]:
    """
    Explain whether file `p` can be skipped and why.

    This diagnostic mirrors was_processed_successfully().
    """
    mtime = _file_mtime_int(p)
    size = _file_size_int(p)
    pid = dataset_id_from_path(p)
    report = {
        "inputObjectKey": p,
        "datasetId": pid,
        "processed": False,
        "reason": "not checked",
        "sourceMtimeCurrent": mtime,
        "sourceMtimeCatalog": None,
        "fileSizeCurrent": size,
        "fileSizeCatalog": None,
        "checksumCatalog": None,
        "checksumMatch": None,
        "sourceMatchMethod": None,
        "metadataPath": None,
        "perfPath": None,
        "rawzonePath": None,
        "catalogDatasetCount": len(catalog.get("datasets", [])) if isinstance(catalog, dict) else 0,
    }

    try:
        matches = _catalog_entries_for_path(p, catalog)
        if not matches:
            if _outputs_exist_for(p):
                report["processed"] = True
                report["reason"] = "metadata and performance outputs exist without matching catalog entry"
                return report

            report["reason"] = "no matching catalog entry and output fallback failed"
            return report

        for e in matches:

            report["sourceMtimeCatalog"] = e.get("sourceMtime")
            report["fileSizeCatalog"] = e.get("fileSizeBytes")
            report["checksumCatalog"] = e.get("checksum")
            report["metadataPath"] = e.get("metadataPath")
            report["perfPath"] = e.get("perfPath")
            report["rawzonePath"] = e.get("rawzonePath")

            outputs_ready, output_reason = _entry_outputs_ready(e)
            if not outputs_ready:
                report["reason"] = output_reason
                return report

            if int(e.get("sourceMtime", -2)) == mtime:
                report["processed"] = True
                report["sourceMatchMethod"] = "mtime"
                report["reason"] = "already processed and up-to-date"
                return report

            reusable, method = _source_matches_when_mtime_changed(
                p,
                e,
                mtime_mismatch_policy,
            )
            report["checksumMatch"] = reusable if method == "checksum" else None
            if reusable:
                report["processed"] = True
                report["sourceMatchMethod"] = method
                report["reason"] = f"already processed; source mtime changed but {method} policy allows reuse"
                return report

            report["sourceMatchMethod"] = "none"
            report["reason"] = f"source mtime changed and {mtime_mismatch_policy} policy did not allow reuse"
            return report
    except Exception as exc:
        report["reason"] = f"catalog check exception: {exc}"
        return report


def explain_skip_decisions(
    data_dir=DATA_DIR,
    limit: int = 20,
    allow_exts=None,
    mtime_mismatch_policy: str = "size",
) -> List[Dict[str, Any]]:
    """
    Return diagnostics for the first files under data_dir.

    Use this on the server to see exactly why files are or are not skipped.
    """
    catalog = load_catalog()
    paths = list(iter_data_files(data_dir, allow_exts=allow_exts or DEFAULT_EXTS))
    return [
        skip_decision_report(p, catalog, mtime_mismatch_policy=mtime_mismatch_policy)
        for p in paths[:limit]
    ]


def print_skip_diagnostics(
    paths: Iterable[str],
    catalog: Dict[str, Any],
    limit: int = 5,
    mtime_mismatch_policy: str = "size",
) -> None:
    """
    Print a small sample of skip decisions for server-side troubleshooting.
    """
    datasets = catalog.get("datasets", []) if isinstance(catalog, dict) else []
    print(f"[SKIP-DIAG] raw catalog entries loaded: {len(datasets)}")
    print(f"[SKIP-DIAG] mtime mismatch policy: {mtime_mismatch_policy}")

    for report in [
        skip_decision_report(p, catalog, mtime_mismatch_policy=mtime_mismatch_policy)
        for p in list(paths)[:limit]
    ]:
        print(
            "[SKIP-DIAG] "
            f"{report.get('inputObjectKey')} -> processed={report.get('processed')}; "
            f"reason={report.get('reason')}; "
            f"match={report.get('sourceMatchMethod')}; "
            f"mtime current/catalog={report.get('sourceMtimeCurrent')}/{report.get('sourceMtimeCatalog')}; "
            f"size current/catalog={report.get('fileSizeCurrent')}/{report.get('fileSizeCatalog')}; "
            f"checksumMatch={report.get('checksumMatch')}"
        )


# ------------------------- Catalog / entry construction -------------------------

def _extract_theme_names(meta_theme) -> Optional[List[str]]:
    """
    Normalize various theme shapes into a list of theme names.
    """
    if meta_theme is None:
        return None

    if inspect.isgenerator(meta_theme) or isinstance(meta_theme, Generator):
        meta_theme = list(meta_theme)

    names: List[str] = []
    seen = set()

    def _add_name(val):
        if not val:
            return
        name = str(val).strip()
        if name and name not in seen:
            names.append(name)
            seen.add(name)

    def _extract_from_dict(d: Dict[str, Any]):
        return d.get("themeName") or d.get("name") or d.get("title") or d.get("theme_name")

    if isinstance(meta_theme, dict):
        _add_name(_extract_from_dict(meta_theme))
        return names or None

    if isinstance(meta_theme, str):
        _add_name(meta_theme)
        return names or None

    if isinstance(meta_theme, Iterable) and not isinstance(meta_theme, (bytes, bytearray, str)):
        for it in meta_theme:
            if isinstance(it, dict):
                _add_name(_extract_from_dict(it))
            elif isinstance(it, str):
                _add_name(it)
            else:
                _add_name(getattr(it, "themeName", None))
        return names or None

    _add_name(getattr(meta_theme, "themeName", None))
    return names or None


def build_metadata_entry(data_path: str, ds: Dataset) -> Dict[str, Any]:
    """
    Build one catalog entry from the Dataset object.

    Here `data_path` is the MinIO input object key.
    """
    meta_dict = ds.to_dict()

    filename = data_path.split("/")[-1]
    meta_filename = f"{filename}.metadata.json"
    perf_filename = f"{filename}.perf.json"

    meta_path = str(METADATA_DIR / meta_filename)
    perf_path = str(PERF_DIR / perf_filename)

    unzipped_size = ds.uncompressedSizeBytes
    if (unzipped_size is None) and data_path.lower().endswith(".zip"):
        unzipped_size = uncompressed_zip_size(data_path)

    theme_names = _extract_theme_names(meta_dict.get("themes"))

    entry = {
        "id": ds.id or dataset_id_from_path(data_path),
        "idVersion": DATASET_ID_VERSION,
        "title": ds.title,
        "fileName": ds.fileName,
        "description": ds.description,

        # provenance
        "sourcePath": ds.sourceAddress,
        "sourceName": ds.sourceName,
        "sourceType": ds.sourceType,
        "ingestionStartTime": ds.ingestionStartTime,
        "ingestionEndTime": ds.ingestionEndTime,

        # storage / outputs
        "inputObjectKey": data_path,
        "rawzonePath": ds.rawzonePath,
        "rawzoneCopied": False,
        "sourceMtime": _file_mtime_int(data_path),
        "metadataPath": meta_path,
        "perfPath": perf_path,
        "status": "ok",

        # descriptors
        "fileType": ds.fileType,
        "dataFormat": ds.dataFormat,
        "updateFrequency": ds.updateFrequency,
        "themes": theme_names,
        "spatialGranularity": ds.spatialGranularity,
        "temporalGranularity": ds.temporalGranularity,
        "spatialScope": meta_dict.get("spatialScope"),
        "temporalScope": meta_dict.get("temporalScope"),

        # file metrics
        "fileSizeBytes": ds.fileSizeBytes,
        "fileSizeHuman": ds.fileSizeHuman,
        "nRows": ds.nRows,
        "nCols": ds.nCols,
        "nRecords": ds.nRecords,
        "nFeatures": ds.nFeatures,
        "uncompressedSizeBytes": unzipped_size,

        # system info
        "checksum": file_checksum(data_path),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "version": 1,
    }
    return entry


def build_perf_entry(data_path: str, timings: Dict[str, float], ds: Dataset) -> Dict[str, Any]:
    """
    Build one perf log entry.
    """
    return {
        "datasetId": ds.id or dataset_id_from_path(data_path),
        "inputObjectKey": data_path,
        "rawzonePath": ds.rawzonePath,
        "fileSizeBytes": ds.fileSizeBytes,
        "ingestionStartTime": ds.ingestionStartTime,
        "ingestionEndTime": ds.ingestionEndTime,
        "timings": timings,
        "executedAt": datetime.now(timezone.utc).isoformat(timespec="seconds")
    }


def build_catalog_entry_from_saved_outputs(data_path: str) -> Optional[Dict[str, Any]]:
    """
    Reconstruct a raw catalog entry from existing metadata/perf outputs.

    This is used to repair catalogs that are missing entries for datasets whose
    metadata and performance JSON files already exist. It intentionally avoids
    calling construct_dataset(), so it does not rebuild metadata.
    """
    meta_path, perf_path = _output_paths_for(data_path)
    if not ref_object_exists(meta_path) or not ref_object_exists(perf_path):
        return None

    try:
        meta_dict = read_json_object(meta_path)
    except Exception as exc:
        print(f"[WARN] Could not read existing metadata for {data_path}: {exc}")
        return None

    rawzone_path = meta_dict.get("rawzonePath")
    rawzone_copied = bool(rawzone_path and ref_object_exists(rawzone_path))

    entry = {
        "id": meta_dict.get("id") or dataset_id_from_path(data_path),
        "idVersion": meta_dict.get("idVersion", 1),
        "title": meta_dict.get("title") or data_path.split("/")[-1],
        "fileName": meta_dict.get("fileName") or data_path.split("/")[-1],
        "description": meta_dict.get("description") or "",

        # provenance
        "sourcePath": meta_dict.get("sourceAddress"),
        "sourceName": meta_dict.get("sourceName"),
        "sourceType": meta_dict.get("sourceType"),
        "ingestionStartTime": meta_dict.get("ingestionStartTime", ""),
        "ingestionEndTime": meta_dict.get("ingestionEndTime", ""),

        # storage / outputs
        "inputObjectKey": data_path,
        "rawzonePath": rawzone_path,
        "rawzoneCopied": rawzone_copied,
        "sourceMtime": _file_mtime_int(data_path),
        "metadataPath": meta_path,
        "perfPath": perf_path,
        "status": "ok",

        # descriptors
        "fileType": meta_dict.get("fileType"),
        "dataFormat": meta_dict.get("dataFormat"),
        "updateFrequency": meta_dict.get("updateFrequency"),
        "themes": _extract_theme_names(meta_dict.get("themes")),
        "spatialGranularity": meta_dict.get("spatialGranularity"),
        "temporalGranularity": meta_dict.get("temporalGranularity"),
        "spatialScope": meta_dict.get("spatialScope"),
        "temporalScope": meta_dict.get("temporalScope"),

        # file metrics
        "fileSizeBytes": meta_dict.get("fileSizeBytes") or _file_size_int(data_path),
        "fileSizeHuman": meta_dict.get("fileSizeHuman"),
        "nRows": meta_dict.get("nRows"),
        "nCols": meta_dict.get("nCols"),
        "nRecords": meta_dict.get("nRecords"),
        "nFeatures": meta_dict.get("nFeatures"),
        "uncompressedSizeBytes": meta_dict.get("uncompressedSizeBytes"),

        # system info
        "checksum": meta_dict.get("checksum"),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "version": 2,
    }
    return entry


def repair_catalog_from_saved_outputs(
    paths: Iterable[str],
    catalog: Dict[str, Any],
) -> int:
    """
    Add missing catalog entries for already-processed files.

    A file is repairable when it has no matching catalog entry but both raw
    metadata and performance outputs already exist.
    """
    repaired = 0

    for p in paths:
        if _catalog_entries_for_path(p, catalog):
            continue
        if not _outputs_exist_for(p):
            continue

        entry = build_catalog_entry_from_saved_outputs(p)
        if entry is None:
            continue

        upsert_catalog_entry(catalog, entry)
        repaired += 1

    return repaired


def load_local_catalog_fallback() -> Optional[Dict[str, Any]]:
    """
    Load a local raw catalog only when MinIO has no usable raw catalog entries.

    This supports migration from the existing metadata-usage-datalake/catalog.json
    without rebuilding metadata.
    """
    candidates: List[Path] = []

    env_path = os.environ.get("RAW_CATALOG_FALLBACK")
    if env_path:
        candidates.append(Path(env_path))

    here = Path(__file__).resolve()
    candidates.extend([
        Path.cwd() / "catalog.json",
        here.parents[2] / "metadata-usage-datalake" / "catalog.json",
    ])

    for candidate in candidates:
        try:
            if candidate.exists():
                with candidate.open("r", encoding="utf-8") as f:
                    catalog = normalize_catalog(json.load(f))
                if catalog.get("datasets"):
                    catalog["_catalogNeedsRewrite"] = True
                    print(f"[INFO] Loaded raw catalog fallback from {candidate}")
                    return catalog
        except Exception as exc:
            print(f"[WARN] Could not load local catalog fallback {candidate}: {exc}")

    return None


def load_catalog() -> Dict[str, Any]:
    """
    Load existing catalog from MinIO or return an empty skeleton.
    """
    if ref_object_exists(CATALOG_PATH):
        raw_catalog = read_json_object(CATALOG_PATH)
        needs_rewrite = catalog_needs_unified_rewrite(raw_catalog)
        catalog = normalize_catalog(raw_catalog)
        catalog["_catalogNeedsRewrite"] = needs_rewrite
        if catalog.get("datasets"):
            return catalog

        fallback = load_local_catalog_fallback()
        return fallback or catalog

    fallback = load_local_catalog_fallback()
    if fallback:
        return fallback

    return normalize_catalog({})


def catalog_needs_unified_rewrite(catalog: Dict[str, Any]) -> bool:
    """
    Return True if a catalog should be rewritten to the unified v2 shape.
    """
    if not isinstance(catalog, dict):
        return True

    prepare = catalog.get("prepare")
    raw = catalog.get("raw")

    return (
        catalog.get("catalogVersion") != 2
        or not isinstance(raw, dict)
        or not isinstance(prepare, dict)
        or "datasets" not in catalog
        or "datasets" not in raw
        or "candidateDatasets" not in prepare
        or "candidateDatasets" in catalog
        or "datasets" in prepare
    )


def normalize_catalog(catalog: Dict[str, Any]) -> Dict[str, Any]:
    """
    Normalize legacy raw-only and unified catalog shapes.

    The top-level ``datasets`` list remains the raw dataset catalog for
    backward compatibility. Prepare-zone candidates are kept separately in
    ``prepare.candidateDatasets``.
    """
    catalog = dict(catalog or {})
    catalog.pop("_catalogNeedsRewrite", None)
    raw_section = dict(catalog.get("raw") or {})
    prepare_section = dict(catalog.get("prepare") or {})

    raw_datasets = (
        catalog.get("datasets")
        or raw_section.get("datasets")
        or []
    )
    candidate_datasets = (
        prepare_section.get("candidateDatasets")
        or prepare_section.get("datasets")
        or catalog.get("candidateDatasets")
        or []
    )

    catalog["catalogVersion"] = catalog.get("catalogVersion") or 2
    catalog["datasets"] = raw_datasets

    raw_section["datasets"] = raw_datasets
    raw_section["datasetCount"] = len(raw_datasets)
    catalog["raw"] = raw_section

    prepare_section["candidateDatasets"] = candidate_datasets
    prepare_section["candidateCount"] = len(candidate_datasets)
    prepare_section.pop("datasets", None)
    catalog["prepare"] = prepare_section
    catalog.pop("candidateDatasets", None)

    return catalog


def upsert_catalog_entry(catalog: Dict[str, Any], new_entry: Dict[str, Any]) -> None:
    """
    Insert or update a dataset entry using both ID and MinIO object key.

    Matching by inputObjectKey replaces legacy entries after an ID algorithm
    change. An ID collision belonging to another object is rejected instead of
    silently overwriting that dataset.
    """
    normalized = normalize_catalog(catalog)
    catalog.clear()
    catalog.update(normalized)

    datasets = catalog.setdefault("datasets", [])
    new_id = new_entry.get("id")
    new_object_key = new_entry.get("inputObjectKey")

    for i, e in enumerate(datasets):
        same_object = bool(new_object_key) and e.get("inputObjectKey") == new_object_key
        same_id = bool(new_id) and e.get("id") == new_id
        if same_id and not same_object:
            raise ValueError(
                f"Dataset ID collision: {new_id!r} belongs to both "
                f"{e.get('inputObjectKey')!r} and {new_object_key!r}"
            )
        if same_object or same_id:
            datasets[i] = new_entry
            break
    else:
        datasets.append(new_entry)

    catalog.setdefault("raw", {})["datasets"] = datasets
    catalog["raw"]["datasetCount"] = len(datasets)


def write_catalog(catalog: Dict[str, Any]) -> None:
    """
    Persist the current catalog state to MinIO.
    """
    catalog = normalize_catalog(catalog)
    catalog.setdefault("datasets", []).sort(
        key=lambda x: ((x.get("title") or "").lower(), x.get("id", ""))
    )
    catalog["raw"]["datasets"] = catalog["datasets"]
    catalog["raw"]["datasetCount"] = len(catalog["datasets"])
    catalog["prepare"]["candidateCount"] = len(catalog["prepare"].get("candidateDatasets") or [])
    catalog["generatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    catalog.pop("_catalogNeedsRewrite", None)
    write_json_object(CATALOG_PATH, catalog, indent=2)


def migrate_catalog_to_unified_format() -> Dict[str, Any]:
    """
    Convert the existing raw-only catalog to the unified v2 shape.

    This only reads and rewrites governance/catalog.json. It does not rebuild
    any dataset metadata, performance logs, or raw-zone objects.
    """
    catalog = load_catalog()
    write_catalog(catalog)
    return catalog


# ------------------------------- Processing I/O -------------------------------

def upload_enriched_rawzone_if_available(ds: Dataset) -> Optional[bool]:
    """
    Upload a dataframe enriched during construct_dataset to raw zone.

    Returns True if an enriched object was written, None if there is no enriched
    dataframe and the caller should fall back to copying the original object.
    """
    df = getattr(ds, "_rawzone_enriched_df", None)
    if df is None:
        return None

    ext = (ds.fileType or "").lower()
    if ext not in {".csv", ".tsv"}:
        return None

    sep = "\t" if ext == ".tsv" else ","
    buf = io.StringIO()
    df.to_csv(buf, index=False, sep=sep)
    s3.put_object(
        Bucket=LAKE_BUCKET,
        Key=minio_key(ds.rawzonePath),
        Body=buf.getvalue().encode("utf-8-sig"),
        ContentType="text/csv; charset=utf-8",
    )
    return True


def process_file(path: str):
    ds, timings = construct_dataset(path, measure=True)

    input_relative_path = os.path.relpath(path, start=str(DATA_DIR)).replace("\\", "/")
    ingestion_perf_t0 = time.perf_counter()
    ds.ingestionStartTime = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    copied = upload_enriched_rawzone_if_available(ds)
    if copied is None:
        copied = copy_input_object_to_rawzone(input_relative_path, ds.rawzonePath)
    ds.ingestionEndTime = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    timings["rawzone_ingestion_sec"] = time.perf_counter() - ingestion_perf_t0

    meta_dict = ds.to_dict()
    meta_dict["idVersion"] = DATASET_ID_VERSION
    meta_entry = build_metadata_entry(path, ds)
    meta_entry["rawzoneCopied"] = copied or ref_object_exists(ds.rawzonePath)

    perf_entry = None
    if not timings.get("timing_skipped"):
        perf_entry = build_perf_entry(path, timings, ds)

    return meta_dict, meta_entry, perf_entry

def save_outputs(meta_dict, entry, perf_entry):
    """
    Save metadata and perf outputs to MinIO.
    """
    meta_path = entry["metadataPath"]
    write_json_object(meta_path, meta_dict, indent=2)

    if perf_entry:
        perf_path = entry["perfPath"]
        write_json_object(perf_path, perf_entry, indent=2)


# ----------------------------- Parallel catalogue -----------------------------

def build_catalog_for_dir_parallel(
    data_dir=DATA_DIR,
    max_workers: int = 4,
    allow_exts=None,
    *,
    force: bool = False,
    catalog_write_interval: Optional[int] = 1,
    mtime_mismatch_policy: str = "size",
) -> None:
    """
    Parallel metadata + performance extraction for all input objects under `data_dir`.

    Here `data_dir` is a MinIO prefix such as:
        input_data

    mtime_mismatch_policy controls reuse when the input object's LastModified no
    longer equals catalog sourceMtime:
    - "mtime": strict old behavior; reprocess when mtime changed.
    - "size": fast migration behavior; reuse when object size matches catalog.
    - "checksum": safest but slow; read the full object and compare SHA256.
    - "trust_existing": reuse when catalog outputs exist, ignoring source change.

    By default the catalog is checkpointed after every successfully processed
    dataset.  A larger ``catalog_write_interval`` may be supplied explicitly
    when fewer MinIO writes are preferred.
    """
    paths = list(iter_data_files(data_dir, allow_exts=allow_exts or DEFAULT_EXTS))
    if not paths:
        print(f"No files found under '{data_dir}'.")
        return

    catalog = load_catalog()
    catalog_dirty = bool(catalog.pop("_catalogNeedsRewrite", False))

    if force:
        pending = paths
        skipped = 0
        print("[INFO] force=True -> will reprocess all files.")
    else:
        pending = [
            p
            for p in paths
            if not was_processed_successfully(
                p,
                catalog,
                mtime_mismatch_policy=mtime_mismatch_policy,
            )
        ]
        skipped = len(paths) - len(pending)

        pending_set = set(pending)
        repaired = repair_catalog_from_saved_outputs(
            (p for p in paths if p not in pending_set),
            catalog,
        )
        if repaired:
            catalog_dirty = True
            print(
                f"[INFO] Repaired {repaired} missing raw catalog "
                "entry/entries from existing metadata/perf outputs."
            )

    if skipped:
        print(f"Skipped {skipped}/{len(paths)} file(s) already processed and up-to-date.")
    elif not force:
        print_skip_diagnostics(
            paths,
            catalog,
            limit=5,
            mtime_mismatch_policy=mtime_mismatch_policy,
        )

    if not pending:
        if catalog_dirty:
            write_catalog(catalog)
            print(f"Catalog written to {CATALOG_PATH}")
        print("All files are up-to-date. Nothing to do.")
        return

    print(f"Discovered {len(paths)} file(s); {len(pending)} to process; max_workers={max_workers}.")
    if catalog_write_interval:
        print(f"[INFO] Catalog checkpoint interval: every {catalog_write_interval} successful file(s).")

    if max_workers <= 1:
        completed_since_catalog_write = 0
        for p in pending:
            fn = p.split("/")[-1]
            try:
                meta_dict, meta_entry, perf_entry = process_file(p)
                save_outputs(meta_dict, meta_entry, perf_entry)
                upsert_catalog_entry(catalog, meta_entry)
                catalog_dirty = True
                completed_since_catalog_write += 1
                print(f"[OK] {fn}")
                if catalog_write_interval and completed_since_catalog_write >= catalog_write_interval:
                    write_catalog(catalog)
                    completed_since_catalog_write = 0
                    catalog_dirty = False
                    print(f"[INFO] Catalog checkpoint written to {CATALOG_PATH}")
            except Exception as ex:
                print(f"[ERR] {fn}: {ex}")

        if catalog_dirty:
            write_catalog(catalog)
            print(f"Catalog written to {CATALOG_PATH}")
        return

    futures: Dict[Any, str] = {}
    completed_since_catalog_write = 0
    with ThreadPoolExecutor(max_workers=max_workers) as ex:
        for p in pending:
            futures[ex.submit(process_file, p)] = p

        for fut in as_completed(futures):
            p = futures[fut]
            fn = p.split("/")[-1]
            try:
                meta_dict, meta_entry, perf_entry = fut.result()
                save_outputs(meta_dict, meta_entry, perf_entry)
                upsert_catalog_entry(catalog, meta_entry)
                catalog_dirty = True
                completed_since_catalog_write += 1
                print(f"[OK] {fn}")
                if catalog_write_interval and completed_since_catalog_write >= catalog_write_interval:
                    write_catalog(catalog)
                    completed_since_catalog_write = 0
                    catalog_dirty = False
                    print(f"[INFO] Catalog checkpoint written to {CATALOG_PATH}")
            except Exception as ex:
                print(f"[ERR] {fn}: {ex}")

    if catalog_dirty:
        write_catalog(catalog)
        print(f"Catalog written to {CATALOG_PATH}")


if __name__ == "__main__":
    build_catalog_for_dir_parallel(
        DATA_DIR,
        max_workers=8,
        allow_exts=DEFAULT_EXTS,
        force=False,
        catalog_write_interval=1,
    )
