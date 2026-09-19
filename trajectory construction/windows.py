"""Two ipywidgets windows for end-to-end trajectory construction in JupyterHub."""
from __future__ import annotations

from copy import deepcopy
from collections import defaultdict
import re
from functools import lru_cache
from typing import Any, Dict, List, Optional

import pandas as pd

try:
    import ipywidgets as widgets
    from IPython.display import clear_output, display
except ImportError as exc:  # pragma: no cover - only relevant outside Jupyter
    raise ImportError("Install ipywidgets in the Jupyter kernel to use windows.py") from exc

from find_candidate import (
    _load_metadata_usage, _matching_theme_names, find_candidates, scope_to_requirement,
)
from reference import (
    HIER,
    REF_SPATIAL_GEOMETRY_DIR,
    SPATIAL_NAME_MAP,
    THEME_FOLDER_STRUCTURE,
    read_parquet_from_minio,
    ref_dict,
)
from trajectory_storage import store_trajectory
from derived_granularity import resolve_derived_granularity, attach_reference_mappings


def _hierarchy_levels(branches) -> List[str]:
    levels = []
    for branch in branches:
        for item in branch:
            members = item if isinstance(item, tuple) else (item,)
            for member in members:
                if member not in levels:
                    levels.append(member)
    return levels


SPATIAL_LEVELS = _hierarchy_levels(HIER["spatial"])
TEMPORAL_LEVELS = _hierarchy_levels(HIER["temporal"])
SPATIAL_REF_KEYS = {canonical: short for short, canonical in SPATIAL_NAME_MAP.items() if short in ref_dict}
SELECTABLE_SPATIAL_LEVELS = [
    level for level in SPATIAL_LEVELS if level == "country" or level in SPATIAL_REF_KEYS
]


def _theme_dicts(paths) -> List[Dict[str, Any]]:
    themes = []
    for value in paths:
        path = tuple(part.strip() for part in str(value).split("/") if part.strip())
        if path:
            themes.append({"themeName": path[-1], "themeDescription": " / ".join(path), "subThemes": []})
    return themes


def _spatial_options(level: str):
    """Build (visible name/code label, stored code) options from ref_spatial."""
    if level == "country":
        return [("France (FR)", "France")]
    ref_key = SPATIAL_REF_KEYS.get(level)
    frame = ref_dict.get(ref_key) if ref_key else None
    if frame is None or not {"code", "nom"}.issubset(frame.columns):
        return []
    options = []
    for code, name in frame[["code", "nom"]].dropna(how="all").drop_duplicates().itertuples(index=False, name=None):
        code_text, name_text = str(code).strip(), str(name).strip()
        if code_text:
            options.append((f"{name_text} ({code_text})" if name_text else code_text, code_text))
    return sorted(options, key=lambda option: option[0].casefold())


def _code_text(value: Any) -> str:
    """Normalise Parquet codes without destroying meaningful leading zeroes."""
    text = str(value).strip()
    return text[:-2] if text.endswith(".0") else text


def _geometry_geojson(value: Any) -> Any:
    """Convert a GeoParquet geometry into JSON-serialisable GeoJSON."""
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    interface = getattr(value, "__geo_interface__", None)
    if interface is not None:
        return dict(interface)
    if isinstance(value, dict):
        return value
    if isinstance(value, (bytes, bytearray, memoryview)):
        try:
            from shapely import wkb
            return dict(wkb.loads(bytes(value)).__geo_interface__)
        except Exception as exc:
            raise TypeError("Unable to decode the GeoParquet WKB geometry") from exc
    raise TypeError(f"Unsupported geometry value type: {type(value).__name__}")


@lru_cache(maxsize=None)
def _geometry_reference(level: str) -> pd.DataFrame:
    """Load each level once per kernel/UI module import."""
    filename_levels = {
        "arrondissement_communal": "commune_arrondissement_municipal",
    }
    file_level = filename_levels.get(level, level)
    path = REF_SPATIAL_GEOMETRY_DIR / f"{file_level}_geometry.parquet"
    try:
        frame = read_parquet_from_minio(path)
    except Exception as exc:
        raise ValueError(f"Unable to load spatial geometry reference {path}: {exc}") from exc
    required = {"code", "nom", "geometry"}
    missing = required.difference(frame.columns)
    if missing:
        raise ValueError(f"Spatial geometry reference {path} is missing columns: {sorted(missing)}")
    frame = frame.copy()
    frame["_scope_code"] = frame["code"].map(_code_text)
    return frame


def _spatial_scope_zones(level: str, spatial_values) -> List[Dict[str, Any]]:
    """Load selected zones from governance/ref/ref_spatial_geometry_parquet."""
    values = {_code_text(value) for value in spatial_values}
    if not values:
        return []
    frame = _geometry_reference(level)
    selected = frame[frame["_scope_code"].isin(values)]
    found = set(selected["_scope_code"])
    missing_values = sorted(values.difference(found))
    if missing_values:
        raise ValueError(f"No geometry found for {level} value(s): {missing_values}")
    by_code = {row["_scope_code"]: row for _, row in selected.iterrows()}
    return [
        {
            "spatialValue": code,
            "spatialName": str(by_code[code]["nom"]),
            "geometry": _geometry_geojson(by_code[code]["geometry"]),
        }
        for code in (_code_text(value) for value in spatial_values)
    ]


def _theme_tree_widget(tree: Dict[str, Any], ancestors=()):
    """Return an expandable checkbox tree and its path-to-checkbox mapping."""
    checks = {}
    nodes = []
    for name, children in tree.items():
        path = ancestors + (name,)
        path_value = " / ".join(path)
        checkbox = widgets.Checkbox(value=False, description=name, indent=False)
        checks[path_value] = checkbox
        node_children = [checkbox]
        if children:
            child_widget, child_checks = _theme_tree_widget(children, path)
            checks.update(child_checks)
            accordion = widgets.Accordion(children=[child_widget], selected_index=None)
            accordion.set_title(0, f"Subthemes of {name}")
            node_children.append(accordion)
        nodes.append(widgets.VBox(node_children, layout=widgets.Layout(margin="0 0 4px 12px")))
    return widgets.VBox(nodes), checks


def _periods(start: str, end: str, level: str, interval: int = 1) -> List[Dict[str, str]]:
    """Expand an inclusive natural interval into ordered state periods."""
    if interval < 1:
        raise ValueError("Time interval must be at least 1.")
    if level == "year":
        a, b = int(start), int(end)
        if a > b:
            raise ValueError("Start year must not be after end year.")
        return [{"startTime": str(year), "endTime": str(year)} for year in range(a, b + 1, interval)]
    if level == "month":
        current, finish = pd.Period(start, freq="M"), pd.Period(end, freq="M")
        if current > finish:
            raise ValueError("Start month must not be after end month.")
        return [{"startTime": str(p), "endTime": str(p)}
                for p in pd.period_range(current, finish, freq="M")[::interval]]
    if level == "quarter":
        current, finish = pd.Period(start, freq="Q"), pd.Period(end, freq="Q")
        if current > finish:
            raise ValueError("Start quarter must not be after end quarter.")
        return [{"startTime": str(p), "endTime": str(p)}
                for p in pd.period_range(current, finish, freq="Q")[::interval]]
    if level == "week":
        current, finish = pd.Period(start, freq="W"), pd.Period(end, freq="W")
        if current > finish:
            raise ValueError("Start week must not be after end week.")
        return [{"startTime": str(p.start_time.date()), "endTime": str(p.end_time.date())}
                for p in pd.period_range(current, finish, freq="W")[::interval]]
    a, b = pd.Timestamp(start), pd.Timestamp(end)
    if a > b:
        raise ValueError("Start date must not be after end date.")
    return [{"startTime": str(day.date()), "endTime": str(day.date())}
            for day in pd.date_range(a, b, freq=f"{interval}D")]


def _validate_time_range(start: str, end: str, level: str) -> None:
    """Validate customized bounds without expanding them into many states."""
    if level == "year":
        first, last = int(start), int(end)
    elif level in {"month", "quarter", "week"}:
        frequency = {"month": "M", "quarter": "Q", "week": "W"}[level]
        first, last = pd.Period(start, freq=frequency), pd.Period(end, freq=frequency)
    else:
        first, last = pd.Timestamp(start), pd.Timestamp(end)
    if first > last:
        raise ValueError("Start time must not be after end time.")


def _scope(spatial_level, spatial_values, temporal_level, periods, themes, temporal_interval=1):
    return {
        "spatialScope": {"spatialValue": spatial_values,
                         "spatialScopeZone": _spatial_scope_zones(spatial_level, spatial_values),
                         "spatialScopeLevel": spatial_level},
        "temporalScope": {"timePeriods": periods, "temporalScopeLevel": temporal_level,
                          "timeInterval": {"unit": temporal_level, "value": int(temporal_interval)}},
        "themes": themes,
    }


def _scope_difference(left: Dict[str, Any], right: Dict[str, Any]) -> int:
    return sum(left[key] != right[key] for key in ("spatialScope", "temporalScope", "themes"))


def _compress_periods(scopes: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """Merge overlapping or immediately adjacent periods, preserving gaps."""
    frequency = {"year": "Y", "quarter": "Q", "month": "M", "week": "W", "date": "D"}
    grouped = defaultdict(list)
    for scope in scopes:
        temporal = scope["temporalScope"]
        level = temporal["temporalScopeLevel"]
        if level not in frequency:
            raise ValueError(f"Unsupported temporal level in trajectory requirement: {level!r}")
        for period in temporal.get("timePeriods") or []:
            start = pd.Period(period["startTime"], freq=frequency[level])
            end = pd.Period(period["endTime"], freq=frequency[level])
            if start > end:
                raise ValueError(f"Invalid temporal period: {period!r}")
            grouped[level].append((start, end))
    result = []
    for level, periods in grouped.items():
        merged = []
        for start, end in sorted(periods):
            if merged and start.ordinal <= merged[-1][1].ordinal + 1:
                merged[-1] = (merged[-1][0], max(merged[-1][1], end))
            else:
                merged.append((start, end))
        for start, end in merged:
            # metadata_usage parses date boundaries, but not every pandas
            # quarter/week display label (for example "2018Q1").
            first = str(start.start_time.date()) if level in {"quarter", "week"} else str(start)
            last = str(end.end_time.date()) if level in {"quarter", "week"} else str(end)
            result.append({"startTime": first, "endTime": last,
                           "temporalScopeLevel": level})
    return result


def _theme_path(theme: Dict[str, Any]) -> tuple:
    description = str(theme.get("themeDescription") or "")
    path = tuple(part.strip() for part in description.split("/") if part.strip())
    name = str(theme.get("themeName") or "").strip()
    if path and path[-1] == name:
        return path

    def find(tree, ancestors=()):
        for label, children in tree.items():
            candidate = ancestors + (label,)
            if label == name:
                return candidate
            found = find(children, candidate)
            if found:
                return found
        return None

    return find(THEME_FOLDER_STRUCTURE) or (name,)


def _reduce_themes(scopes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    selected = []
    for scope in scopes:
        for theme in scope.get("themes") or []:
            path = _theme_path(theme)
            if not path or any(path[:len(parent)] == parent for parent, _ in selected):
                continue
            selected = [(existing, value) for existing, value in selected
                        if existing[:len(path)] != path]
            selected.append((path, theme))
    return [theme for _, theme in selected]


def _reduce_spatial(scopes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Remove territorial members covered by another selected member."""
    members = []
    for scope in scopes:
        spatial = scope["spatialScope"]
        zones = {str(z.get("spatialValue")): z for z in spatial.get("spatialScopeZone") or []}
        for value in spatial.get("spatialValue") or []:
            item = {"spatialScopeLevel": spatial["spatialScopeLevel"],
                    "spatialValue": value, "spatialScopeZone": zones.get(str(value))}
            if not any((m["spatialScopeLevel"], str(m["spatialValue"])) ==
                       (item["spatialScopeLevel"], str(item["spatialValue"])) for m in members):
                members.append(item)
    if len(members) < 2 or len({m["spatialScopeLevel"] for m in members}) == 1:
        return members
    usage = _load_metadata_usage()
    from reference import s3
    reference_bytes = usage.load_ref_spatial_complet(s3)
    covered = set()
    for parent_index, parent in enumerate(members):
        parent_level = parent["spatialScopeLevel"]
        for child_index, child in enumerate(members):
            if parent_index == child_index or parent_level == child["spatialScopeLevel"]:
                continue
            if not any(parent_level in branch and child["spatialScopeLevel"] in branch
                       and branch.index(parent_level) < branch.index(child["spatialScopeLevel"])
                       for branch in HIER["spatial"]):
                continue
            allowed = usage.get_need_allowed_values_for_level(
                {"spatial": {"level": parent_level, "values": [parent["spatialValue"]]}},
                child["spatialScopeLevel"], reference_bytes,
            )
            child_code = usage.normalize_spatial_code(child["spatialValue"])
            if allowed.get("country_all") or child_code in allowed.get("codes", set()):
                covered.add(child_index)
    return [member for index, member in enumerate(members) if index not in covered]


def _overall_scope(states: List[Dict[str, Any]]) -> Dict[str, Any]:
    scopes = [state["stateScope"] for state in states]
    members = _reduce_spatial(scopes)
    periods = _compress_periods(scopes)
    spatial_levels = list(dict.fromkeys(m["spatialScopeLevel"] for m in members))
    temporal_levels = list(dict.fromkeys(p["temporalScopeLevel"] for p in periods))
    spatial = {
        "spatialScopeLevel": spatial_levels[0] if len(spatial_levels) == 1 else "mixed",
        "spatialValue": [m["spatialValue"] for m in members],
        "spatialScopeZone": [m["spatialScopeZone"] for m in members if m["spatialScopeZone"]],
        "spatialMembers": [
            {"spatialScopeLevel": m["spatialScopeLevel"], "spatialValue": m["spatialValue"]}
            for m in members
        ],
    }
    temporal = {
        "temporalScopeLevel": temporal_levels[0] if len(temporal_levels) == 1 else "mixed",
        "timePeriods": [{"startTime": p["startTime"], "endTime": p["endTime"]}
                        for p in periods],
        "temporalMembers": periods,
    }
    intervals = [scope["temporalScope"].get("timeInterval") for scope in scopes]
    if intervals and all(interval == intervals[0] for interval in intervals):
        temporal["timeInterval"] = intervals[0]
    return {"spatialScope": spatial, "temporalScope": temporal,
            "themes": _reduce_themes(scopes)}


def _norm(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(value or "").casefold())


def _year(value: Any) -> Optional[int]:
    match = re.search(r"(?:18|19|20)\d{2}", str(value or ""))
    return int(match.group(0)) if match else None


def _level_from_granularity(granularity: Any, levels: List[str]) -> Optional[str]:
    """Resolve a complementary-information granularity to a hierarchy level."""
    if isinstance(granularity, dict):
        candidates = list(granularity.values())
    elif isinstance(granularity, (list, tuple, set)):
        candidates = list(granularity)
    else:
        candidates = [granularity]
    level_by_norm = {_norm(level): level for level in levels}
    for candidate in candidates:
        candidate_norm = _norm(candidate)
        if candidate_norm in level_by_norm:
            return level_by_norm[candidate_norm]
    return None


def _trajectory_attribute(name: str, properties: Dict[str, Any], description: str) -> Dict[str, Any]:
    """Map a preserved candidate attribute to the trajectory UML subtype."""
    spatial_level = properties.get("spatialLevel") or _level_from_granularity(
        properties.get("granularity"), SPATIAL_LEVELS
    )
    temporal_level = properties.get("temporalLevel") or _level_from_granularity(
        properties.get("granularity"), TEMPORAL_LEVELS
    )
    result = {"name": name, "description": description}
    if spatial_level:
        result["spatialLevel"] = spatial_level
    elif temporal_level:
        result["temporalLevel"] = temporal_level
    elif properties.get("theme"):
        result["theme"] = properties["theme"]
    return result


def _formula_table_name(value: Any) -> str:
    """Create the stable table identifier used in indicator formulas."""
    text = str(value or "candidate").rsplit("/", 1)[-1]
    text = re.sub(r"\.(csv|tsv|parquet|xlsx?|json)$", "", text, flags=re.IGNORECASE)
    return re.sub(r"[^A-Za-z0-9_]+", "_", text).strip("_") or "candidate"


def _formula_references(formula: str) -> List[tuple]:
    """Extract table[column] references while leaving the formula unchanged."""
    return re.findall(r"([A-Za-z_][A-Za-z0-9_-]*)\s*\[([^\]]+)\]", formula)


def _formula_parenthesis_depth(value: str) -> int:
    """Count unmatched parentheses, ignoring parentheses inside quoted text."""
    depth, quote, escaped = 0, None, False
    for char in value:
        if escaped:
            escaped = False
            continue
        if char == "\\" and quote:
            escaped = True
            continue
        if quote:
            if char == quote:
                quote = None
            continue
        if char in "'\"":
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")":
            depth = max(0, depth - 1)
    return depth


def _series_contains_any(frame: pd.DataFrame, columns: List[str], values: List[str]) -> bool:
    wanted = {_norm(value) for value in values if _norm(value)}
    if not wanted or not columns:
        return True
    for column in columns:
        if column not in frame:
            continue
        available = {_norm(value) for value in frame[column].dropna().unique()}
        if wanted & available:
            return True
    return False


def _series_overlaps_periods(frame: pd.DataFrame, columns: List[str], periods: List[Dict[str, str]]) -> bool:
    if not periods or not columns:
        return True
    usage = _load_metadata_usage()
    ranges = [
        (usage.parse_time_value(period.get("startTime"), end=False),
         usage.parse_time_value(period.get("endTime"), end=True))
        for period in periods
    ]
    ranges = [(start, end) for start, end in ranges if start is not None and end is not None]
    if not ranges:
        return True
    for column in columns:
        if column not in frame:
            continue
        for value in frame[column].dropna().unique():
            normal = usage.normalize_temporal_cell(value)
            value_start = usage.parse_time_value(normal, end=False)
            value_end = usage.parse_time_value(normal, end=True)
            if value_start is not None and value_end is not None and any(
                value_start <= end and start <= value_end for start, end in ranges
            ):
                return True
    return False


class TrajectoryConstructionUI:
    """Shared-state controller for the definition and candidate-selection windows."""

    def __init__(self, s3_client=None, nrows: Optional[int] = None):
        self.s3_client, self.nrows = s3_client, nrows
        self.state: Dict[str, Any] = {}
        self.output = widgets.Output()
        self._build_definition_window()

    def _scope_editor(self, title: str, include_change_scope: bool = False):
        theme_tree, theme_checks = _theme_tree_widget(THEME_FOLDER_STRUCTURE)
        spatial_level = widgets.Dropdown(options=SELECTABLE_SPATIAL_LEVELS, description="Spatial level")
        spatial_values = widgets.SelectMultiple(description="Places", rows=10,
                                                layout=widgets.Layout(width="95%"))
        spatial_status = widgets.HTML()
        editor = {
            "title": widgets.HTML(f"<b>{title}</b>"),
            **({"change_scope": widgets.ToggleButtons(
                options=[("Spatial", "spatial"), ("Temporal", "temporal"), ("Thematic", "thematic")],
                description="Change",
            ), "inherit_note": widgets.HTML(
                "<small>The other two scopes are inherited from the previous state.</small>"
            )} if include_change_scope else {}),
            "spatial_level": spatial_level,
            "spatial_values": spatial_values,
            "spatial_status": spatial_status,
            "temporal_level": widgets.Dropdown(
                options=[("Year(s)", "year"), ("Quarter(s)", "quarter"),
                         ("Month(s)", "month"), ("Week(s)", "week"), ("Day(s)", "date")],
                description="Interval unit",
            ),
            "time_interval": widgets.BoundedIntText(value=1, min=1, max=1000, description="Every"),
            "start": widgets.Text(description="Start", placeholder="2010"),
            "end": widgets.Text(description="End", placeholder="2022"),
            "themes": widgets.VBox([
                widgets.HTML("<b>Themes (select one or more nodes)</b>"), theme_tree
            ], layout=widgets.Layout(border="1px solid #ddd", padding="6px", width="95%")),
            "_theme_checks": theme_checks,
        }
        def refresh_places(change=None):
            options = _spatial_options(spatial_level.value)
            spatial_values.options = options
            spatial_values.value = ()
            spatial_status.value = (
                f"<small>{len(options)} values loaded from ref_spatial.</small>"
                if options else "<small style='color:#b00'>No reference values found for this level.</small>"
            )
        spatial_level.observe(refresh_places, names="value")
        refresh_places()
        if include_change_scope:
            def refresh_changed_scope(change=None):
                selected = editor["change_scope"].value
                visibility = {
                    "spatial_level": selected == "spatial",
                    "spatial_values": selected == "spatial",
                    "spatial_status": selected == "spatial",
                    "temporal_level": selected == "temporal",
                    "time_interval": False,
                    "start": selected == "temporal",
                    "end": selected == "temporal",
                    "themes": selected == "thematic",
                }
                for key, visible in visibility.items():
                    editor[key].layout.display = "" if visible else "none"
            editor["change_scope"].observe(refresh_changed_scope, names="value")
            refresh_changed_scope()
        return editor

    @staticmethod
    def _editor_box(editor):
        visible_widgets = [value for key, value in editor.items() if not key.startswith("_")]
        return widgets.VBox(visible_widgets, layout=widgets.Layout(border="1px solid #ddd", padding="8px"))

    def _build_definition_window(self):
        self.traj_id = widgets.Text(value="AUTO", description="Trajectory ID", disabled=True,
                                    tooltip="Allocated as TRAJ1, TRAJ2, ... from the governance catalog")
        self.traj_type = widgets.ToggleButtons(options=[("Natural", "natural"), ("Customized", "customized")],
                                               description="Type")
        self.state_count = widgets.BoundedIntText(value=2, min=2, max=100, description="States")
        self.editor_area = widgets.VBox()
        self.confirm_definition = widgets.Button(description="Find candidates", button_style="primary", icon="search")
        self.confirm_definition.on_click(self._on_definition)
        self.traj_type.observe(self._refresh_editors, names="value")
        self.state_count.observe(self._refresh_editors, names="value")
        self._refresh_editors()
        self.definition_window = widgets.VBox([
            widgets.HTML("<h3>1. Define trajectory scopes</h3>"), self.traj_id, self.traj_type,
            self.state_count, self.editor_area, self.confirm_definition, self.output
        ])

    def _refresh_editors(self, *_):
        natural = self.traj_type.value == "natural"
        self.state_count.layout.display = "none" if natural else ""
        count = 1 if natural else self.state_count.value
        if natural:
            self.editors = [self._scope_editor("Whole trajectory")]
        else:
            self.editors = [self._scope_editor("State 1")]
            self.editors.extend(
                self._scope_editor(f"State {i + 1}", include_change_scope=True)
                for i in range(1, count)
            )
        for editor in self.editors:
            if "change_scope" not in editor:
                editor["time_interval"].layout.display = "" if natural else "none"
        self.editor_area.children = tuple(self._editor_box(editor) for editor in self.editors)

    def _read_editor(self, editor, expand=False):
        values = list(editor["spatial_values"].value)
        selected_theme_paths = [
            path for path, checkbox in editor["_theme_checks"].items() if checkbox.value
        ]
        themes = _theme_dicts(selected_theme_paths)
        if not values or not themes or not editor["start"].value or not editor["end"].value:
            raise ValueError("Every scope needs places, dates and at least one theme.")
        interval = editor["time_interval"].value if expand else 1
        periods = _periods(editor["start"].value, editor["end"].value,
                           editor["temporal_level"].value, interval) if expand else [
            {"startTime": editor["start"].value, "endTime": editor["end"].value}
        ]
        if not expand:
            _validate_time_range(editor["start"].value, editor["end"].value,
                                 editor["temporal_level"].value)
        return _scope(editor["spatial_level"].value, values, editor["temporal_level"].value,
                      periods, themes, interval)

    def _read_changed_editor(self, editor, previous_scope: Dict[str, Any]) -> Dict[str, Any]:
        """Copy the previous customized scope and replace exactly one component."""
        scope = deepcopy(previous_scope)
        changed = editor["change_scope"].value
        if changed == "spatial":
            values = list(editor["spatial_values"].value)
            if not values:
                raise ValueError("A changed spatial scope requires at least one place.")
            level = editor["spatial_level"].value
            scope["spatialScope"] = {
                "spatialValue": values,
                "spatialScopeZone": _spatial_scope_zones(level, values),
                "spatialScopeLevel": level,
            }
        elif changed == "temporal":
            start, end = editor["start"].value.strip(), editor["end"].value.strip()
            if not start or not end:
                raise ValueError("A changed temporal scope requires Start and End.")
            level = editor["temporal_level"].value
            # Validate formatting and ordering with the shared period parser;
            # customized states keep the user-specified interval as one scope.
            _validate_time_range(start, end, level)
            scope["temporalScope"] = {
                "timePeriods": [{"startTime": start, "endTime": end}],
                "temporalScopeLevel": level,
                "timeInterval": {"unit": level, "value": 1},
            }
        else:
            selected_paths = [
                path for path, checkbox in editor["_theme_checks"].items() if checkbox.value
            ]
            themes = _theme_dicts(selected_paths)
            if not themes:
                raise ValueError("A changed thematic scope requires at least one theme.")
            scope["themes"] = themes
        return scope

    def _trajectory_from_form(self):
        if self.traj_type.value == "natural":
            complete = self._read_editor(self.editors[0], expand=True)
            if len(complete["temporalScope"]["timePeriods"]) < 2:
                raise ValueError("A natural trajectory must span at least two temporal intervals/states.")
            states = []
            for i, period in enumerate(complete["temporalScope"]["timePeriods"], 1):
                state_scope = _scope(complete["spatialScope"]["spatialScopeLevel"],
                                     complete["spatialScope"]["spatialValue"],
                                     complete["temporalScope"]["temporalScopeLevel"], [period], complete["themes"],
                                     complete["temporalScope"]["timeInterval"]["value"])
                states.append({"stateID": f"state-{i}", "stateScope": state_scope, "attributes": [], "indicators": []})
        else:
            first_scope = self._read_editor(self.editors[0])
            states = [{"stateID": "state-1", "stateScope": first_scope,
                       "attributes": [], "indicators": []}]
            for i, editor in enumerate(self.editors[1:], 2):
                state_scope = self._read_changed_editor(editor, states[-1]["stateScope"])
                states.append({"stateID": f"state-{i}", "stateScope": state_scope,
                               "attributes": [], "indicators": []})
            for i in range(1, len(states)):
                if _scope_difference(states[i - 1]["stateScope"], states[i]["stateScope"]) != 1:
                    raise ValueError(f"States {i} and {i + 1} must differ in exactly one of spatial, temporal or thematic scope.")
        trajectory = {"trajID": self.traj_id.value.strip(), "type": self.traj_type.value, "states": states}
        if self.traj_type.value == "natural":
            trajectory["timeInterval"] = complete["temporalScope"]["timeInterval"]
        if not trajectory["trajID"]:
            raise ValueError("Trajectory ID is required.")
        return trajectory, _overall_scope(states)

    def _on_definition(self, _):
        with self.output:
            clear_output()
            try:
                trajectory, requirement_scope = self._trajectory_from_form()
                print("Filtering raw metadata and constructing prepare candidates…")
                result = find_candidates(
                    requirement_scope,
                    self.s3_client,
                    "AUTO",
                    self.nrows,
                    state_scopes=[state["stateScope"] for state in trajectory["states"]],
                )
                trajectory["trajID"] = result["trajectory_id"]
                self.traj_id.value = trajectory["trajID"]
                for index, state in enumerate(trajectory["states"], 1):
                    state["stateID"] = f"{trajectory['trajID']}-S{index}"
                self.state.update(result)
                self.state.update({"trajectory": trajectory, "requirement_scope": requirement_scope})
                self.s3_client = result["s3"]
                self._build_candidate_window()
                clear_output()
                allocation = result.get("trajectory_id_allocation", {})
                print(
                    "Trajectory ID allocation:",
                    f"existing={allocation.get('existing_trajectory_ids', [])}",
                    f"allocated={allocation.get('allocated_id')}",
                    f"catalog=s3://{allocation.get('bucket')}/{allocation.get('catalog_key')}",
                )
                print(f"Found {len(result['extracted_subsets_positive'])} candidate datasets.")
                if not result["extracted_subsets_positive"]:
                    diagnostics = result.get("candidate_diagnostics", {})
                    print("\nRequirement passed to metadata_usage:")
                    print(diagnostics.get("requirement"))
                    print("\nStep 1 filtering counts:")
                    counts = diagnostics.get("step1_counts") or []
                    display(pd.DataFrame(counts)) if counts else print("No Step 1 counts returned.")
                    exceptions = diagnostics.get("step2_exceptions") or []
                    if exceptions:
                        print("\nStep 2 extraction errors:")
                        display(pd.DataFrame(exceptions))
                    empty = diagnostics.get("step2_empty_subsets") or []
                    if empty:
                        print("\nStep 2 candidates with zero rows after scope filtering:")
                        display(pd.DataFrame(empty))
                display(self.candidate_window)
            except Exception as exc:
                print(f"Error: {exc}")

    def _candidate_label(self, subset):
        indicators = subset.get("existing_indicator_columns") or []
        complementary = subset.get("complementary_information_columns") or []
        return (f"{subset.get('title', subset.get('dataset_id', 'candidate'))} | "
                f"spatial={subset.get('spatialGranularity', '?')} | temporal={subset.get('temporalGranularity', '?')} | "
                f"indicators={len(indicators)} | complementary={len(complementary)}")

    def _source_dataset(self, subset):
        dataset_id, title = subset.get("dataset_id"), subset.get("title")
        for stages in self.state.get("progressive_results_ref_spatial", {}).values():
            for datasets in stages.values():
                for dataset in datasets or []:
                    if ((dataset_id and dataset.get("id") == dataset_id) or
                            (title and dataset.get("title") == title)):
                        return dataset
        return {}

    def _candidate_states(self, subset) -> List[str]:
        """Return states supported by candidate theme and its extracted rows."""
        frame = subset.get("data")
        if not isinstance(frame, pd.DataFrame):
            return []
        source = self._source_dataset(subset)
        candidate_theme_text = " | ".join(map(str, source.get("themes") or [])).casefold()
        spatial_columns = subset.get("spatial_parameter_columns") or []
        temporal_columns = subset.get("temporal_parameter_columns") or []
        compatible = []
        for state in self.state["trajectory"]["states"]:
            scope = state["stateScope"]
            requested_themes = _matching_theme_names(scope.get("themes", []))
            thematic_ok = (not candidate_theme_text or
                            any(theme.casefold() in candidate_theme_text for theme in requested_themes))
            spatial_ok = self._candidate_spatial_matches_state(
                subset, frame, state
            )
            temporal_ok = _series_overlaps_periods(
                frame, temporal_columns, scope["temporalScope"].get("timePeriods", [])
            )
            if thematic_ok and spatial_ok and temporal_ok:
                compatible.append(state["stateID"])
        return compatible

    def _candidate_attribute_properties(self, subset) -> Dict[str, Dict[str, Any]]:
        """Return complete raw attribute metadata keyed by materialised column."""
        attributes = subset.get("selected_attributes") or []
        source = self._source_dataset(subset)
        if source:
            try:
                usage = _load_metadata_usage()
                metadata = usage.load_metadata(source, self.s3_client)
                attributes = (metadata or {}).get("attributes", []) or attributes
            except Exception:
                pass
        properties = {}
        for attribute in attributes:
            names = attribute.get("dataName")
            names = names if isinstance(names, list) else [names]
            for name in names:
                if name is not None and str(name).strip():
                    properties[str(name)] = dict(attribute)
        return properties

    def _candidate_field_descriptions(self, subset) -> Dict[str, str]:
        return {
            name: str(properties.get("dataDescription") or "").strip()
            for name, properties in self._candidate_attribute_properties(subset).items()
        }

    def _candidate_spatial_matches_state(self, subset, frame, state) -> bool:
        """Match state scope through the same reference hierarchy as extraction."""
        parameters = subset.get("spatial_parameters") or []
        if not parameters:
            return _series_contains_any(
                frame,
                subset.get("spatial_parameter_columns") or [],
                state["stateScope"]["spatialScope"].get("spatialValue", []),
            )

        usage = _load_metadata_usage()
        state_need = next(iter(scope_to_requirement(
            state["stateScope"], state["stateID"]
        ).values()))
        ref_bytes = self.state.get("ref_spatial_complet_bytes")

        for parameter in parameters:
            column = parameter.get("column")
            level = parameter.get("level") or parameter.get("spatialLevel")
            if not column or column not in frame.columns or not level:
                continue
            allowed = usage.get_need_allowed_values_for_level(
                state_need, level, ref_bytes
            )
            if allowed.get("country_all"):
                return True
            values_text = frame[column].dropna().astype(str)
            values_code = {
                usage.normalize_spatial_code(value)
                for value in values_text
                if usage.normalize_spatial_code(value)
            }
            values_name = {
                usage.normalize_text(value)
                for value in values_text
                if usage.normalize_text(value)
            }
            if values_code & set(allowed.get("codes") or []):
                return True
            if values_name & set(allowed.get("names_norm") or []):
                return True
        return False

    def _build_candidate_window(self):
        self.candidate_controls = []
        accordions = []
        for subset in self.state.get("extracted_subsets_positive", []):
            indicators = subset.get("existing_indicator_columns") or []
            complementary = subset.get("complementary_information_columns") or []
            all_fields = list(dict.fromkeys(indicators + complementary))
            applicable_states = self._candidate_states(subset)
            field_state_map = {field: list(applicable_states) for field in all_fields}
            attribute_property_map = self._candidate_attribute_properties(subset)
            field_description_map = {
                field: str(attribute_property_map.get(field, {}).get("dataDescription") or "").strip()
                for field in all_fields
            }
            source = self._source_dataset(subset) or {}
            formula_name = _formula_table_name(
                source.get("fileName") or source.get("title") or subset.get("title")
            )
            source_name = str(
                source.get("fileName") or source.get("title") or subset.get("title") or "candidate"
            ).rsplit("/", 1)[-1]
            source_stem = re.sub(
                r"\.(csv|tsv|parquet|xlsx?|json)$", "", source_name,
                flags=re.IGNORECASE,
            )
            formula_aliases = list(dict.fromkeys([formula_name, source_stem]))
            use_all = widgets.Checkbox(description="Use complete candidate", value=False)
            field_options = []
            for field in all_fields:
                description_text = field_description_map.get(field) or "No description"
                states_text = ", ".join(field_state_map[field]) or "none"
                field_options.append((
                    f"{field} — {description_text}  [states: {states_text}]",
                    field,
                ))
            fields = widgets.SelectMultiple(options=field_options, description="Fields",
                                             rows=min(12, max(3, len(all_fields))),
                                             layout=widgets.Layout(width="95%"))
            aggregation_widgets = {
                field: widgets.Dropdown(
                    options=[("Sum", "sum"), ("Average", "average"), ("Minimum", "min"),
                             ("Maximum", "max"), ("Count", "count"), ("No aggregation", "none")],
                    value="sum",
                    description=str(field),
                    layout=widgets.Layout(width="95%"),
                )
                for field in indicators
            }
            aggregation_box = widgets.VBox([
                widgets.HTML("<b>Aggregation for selected existing indicators</b>"),
                *aggregation_widgets.values(),
            ])
            description = subset.get("description") or subset.get("dataset_description") or "No description"
            match = widgets.HTML(
                f"<p>{description}</p><p><b>Spatial match:</b> {subset.get('spatial_parameter_columns', [])} &nbsp; "
                f"<b>Temporal match:</b> {subset.get('temporal_parameter_columns', [])} &nbsp; "
                f"<b>Thematic match:</b> {self.state['needs'][next(iter(self.state['needs']))]['themes']}</p>"
                f"<p><b>Usable states:</b> {', '.join(applicable_states) or 'None'}</p>"
            )
            box = widgets.VBox([
                description and match,
                widgets.HTML(f"<small>Formula table name: <code>{formula_name}</code></small>"),
                use_all, fields, aggregation_box,
            ])
            accordion = widgets.Accordion(children=[box])
            accordion.set_title(0, self._candidate_label(subset))
            accordions.append(accordion)
            self.candidate_controls.append((
                subset, use_all, fields, applicable_states,
                field_state_map, field_description_map, attribute_property_map,
                aggregation_widgets, formula_name, formula_aliases,
            ))
        self.derived_indicator_rows = []
        self.derived_indicator_rows_box = widgets.VBox()
        self.add_derived_indicator = widgets.Button(
            description="Add indicator", icon="plus", button_style="info"
        )
        self.add_derived_indicator.on_click(self._add_derived_indicator_row)
        confirm = widgets.Button(description="Build trajectory", button_style="success", icon="check")
        confirm.on_click(self._on_selection)
        self.selection_output = widgets.Output()
        self.candidate_window = widgets.VBox([
            widgets.HTML("<h3>2. Select candidate indicators and complementary information</h3>"),
            *accordions,
            widgets.HTML("<h4>Construct new indicators</h4><p>Referenced fields must be selected above.</p>"),
            self.derived_indicator_rows_box,
            self.add_derived_indicator,
            confirm, self.selection_output
        ])

    def _add_derived_indicator_row(self, _=None):
        """Append one empty derived-indicator form row."""
        name = widgets.Text(description="Name", layout=widgets.Layout(width="95%"))
        formula = widgets.Textarea(description="Formula", rows=3,
                                   layout=widgets.Layout(width="95%"))
        indent_guard = {"active": False}

        def auto_indent(change):
            if indent_guard["active"]:
                return
            old, new = change.get("old", ""), change.get("new", "")
            # ipywidgets does not expose the browser cursor position. Restrict
            # automatic editing to a single newline appended at the end so
            # pasting or editing existing multiline formulas remains intact.
            if new == old + "\n":
                spaces = " " * (4 * _formula_parenthesis_depth(old))
                if spaces:
                    indent_guard["active"] = True
                    try:
                        formula.value = new + spaces
                    finally:
                        indent_guard["active"] = False

        formula.observe(auto_indent, names="value")
        remove = widgets.Button(description="Remove", icon="trash", button_style="danger")
        row = {"name": name, "formula": formula, "remove": remove}
        box = widgets.VBox([name, formula, remove], layout=widgets.Layout(
            border="1px solid #ddd", padding="8px", margin="0 0 8px 0"
        ))
        row["box"] = box

        def remove_row(_button):
            if row in self.derived_indicator_rows:
                self.derived_indicator_rows.remove(row)
                self.derived_indicator_rows_box.children = tuple(
                    item["box"] for item in self.derived_indicator_rows
                )

        remove.on_click(remove_row)
        self.derived_indicator_rows.append(row)
        self.derived_indicator_rows_box.children = tuple(
            item["box"] for item in self.derived_indicator_rows
        )

    def _read_derived_indicator_rows(self) -> List[Dict[str, str]]:
        """Validate and return the dynamic derived-indicator forms."""
        definitions = []
        for index, row in enumerate(self.derived_indicator_rows, 1):
            name = row["name"].value.strip()
            formula = row["formula"].value.strip()
            if not name or not formula:
                raise ValueError(f"New indicator {index} requires both Name and Formula.")
            definitions.append({"name": name, "formula": formula})
        names = [item["name"].casefold() for item in definitions]
        if len(names) != len(set(names)):
            raise ValueError("New indicator names must be unique.")
        return definitions

    def _on_selection(self, _):
        with self.selection_output:
            clear_output()
            try:
                selections = []
                for (
                    subset, use_all, fields, applicable_states,
                    field_state_map, field_description_map, attribute_property_map,
                    aggregation_widgets, formula_name, formula_aliases,
                ) in self.candidate_controls:
                    chosen = list(subset["data"].columns) if use_all.value else list(fields.value)
                    if not chosen:
                        continue
                    dimensions = list(dict.fromkeys((subset.get("spatial_parameter_columns") or []) +
                                                    (subset.get("temporal_parameter_columns") or [])))
                    indicator_names = [name for name in (subset.get("existing_indicator_columns") or []) if name in chosen]
                    complementary_names = [name for name in (subset.get("complementary_information_columns") or []) if name in chosen]
                    aggregation_map = {
                        name: aggregation_widgets[name].value for name in indicator_names
                    }
                    source = self._source_dataset(subset) or {}
                    candidate_themes = list(source.get("themes") or [])
                    usage = _load_metadata_usage()
                    state_data = {}
                    for state in self.state["trajectory"]["states"]:
                        state_need = next(iter(scope_to_requirement(
                            state["stateScope"], state["stateID"]
                        ).values()))
                        scoped = subset["data"].copy()
                        spatial_parameters = subset.get("spatial_parameters") or []
                        if spatial_parameters:
                            spatial_parts = [
                                usage.filter_by_spatial_need_using_metadata_param(
                                    scoped, parameter, state_need,
                                    self.state["ref_spatial_complet_bytes"],
                                )
                                for parameter in spatial_parameters
                            ]
                            spatial_parts = [part for part in spatial_parts if not part.empty]
                            scoped = (pd.concat(spatial_parts).loc[lambda x: ~x.index.duplicated()]
                                      if spatial_parts else scoped.iloc[0:0].copy())
                        temporal_columns = subset.get("temporal_parameter_columns") or []
                        if temporal_columns and not scoped.empty:
                            periods = state_need.get("temporal", {}).get("periods") or []
                            temporal_parts = [
                                usage.filter_by_temporal_need(scoped, column, periods)
                                for column in temporal_columns
                            ]
                            temporal_parts = [part for part in temporal_parts if not part.empty]
                            scoped = (pd.concat(temporal_parts).loc[lambda x: ~x.index.duplicated()]
                                      if temporal_parts else scoped.iloc[0:0].copy())
                        state_data[state["stateID"]] = scoped
                    selections.append({"candidate_id": subset.get("candidateId") or subset.get("subset_id"),
                                       "candidate_name": subset.get("title"), "use_complete_candidate": use_all.value,
                                       "formula_table_name": formula_name,
                                       "formula_table_aliases": formula_aliases,
                                       "selected_columns": chosen, "selected_indicators": indicator_names,
                                       "indicator_aggregation_map": aggregation_map,
                                       "selected_complementary_information": complementary_names,
                                       "applicable_states": applicable_states,
                                       "field_state_map": {name: field_state_map.get(name, []) for name in chosen},
                                       "field_description_map": {
                                           name: field_description_map.get(name, "") for name in chosen
                                       },
                                       "attribute_property_map": {
                                           name: attribute_property_map.get(name, {})
                                           for name in dict.fromkeys(chosen + dimensions)
                                       },
                                       "spatial_granularity": subset.get("spatialGranularity"),
                                       "temporal_granularity": subset.get("temporalGranularity"),
                                       "candidate_themes": candidate_themes,
                                       "dimension_columns": dimensions, "data": subset["data"],
                                       "state_data": state_data})
                derived_indicators = self._read_derived_indicator_rows()
                if derived_indicators:
                    attach_reference_mappings(selections, self.state.get("ref_spatial_complet_bytes"), HIER)
                table_names = [selection["formula_table_name"].casefold() for selection in selections]
                if len(table_names) != len(set(table_names)):
                    duplicates = sorted({name for name in table_names if table_names.count(name) > 1})
                    raise ValueError(
                        f"Formula table names are not unique: {duplicates}. "
                        "Candidate source filenames must produce distinct formula identifiers."
                    )
                selected_by_table = {}
                for selection in selections:
                    for alias in selection.get("formula_table_aliases") or [selection["formula_table_name"]]:
                        key = alias.casefold()
                        previous = selected_by_table.get(key)
                        if previous is not None and previous is not selection:
                            raise ValueError(f"Formula table alias is ambiguous: {alias!r}.")
                        selected_by_table[key] = selection
                for definition in derived_indicators:
                    references = _formula_references(definition["formula"])
                    if not references:
                        raise ValueError(
                            f"New indicator {definition['name']!r} must reference at least one table[column]."
                        )
                    reference_states = []
                    lineage = []
                    source_themes = []
                    for table, column in references:
                        selection = selected_by_table.get(table.casefold())
                        if selection is None:
                            raise ValueError(
                                f"Formula for {definition['name']!r} references unknown or unselected table {table!r}."
                            )
                        if column not in selection["selected_columns"]:
                            raise ValueError(
                                f"Formula for {definition['name']!r} references {table}[{column}], "
                                "but that field is not selected."
                            )
                        states = set(selection["field_state_map"].get(column)
                                     or selection["applicable_states"])
                        reference_states.append(states)
                        lineage.append({
                            "candidateId": selection["candidate_id"],
                            "table": selection["formula_table_name"],
                            "attribute": column,
                        })
                        source_themes.extend(selection.get("candidate_themes") or [])
                    applicable = set.intersection(*reference_states) if reference_states else set()
                    if not applicable:
                        raise ValueError(
                            f"New indicator {definition['name']!r} has no state where all referenced fields are usable."
                        )
                    definition["applicable_states"] = sorted(applicable)
                    definition["lineage"] = lineage
                    capability, _ = resolve_derived_granularity(definition, selections, HIER)
                    definition["finestReachableSpatialLevel"] = capability["spatialGranularity"]
                    definition["finestReachableTemporalLevel"] = capability["temporalGranularity"]
                    definition["thematicScope"] = list(dict.fromkeys(
                        str(theme.get("themeName") or theme.get("themeDescription") or "")
                        if isinstance(theme, dict) else str(theme)
                        for theme in source_themes
                        if (str(theme.get("themeName") or theme.get("themeDescription") or "").strip()
                            if isinstance(theme, dict) else str(theme).strip())
                    ))
                if not any(selection["selected_indicators"] for selection in selections) and not derived_indicators:
                    raise ValueError("Select an existing indicator or define at least one new indicator.")
                for state in self.state["trajectory"]["states"]:
                    state_id = state["stateID"]
                    state["indicators"], state["attributes"] = [], []
                    for selection in selections:
                        if state_id not in selection["applicable_states"]:
                            continue
                        granularity = {"spatialGranularity": selection["spatial_granularity"],
                                       "temporalGranularity": selection["temporal_granularity"]}
                        state["indicators"].extend(
                            {"name": name,
                             "formula": (
                                 f"{selection['formula_table_name']}[{name}]"
                                 if selection["indicator_aggregation_map"].get(name) == "none"
                                 else (f"{selection['indicator_aggregation_map'].get(name, 'sum')}("
                                       f"{selection['formula_table_name']}[{name}])")
                             ),
                             "type": "quantitative", "granularity": granularity,
                             "sourceCandidateId": selection["candidate_id"],
                             "aggregation": selection["indicator_aggregation_map"].get(name, "sum")}
                            for name in selection["selected_indicators"]
                            if state_id in selection["field_state_map"].get(name, [])
                        )
                        attribute_names = list(dict.fromkeys(
                            selection["selected_complementary_information"]
                            + selection["dimension_columns"]
                        ))
                        for name in attribute_names:
                            if (name in selection["selected_complementary_information"] and
                                    state_id not in selection["field_state_map"].get(name, [])):
                                continue
                            properties = selection["attribute_property_map"].get(name, {})
                            description = (
                                properties.get("dataDescription")
                                or selection["field_description_map"].get(name)
                                or f"Attribute from {selection['candidate_name']}"
                            )
                            state["attributes"].append(
                                _trajectory_attribute(name, properties, str(description))
                            )
                    for definition in derived_indicators:
                        if state_id not in definition["applicable_states"]:
                            continue
                        state["indicators"].append({
                            "name": definition["name"],
                            "formula": definition["formula"],
                            "type": "quantitative",
                            "finestReachableSpatialLevel": definition["finestReachableSpatialLevel"],
                            "finestReachableTemporalLevel": definition["finestReachableTemporalLevel"],
                            "evaluationMode": "contextual",
                            "derived": True,
                            "lineage": definition["lineage"],
                            "thematicScope": definition["thematicScope"],
                        })
                    if not state["indicators"]:
                        raise ValueError(f"{state_id} has no selected applicable indicator.")
                self.state["trajectory"]["derivedIndicators"] = derived_indicators
                metadata = store_trajectory(self.state["trajectory"], selections, self.s3_client,
                    {SPATIAL_NAME_MAP[short]: frame for short, frame in ref_dict.items()
                     if short in SPATIAL_NAME_MAP})
                self.state.update({"selections": selections, "derived_indicators": derived_indicators,
                                   "trajectory_metadata": metadata})
                print(f"Trajectory stored successfully: {metadata['metadataPath']}")
            except Exception as exc:
                print(f"Error: {exc}")

    def display(self):
        display(self.definition_window)
        return self


def launch(s3_client=None, nrows: Optional[int] = None) -> TrajectoryConstructionUI:
    """Display the first window and return its controller/state handle."""
    return TrajectoryConstructionUI(s3_client=s3_client, nrows=nrows).display()
