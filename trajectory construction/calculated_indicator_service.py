"""Shared calculated indicator formula and capability service."""
from __future__ import annotations
import ast
import hashlib
import json
import operator
import re
import pandas as pd
from derived_granularity import resolve_derived_granularity, observation_keys, ancestors

def _split_arguments(value: str) -> List[str]:
    """Split function arguments without splitting nested expressions."""
    parts, start, depth, quote = [], 0, 0, None
    for index, char in enumerate(value):
        if quote:
            if char == quote and (index == 0 or value[index - 1] != "\\"):
                quote = None
        elif char in "'\"":
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        elif char == "," and depth == 0:
            parts.append(value[start:index].strip())
            start = index + 1
    parts.append(value[start:].strip())
    return parts


def _condition_mask(frame: pd.DataFrame, column: str, operation: str, raw_value: str) -> pd.Series:
    if column not in frame.columns:
        raise ValueError(f"Formula filter references missing column {column!r}.")
    text = raw_value.strip()
    try:
        value = ast.literal_eval(text)
    except (ValueError, SyntaxError):
        value = text.strip("'\"")
    series = frame[column]
    if isinstance(value, (int, float)):
        series = pd.to_numeric(series, errors="coerce")
    functions = {
        "=": operator.eq, "==": operator.eq, "!=": operator.ne,
        ">": operator.gt, ">=": operator.ge, "<": operator.lt, "<=": operator.le,
    }
    return functions[operation](series, value).fillna(False)


def _safe_numeric_expression(expression: str) -> float:
    allowed_binary = {
        ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
        ast.Div: operator.truediv, ast.Pow: operator.pow, ast.Mod: operator.mod,
    }
    allowed_unary = {ast.UAdd: operator.pos, ast.USub: operator.neg}

    def evaluate(node):
        if isinstance(node, ast.Expression):
            return evaluate(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return node.value
        if isinstance(node, ast.Name) and node.id == "nan":
            return float("nan")
        if isinstance(node, ast.BinOp) and type(node.op) in allowed_binary:
            return allowed_binary[type(node.op)](evaluate(node.left), evaluate(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in allowed_unary:
            return allowed_unary[type(node.op)](evaluate(node.operand))
        raise ValueError("Formula contains an unsupported operation.")

    # Formulas are commonly formatted across lines after binary operators.
    # Once aggregates have been replaced, whitespace has no semantic meaning,
    # so normalize it before passing the numeric expression to Python's AST.
    compact_expression = " ".join(expression.split())
    try:
        parsed = ast.parse(compact_expression, mode="eval")
    except SyntaxError as exc:
        raise ValueError(
            "Formula expression is incomplete or invalid; check for a trailing operator such as '+'."
        ) from exc
    return float(evaluate(parsed))


def evaluate_formula(formula: str, frames: Dict[str, pd.DataFrame]) -> float:
    """Evaluate the supported aggregate formula language for one state."""
    expression = formula.strip()
    local_frames = {name.casefold(): frame for name, frame in frames.items()}

    # DAX-like safe division. Arguments are evaluated recursively, so both the
    # numerator and denominator may contain aggregates or CALCULATE calls from
    # different candidates. The optional third argument is returned for a zero
    # or missing denominator.
    divide = re.fullmatch(r"DIVIDE\s*\((.*)\)\s*", expression, flags=re.I | re.S)
    if divide:
        arguments = _split_arguments(divide.group(1))
        if len(arguments) not in {2, 3}:
            raise ValueError("DIVIDE requires numerator, denominator, and optionally an alternate result.")
        numerator = evaluate_formula(arguments[0], local_frames)
        denominator = evaluate_formula(arguments[1], local_frames)
        if pd.isna(denominator) or denominator == 0:
            return (
                evaluate_formula(arguments[2], local_frames)
                if len(arguments) == 3
                else float("nan")
            )
        if pd.isna(numerator):
            return float("nan")
        return float(numerator / denominator)

    calculate = re.fullmatch(r"CALCULATE\s*\((.*)\)\s*", expression, flags=re.I | re.S)
    if calculate:
        arguments = _split_arguments(calculate.group(1))
        if not arguments:
            raise ValueError("CALCULATE requires an expression.")
        filtered = {name: frame.copy() for name, frame in local_frames.items()}
        condition_pattern = re.compile(
            r"^([A-Za-z_][A-Za-z0-9_-]*)\s*\[([^\]]+)\]\s*(>=|<=|!=|==|=|>|<)\s*(.+)$",
            flags=re.S,
        )
        for condition in arguments[1:]:
            match = condition_pattern.fullmatch(condition.strip())
            if not match:
                raise ValueError(f"Unsupported CALCULATE filter: {condition!r}.")
            table, column, operation, value = match.groups()
            key = table.casefold()
            if key not in filtered:
                raise ValueError(f"Formula references unknown table {table!r}.")
            frame = filtered[key]
            filtered[key] = frame[_condition_mask(frame, column, operation, value)].copy()
        return evaluate_formula(arguments[0], filtered)

    aggregate_pattern = re.compile(
        r"\b(sum|average|avg|min|max|count)\s*\(\s*"
        r"([A-Za-z_][A-Za-z0-9_-]*)\s*\[([^\]]+)\]\s*\)",
        flags=re.I,
    )

    def aggregate(match: re.Match) -> str:
        function, table, column = match.groups()
        frame = local_frames.get(table.casefold())
        if frame is None:
            raise ValueError(f"Formula references unknown table {table!r}.")
        if column not in frame.columns:
            raise ValueError(f"Formula references missing field {table}[{column}].")
        values = pd.to_numeric(frame[column], errors="coerce")
        operation = function.casefold()
        if operation == "sum":
            result = values.sum(min_count=1)
        elif operation in {"average", "avg"}:
            result = values.mean()
        elif operation == "min":
            result = values.min()
        elif operation == "max":
            result = values.max()
        else:
            result = values.count()
        return "nan" if pd.isna(result) else repr(float(result))

    numeric_expression = aggregate_pattern.sub(aggregate, expression)
    if re.search(r"[A-Za-z_]", numeric_expression.replace("nan", "")):
        raise ValueError(f"Unsupported formula expression: {formula!r}.")
    return _safe_numeric_expression(numeric_expression)


def create_definition(traj_id, name, formula, selections, hierarchy, *,
                      source_indicator_ids=None, description="", creation_source="window2",
                      indicator_id=None, thematic_scope=None, lineage=None, applicable_state_ids=None):
    """Create a contextual measure definition, with no calculated values."""
    name, formula = str(name).strip(), str(formula).strip()
    if not name or not formula:
        raise ValueError("Indicator name and formula are required")
    if len(name) > 160 or len(formula) > 8000:
        raise ValueError("Indicator name or formula is too long")
    draft = {"name": name, "formula": formula}
    capability, bindings = resolve_derived_granularity(draft, selections, hierarchy)
    spatial_views = set.intersection(*(set(binding["spatial"]) for binding in bindings))
    temporal_views = set.intersection(*(set(binding["temporal"]) for binding in bindings))
    references = list(dict.fromkeys(re.findall(r"([A-Za-z_][A-Za-z0-9_-]*)\s*\[([^\]]+)\]", formula)))
    selected_ids = list(dict.fromkeys(source_indicator_ids or []))
    if not selected_ids:
        raise ValueError("Source indicator IDs are required")
    # Syntax and field checks use empty typed frames; no values are committed.
    frames = {alias: selection["data"].iloc[0:0] for selection in selections
              for alias in selection.get("formula_table_aliases") or [selection["formula_table_name"]]}
    evaluate_formula(formula, frames)
    identifier = indicator_id or f"{traj_id}-CI-{hashlib.sha256(json.dumps([traj_id, name.casefold(), formula, sorted(selected_ids)], ensure_ascii=False).encode()).hexdigest()[:16]}"
    return {"indicatorID": identifier, "name": name, "description": description,
            "formula": formula, "type": "quantitative", "derived": True,
            "sourceIndicatorIds": selected_ids,
            "applicableStateIds": applicable_state_ids or [],
            "sourceFieldReferences": [{"table": table, "field": field} for table, field in references],
            "finestReachableSpatialLevel": capability["spatialGranularity"],
            "finestReachableTemporalLevel": capability["temporalGranularity"],
            "availableSpatialLevels": sorted(spatial_views),
            "availableTemporalLevels": sorted(temporal_views),
            "evaluationMode": "contextual", "creationSource": creation_source,
            "persistenceStatus": "temporary" if creation_source == "visualization" else "saved",
            "thematicScope": thematic_scope or [], "lineage": lineage or []}


def evaluate_context(definition, selections, hierarchy, *, spatial_level, temporal_level,
                     selected_codes=None, selection_level=None):
    """Evaluate the unchanged formula in the requested view/filter context."""
    capability = (definition["finestReachableSpatialLevel"], definition["finestReachableTemporalLevel"])
    if spatial_level not in ancestors(capability[0], hierarchy["spatial"]):
        raise ValueError(f"Unsupported finer spatial view: {spatial_level}")
    if temporal_level not in ancestors(capability[1], hierarchy["temporal"]):
        raise ValueError(f"Unsupported finer temporal view: {temporal_level}")
    if spatial_level not in definition.get("availableSpatialLevels", [capability[0]]):
        raise ValueError(f"Spatial level {spatial_level} has no valid source mapping")
    if temporal_level not in definition.get("availableTemporalLevels", [capability[1]]):
        raise ValueError(f"Temporal level {temporal_level} has no valid source mapping")
    _, bindings = resolve_derived_granularity(definition, selections, hierarchy)
    selected = set(selected_codes or [])
    by_source = []
    for binding in bindings:
        selection = binding["selection"]
        frame = selection["data"]
        if selected:
            filter_level = selection_level or spatial_level
            if filter_level not in binding["spatial"]:
                raise ValueError(f"Cannot apply {filter_level} filter to {selection['candidate_id']}")
            probe = {"spatialGranularity": filter_level, "temporalGranularity": temporal_level}
            keys = observation_keys(frame, binding, probe)
            frame = frame.iloc[[i for i, (unit, _) in enumerate(keys) if unit in selected]]
        keys = observation_keys(frame, binding, {"spatialGranularity": spatial_level,
                                                  "temporalGranularity": temporal_level})
        grouped = {}
        for i, key in enumerate(keys):
            grouped.setdefault(key, []).append(i)
        by_source.append((selection, frame, grouped))
    aliases = lambda selection: selection.get("formula_table_aliases") or [selection["formula_table_name"]]
    total_frames = {alias: frame for selection, frame, _ in by_source for alias in aliases(selection)}
    total = evaluate_formula(definition["formula"], total_frames) if all(not frame.empty for _, frame, _ in by_source) else float("nan")
    all_keys = set().union(*(set(grouped) for _, _, grouped in by_source))
    groups = []
    for spatial, temporal in sorted(all_keys):
        if any((spatial, temporal) not in grouped for _, _, grouped in by_source):
            continue
        frames = {alias: frame.iloc[grouped[(spatial, temporal)]]
                  for selection, frame, grouped in by_source for alias in aliases(selection)}
        value = evaluate_formula(definition["formula"], frames)
        groups.append({"code": spatial, "temporalValue": temporal, "value": None if pd.isna(value) else float(value),
                       "level": spatial_level})
    return {"value": None if pd.isna(total) else float(total), "groups": groups,
            "spatialLevel": spatial_level, "temporalLevel": temporal_level}


