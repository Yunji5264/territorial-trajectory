import json
import sys
import traceback
import types
from datetime import datetime
from pathlib import Path

import pandas as pd

pd.set_option("display.max_rows", 200)
pd.set_option("display.max_columns", None)
pd.set_option("display.width", 240)

# Local Excel validation does not need MinIO. This keeps the script runnable
# with lightweight Python interpreters that do not have boto3 installed.
try:
    import boto3  # noqa: F401
except ModuleNotFoundError:
    class _LocalOnlyBody:
        def read(self):
            return b"code,name\n"

    class _LocalOnlyS3:
        def get_object(self, *args, **kwargs):
            return {"Body": _LocalOnlyBody()}

        def head_object(self, *args, **kwargs):
            return {}

        def list_buckets(self):
            return {"Buckets": []}

    boto3_stub = types.ModuleType("boto3")
    boto3_stub.client = lambda *args, **kwargs: _LocalOnlyS3()

    botocore_stub = types.ModuleType("botocore")
    botocore_client_stub = types.ModuleType("botocore.client")
    botocore_client_stub.Config = lambda *args, **kwargs: None

    sys.modules["boto3"] = boto3_stub
    sys.modules["botocore"] = botocore_stub
    sys.modules["botocore.client"] = botocore_client_stub

from reference import (
    DATA_DIR,
    DATASET_SOURCE_REGISTRY,
    LAKE_BUCKET,
    s3,
    minio_key,
    object_exists,
    REF_SEMANTIC,
    METADATA_DIR,
    PERF_DIR,
    CATALOG_PATH,
)

from general_function import (
    get_df,
    excel_EL,
)


# =========================================================
# CONFIG
# =========================================================

# Local staged file name under server-side DATA_DIR
TEST_FILENAME = "Donnees-annuelles-communales-Logements.2026-04.csv"

# Local Excel file used to validate sheet detection and reading.
EXCEL_TEST_FILE = Path(r"C:\Users\ADMrechbay20\Downloads\2024_Resultats_sites_musees.xlsx")

# If True, run only the local Excel validation below.
RUN_EXCEL_ONLY = True

# If True, also run process_file() which may copy the file into raw zone
RUN_PROCESS_FILE = False


# =========================================================
# Helpers
# =========================================================

def print_section(title: str):
    print("\n" + "=" * 80)
    print(title)
    print("=" * 80)


def assert_local_file_exists(path_obj: Path, label: str):
    if not path_obj.exists():
        raise FileNotFoundError(f"{label} does not exist locally: {path_obj}")
    print(f"[OK] {label}: {path_obj}")


def assert_minio_object_exists(path_obj, label: str):
    if not object_exists(minio_key(path_obj)):
        raise FileNotFoundError(f"{label} does not exist in MinIO: {minio_key(path_obj)}")
    print(f"[OK] {label}: {minio_key(path_obj)}")


def show_json_preview(obj, max_len: int = 1200):
    text = json.dumps(obj, ensure_ascii=False, indent=2, default=str)
    if len(text) > max_len:
        print(text[:max_len] + "\n... [truncated]")
    else:
        print(text)


# =========================================================
# Tests
# =========================================================

def test_minio_connection():
    print_section("1. Test MinIO connection")

    resp = s3.list_buckets()
    bucket_names = [b["Name"] for b in resp.get("Buckets", [])]
    print(f"[INFO] Buckets: {bucket_names}")

    if LAKE_BUCKET not in bucket_names:
        raise ValueError(f"Bucket '{LAKE_BUCKET}' not found in MinIO")

    print(f"[OK] MinIO connection works and bucket '{LAKE_BUCKET}' exists")


def test_governance_objects():
    print_section("2. Test governance objects in MinIO")

    assert_minio_object_exists(DATASET_SOURCE_REGISTRY, "DATASET_SOURCE_REGISTRY")

    # REF_SEMANTIC / METADATA_DIR / PERF_DIR are prefixes, not necessarily objects.
    # So here we only print them instead of testing with head_object.
    print(f"[INFO] REF_SEMANTIC prefix: {minio_key(REF_SEMANTIC)}")
    print(f"[INFO] METADATA_DIR prefix: {minio_key(METADATA_DIR)}")
    print(f"[INFO] PERF_DIR prefix: {minio_key(PERF_DIR)}")
    print(f"[INFO] CATALOG_PATH object key: {minio_key(CATALOG_PATH)}")

    print("[OK] governance object test passed")


def test_local_input_file(filename: str):
    print_section("3. Test local staged input file")

    path = DATA_DIR / filename
    assert_local_file_exists(path, "Local staged input file")

    print("[OK] local staged input file exists")
    return path


def test_source_registry(filename: str):
    print_section("4. Test dataset&source.xlsx lookup")

    from metadata_selector import get_source_info_for_file

    info = get_source_info_for_file(filename)
    print("[INFO] Source registry result:")
    show_json_preview(info)

    print("[OK] source registry lookup passed")
    return info


def test_read_file(local_path: Path):
    print_section("5. Test file reading")

    df, ext, data_format = get_df(str(local_path))
    if df is None:
        raise ValueError("get_df returned None")

    print(f"[INFO] File extension: {ext}")
    print(f"[INFO] Data format: {data_format}")
    print(f"[INFO] Shape: {df.shape}")
    print("[INFO] Columns preview:")
    print(list(df.columns[:10]))

    print("[OK] file reading passed")
    return df


def test_local_excel_reading_with_excel_el(local_path: Path):
    print_section("Test local Excel reading with excel_EL")
    assert_local_file_exists(local_path, "Local Excel test file")

    result, inspection = excel_EL(
        str(local_path),
        sheet_name="auto",
        cache_parquet=False,
        return_sheet_info=True,
    )

    print("[INFO] Sheet inspection:")
    show_json_preview(inspection, max_len=4000)

    data_sheets = [x["sheet_name"] for x in inspection if x["sheet_role"] == "data"]
    print(f"[INFO] Data sheets detected by excel_EL: {data_sheets}")

    if isinstance(result, dict):
        print("[INFO] excel_EL returned multiple DataFrames:")
        for sheet_name, df in result.items():
            print_section(f"DF from sheet: {sheet_name}")
            print(f"shape={df.shape}")
            print(f"columns={list(df.columns)}")
            print(df)
        return result, inspection

    print_section("DF returned by excel_EL")
    print(f"shape={result.shape}")
    print(f"columns={list(result.columns)}")
    print(result)
    return result, inspection


def test_semantic_helper(df: pd.DataFrame, series_hint: str | None):
    print_section("6. Test semantic_helper")

    from semantic_helper import semantic_helper, backbone_path_for_series

    sample_df = df.head(5).copy()

    # Avoid sending too many columns during initial testing
    if sample_df.shape[1] > 12:
        sample_df = sample_df.iloc[:, :12]

    semantic_res = semantic_helper(
        sample_df,
        series_hint=series_hint,
        update_backbone=True
    )

    print(f"[INFO] semantic result shape: {semantic_res.shape}")
    print("[INFO] semantic result preview:")
    print(semantic_res.head(10))

    required_cols = {
        "column_name",
        "meaning",
        "is_spatial",
        "is_temporal",
        "is_indicator",
        "is_other_information",
        "indicator_type",
        "thematic_path",
        "semantic_source",
        "column_name_normalized",
    }

    missing = required_cols - set(semantic_res.columns)
    if missing:
        raise ValueError(f"semantic_helper output missing columns: {missing}")

    if series_hint:
        backbone_key = backbone_path_for_series(series_hint)
        print(f"[INFO] Backbone key: {minio_key(backbone_key)}")
        print(f"[INFO] Backbone exists in MinIO: {object_exists(minio_key(backbone_key))}")

    print("[OK] semantic_helper passed")


def test_construct_dataset(local_path: Path):
    print_section("7. Test metadata_selector.construct_dataset")

    from metadata_selector import construct_dataset

    ds, timings = construct_dataset(str(local_path), measure=True)

    ds_dict = ds.to_dict()
    print("[INFO] Dataset preview:")
    show_json_preview({
        "id": ds_dict.get("id"),
        "title": ds_dict.get("title"),
        "fileName": ds_dict.get("fileName"),
        "description": ds_dict.get("description"),
        "ingestionStartTime": ds_dict.get("ingestionStartTime"),
        "ingestionEndTime": ds_dict.get("ingestionEndTime"),
        "rawzonePath": ds_dict.get("rawzonePath"),
        "sourceName": ds_dict.get("sourceName"),
        "sourceType": ds_dict.get("sourceType"),
        "sourceAddress": ds_dict.get("sourceAddress"),
        "spatialGranularity": ds_dict.get("spatialGranularity"),
        "temporalGranularity": ds_dict.get("temporalGranularity"),
        "themes": ds_dict.get("themes"),
    })

    print("[INFO] Timings:")
    show_json_preview(timings)

    if not ds.rawzonePath:
        raise ValueError("rawzonePath is empty")
    for required_field in (
        "id", "title", "fileName", "description",
        "ingestionStartTime", "ingestionEndTime",
    ):
        if required_field not in ds_dict:
            raise ValueError(f"Dataset metadata is missing '{required_field}'")
    if ds.ingestionStartTime or ds.ingestionEndTime:
        raise ValueError("construct_dataset must not claim that raw-zone ingestion already happened")

    print("[OK] construct_dataset passed")
    return ds, timings


def test_process_file(local_path: Path):
    print_section("8. Test metadata_output.process_file")

    from metadata_output import process_file

    meta_dict, meta_entry, perf_entry = process_file(str(local_path))

    print("[INFO] Metadata entry preview:")
    show_json_preview(meta_entry)

    print("[INFO] Perf entry preview:")
    show_json_preview(perf_entry)

    if "rawzonePath" not in meta_entry or not meta_entry["rawzonePath"]:
        raise ValueError("meta_entry.rawzonePath is missing")

    if "metadataPath" not in meta_entry or not meta_entry["metadataPath"]:
        raise ValueError("meta_entry.metadataPath is missing")

    start = meta_dict.get("ingestionStartTime")
    end = meta_dict.get("ingestionEndTime")
    if not start or not end:
        raise ValueError("Raw-zone ingestion timestamps are missing")
    if datetime.fromisoformat(end) < datetime.fromisoformat(start):
        raise ValueError("ingestionEndTime is earlier than ingestionStartTime")
    if meta_entry.get("ingestionStartTime") != start or meta_entry.get("ingestionEndTime") != end:
        raise ValueError("Catalog and dataset ingestion timestamps differ")

    print("[OK] process_file passed")


# =========================================================
# Main
# =========================================================

def main():
    try:
        if RUN_EXCEL_ONLY:
            test_local_excel_reading_with_excel_el(EXCEL_TEST_FILE)
            print_section("ALL TESTS FINISHED")
            print("[SUCCESS] Excel detection and reading test passed")
            return

        test_minio_connection()
        test_governance_objects()

        local_path = test_local_input_file(TEST_FILENAME)

        info = test_source_registry(TEST_FILENAME)
        series_hint = info.get("filename_series_hint", "") or None

        df = test_read_file(local_path)
        test_semantic_helper(df, series_hint=series_hint)
        test_construct_dataset(local_path)

        if RUN_PROCESS_FILE:
            test_process_file(local_path)
        else:
            print_section("8. process_file skipped")
            print("[INFO] RUN_PROCESS_FILE = False, so no raw-zone copy or metadata write was triggered.")

        print_section("ALL TESTS FINISHED")
        print("[SUCCESS] Basic pipeline tests passed")

    except Exception as e:
        print_section("TEST FAILED")
        print(f"[ERROR] {type(e).__name__}: {e}")
        traceback.print_exc()


if __name__ == "__main__":
    main()
