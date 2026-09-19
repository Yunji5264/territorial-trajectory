from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Optional


# ============================================================
# PREDEFINED TYPOLOGIES
# Reused by both Dataset metadata and Territorial Trajectory
# ============================================================

class Theme:
    def __init__(
        self,
        themeName: str,
        themeDescription: str,
        subThemes: Optional[List["Theme"]] = None
    ):
        self.themeName = themeName
        self.themeDescription = themeDescription
        self.subThemes = subThemes if subThemes is not None else []

    def to_dict(self) -> Dict[str, Any]:
        return {
            "themeName": self.themeName,
            "themeDescription": self.themeDescription,
            "subThemes": [
                theme.to_dict()
                for theme in self.subThemes
            ]
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Theme":
        sub_themes = [
            cls.from_dict(theme)
            for theme in data.get("subThemes", [])
        ]

        return cls(
            themeName=data["themeName"],
            themeDescription=data.get("themeDescription", ""),
            subThemes=sub_themes
        )


class SpatialLevel:
    def __init__(
        self,
        spatialLevel: str,
        coarserLevels: Optional[List["SpatialLevel"]] = None
    ):
        self.spatialLevel = spatialLevel
        self.coarserLevels = (
            coarserLevels
            if coarserLevels is not None
            else []
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "spatialLevel": self.spatialLevel,
            "coarserLevels": [
                level.spatialLevel
                for level in self.coarserLevels
            ]
        }

    @classmethod
    def from_dict(
        cls,
        data: Dict[str, Any]
    ) -> "SpatialLevel":
        return cls(
            spatialLevel=data["spatialLevel"]
        )


class TemporalLevel:
    def __init__(
        self,
        temporalLevel: str,
        coarserLevels: Optional[List["TemporalLevel"]] = None
    ):
        self.temporalLevel = temporalLevel
        self.coarserLevels = (
            coarserLevels
            if coarserLevels is not None
            else []
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "temporalLevel": self.temporalLevel,
            "coarserLevels": [
                level.temporalLevel
                for level in self.coarserLevels
            ]
        }

    @classmethod
    def from_dict(
        cls,
        data: Dict[str, Any]
    ) -> "TemporalLevel":
        return cls(
            temporalLevel=data["temporalLevel"]
        )


# ============================================================
# ENUMERATIONS
# ============================================================

class TrajectoryType(Enum):
    NATURAL = "natural"
    CUSTOMIZED = "customized"


class IndicatorType(Enum):
    QUANTITATIVE = "quantitative"
    QUALITATIVE = "qualitative"


# ============================================================
# SCOPE
# ============================================================

class SpatialScope:
    def __init__(
        self,
        spatialValue: Optional[List[str]],
        spatialScopeZone: Optional[Any],
        spatialScopeLevel: SpatialLevel
    ):
        self.spatialValue = (
            spatialValue
            if spatialValue is not None
            else []
        )

        self.spatialScopeZone = spatialScopeZone
        self.spatialScopeLevel = spatialScopeLevel

    def to_dict(self) -> Dict[str, Any]:
        return {
            "spatialValue": self.spatialValue,
            "spatialScopeZone": self.spatialScopeZone,
            "spatialScopeLevel":
                self.spatialScopeLevel.spatialLevel
                if self.spatialScopeLevel
                else None
        }


class TimePeriod:
    def __init__(
        self,
        startTime: str,
        endTime: str
    ):
        self.startTime = startTime
        self.endTime = endTime

    def to_dict(self) -> Dict[str, Any]:
        return {
            "startTime": self.startTime,
            "endTime": self.endTime
        }

    @classmethod
    def from_dict(
        cls,
        data: Dict[str, Any]
    ) -> "TimePeriod":
        return cls(
            startTime=data["startTime"],
            endTime=data["endTime"]
        )


class TemporalScope:
    def __init__(
        self,
        timePeriods: List[TimePeriod],
        temporalScopeLevel: TemporalLevel,
        timeInterval: Optional[Dict[str, Any]] = None
    ):
        if not timePeriods:
            raise ValueError(
                "TemporalScope must contain "
                "at least one TimePeriod."
            )

        self.timePeriods = timePeriods
        self.temporalScopeLevel = temporalScopeLevel
        self.timeInterval = timeInterval or {
            "unit": temporalScopeLevel.temporalLevel if temporalScopeLevel else None,
            "value": 1,
        }

    def to_dict(self) -> Dict[str, Any]:
        return {
            "timePeriods": [
                period.to_dict()
                for period in self.timePeriods
            ],
            "temporalScopeLevel":
                self.temporalScopeLevel.temporalLevel
                if self.temporalScopeLevel
                else None,
            "timeInterval": self.timeInterval,
        }


class Scope:
    def __init__(
        self,
        spatialScope: SpatialScope,
        temporalScope: TemporalScope,
        themes: List[Theme]
    ):
        if not themes:
            raise ValueError(
                "Scope must contain at least one Theme."
            )

        self.spatialScope = spatialScope
        self.temporalScope = temporalScope
        self.themes = themes

    def to_dict(self) -> Dict[str, Any]:
        return {
            "spatialScope":
                self.spatialScope.to_dict(),

            "temporalScope":
                self.temporalScope.to_dict(),

            "themes": [
                theme.to_dict()
                for theme in self.themes
            ]
        }


# ============================================================
# DESCRIPTIVE ATTRIBUTES
# ============================================================

class Attribute:
    def __init__(
        self,
        name: str,
        description: str
    ):
        self.name = name
        self.description = description

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description
        }


class SpatialAttribute(Attribute):
    def __init__(
        self,
        name: str,
        description: str,
        spatialLevel: SpatialLevel
    ):
        super().__init__(
            name,
            description
        )

        self.spatialLevel = spatialLevel

    def to_dict(self) -> Dict[str, Any]:
        data = super().to_dict()

        data["spatialLevel"] = (
            self.spatialLevel.spatialLevel
            if self.spatialLevel
            else None
        )

        return data


class TemporalAttribute(Attribute):
    def __init__(
        self,
        name: str,
        description: str,
        temporalLevel: TemporalLevel
    ):
        super().__init__(
            name,
            description
        )

        self.temporalLevel = temporalLevel

    def to_dict(self) -> Dict[str, Any]:
        data = super().to_dict()

        data["temporalLevel"] = (
            self.temporalLevel.temporalLevel
            if self.temporalLevel
            else None
        )

        return data


class ThematicAttribute(Attribute):
    def __init__(
        self,
        name: str,
        description: str,
        theme: Theme
    ):
        super().__init__(
            name,
            description
        )

        self.theme = theme

    def to_dict(self) -> Dict[str, Any]:
        data = super().to_dict()

        data["theme"] = (
            self.theme.to_dict()
            if self.theme
            else None
        )

        return data


# ============================================================
# GRANULARITY
# ============================================================

class Granularity:
    def __init__(
        self,
        spatialGranularity: SpatialLevel,
        temporalGranularity: TemporalLevel
    ):
        self.spatialGranularity = spatialGranularity
        self.temporalGranularity = temporalGranularity

    def to_dict(self) -> Dict[str, Any]:
        return {
            "spatialGranularity":
                self.spatialGranularity.spatialLevel
                if self.spatialGranularity
                else None,

            "temporalGranularity":
                self.temporalGranularity.temporalLevel
                if self.temporalGranularity
                else None
        }


# ============================================================
# INDICATOR
# ============================================================

class Indicator:
    def __init__(
        self,
        name: str,
        formula: str,
        indicatorType: IndicatorType,
        granularity: Granularity,
        aggregation: Optional[str] = None,
        derived: bool = False,
        lineage: Optional[List[Dict[str, Any]]] = None,
        sourceCandidateId: Optional[str] = None,
        thematicScope: Optional[List[str]] = None,
    ):
        self.name = name
        self.formula = formula
        self.type = indicatorType
        self.granularity = granularity
        self.aggregation = aggregation
        self.derived = derived
        self.lineage = lineage if lineage is not None else []
        self.sourceCandidateId = sourceCandidateId
        self.thematicScope = thematicScope if thematicScope is not None else []

    def to_dict(self) -> Dict[str, Any]:
        data = {
            "name": self.name,

            "formula": self.formula,

            "type": self.type.value,

            "granularity":
                self.granularity.to_dict()
        }
        if self.aggregation is not None:
            data["aggregation"] = self.aggregation
        if self.derived:
            data["derived"] = True
        if self.lineage:
            data["lineage"] = self.lineage
        if self.sourceCandidateId is not None:
            data["sourceCandidateId"] = self.sourceCandidateId
        if self.thematicScope:
            data["thematicScope"] = self.thematicScope
        return data


# ============================================================
# STATE
# ============================================================

class State:
    def __init__(
        self,
        stateID: str,
        stateScope: Scope,
        attributes: Optional[List[Attribute]] = None,
        indicators: Optional[List[Indicator]] = None
    ):
        self.stateID = stateID
        self.stateScope = stateScope

        self.attributes = (
            attributes
            if attributes is not None
            else []
        )

        self.indicators = (
            indicators
            if indicators is not None
            else []
        )

        if len(self.indicators) < 1:
            raise ValueError(
                "State must contain at least one Indicator."
            )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "stateID": self.stateID,

            "stateScope":
                self.stateScope.to_dict(),

            "attributes": [
                attribute.to_dict()
                for attribute in self.attributes
            ],

            "indicators": [
                indicator.to_dict()
                for indicator in self.indicators
            ]
        }


# ============================================================
# TRAJECTORY
# ============================================================

class Trajectory:
    def __init__(
        self,
        trajID: str,
        trajectoryType: TrajectoryType,
        analyticalPath: str,
        states: List[State],
        timeInterval: Optional[Dict[str, Any]] = None
    ):
        if len(states) < 2:
            raise ValueError(
                "Trajectory must contain "
                "at least two States."
            )

        self.trajID = trajID
        self.type = trajectoryType
        self.analyticalPath = analyticalPath
        self.timeInterval = timeInterval

        # Python list preserves the ordering
        # of territorial states
        self.states = states

    def to_dict(self) -> Dict[str, Any]:
        data = {
            "trajID": self.trajID,

            "type": self.type.value,

            "analyticalPath": self.analyticalPath.value,

            "states": [
                state.to_dict()
                for state in self.states
            ]
        }
        if self.timeInterval is not None:
            data["timeInterval"] = self.timeInterval
        return data
