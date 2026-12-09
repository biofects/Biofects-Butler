"""Home Assistant storage for Butler dashboard profiles and assignments."""

from __future__ import annotations

import asyncio
from collections.abc import Iterable, Mapping
from dataclasses import asdict, dataclass, replace
import logging
import re
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import (
    DASHBOARD_PROFILE_SCHEMA_VERSION,
    DASHBOARD_STORAGE_KEY,
    DASHBOARD_STORAGE_VERSION,
    DEFAULT_PROFILE_ID,
)
from .profiles import (
    DashboardProfile,
    ProfileValidationError,
    THEMES,
    parse_dashboard_profile,
    restore_display_theme,
)

_DISPLAY_ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{0,127}$")
VIEWPORT_CLASSES = frozenset({"compact", "medium", "expanded"})
_DISPLAY_EDITION_PRIORITY = {"free": 0, "paid": 1, "unified": 2}
MAX_FREE_DISPLAYS = 2

_LOGGER = logging.getLogger(__name__)

DEFAULT_PROFILE_PAYLOAD: dict[str, Any] = {
    "schema_version": 1,
    "profile_id": DEFAULT_PROFILE_ID,
    "name": "Default HUD",
    "default_screen_id": "home",
    "screens": [
        {
            "screen_id": "home",
            "title": "Home",
            "composition": "radial_command_overview",
            "sections": [
                {
                    "section_id": "overview",
                    "type": "status_overview",
                    "slot": "overview",
                },
                {
                    "section_id": "left_navigation",
                    "type": "orbital_menu",
                    "slot": "left_menu",
                },
                {
                    "section_id": "assistant",
                    "type": "entity_controls",
                    "slot": "reactor",
                },
                {
                    "section_id": "right_navigation",
                    "type": "orbital_menu",
                    "slot": "right_menu",
                },
                {"section_id": "media", "type": "media", "slot": "media"},
                {"section_id": "events", "type": "events", "slot": "events"},
            ],
        }
    ],
}


@dataclass(frozen=True, slots=True)
class DisplayRegistration:
    """Describe one Butler renderer without storing credentials."""

    display_id: str
    name: str
    model: str
    viewport_class: str
    renderer_schema_version: int
    edition: str = "free"
    device_key: str | None = None
    previous_display_id: str | None = None

    @property
    def supports_aurora(self) -> bool:
        """Return whether the client can render Biofects Aurora."""
        return self.edition != "free"

    def as_dict(self) -> dict[str, Any]:
        """Return a JSON-compatible registration payload."""
        payload = asdict(self)
        payload.pop("previous_display_id")
        if self.edition == "free":
            payload.pop("edition")
        return {key: value for key, value in payload.items() if value is not None}


class DashboardProfileStore:
    """Persist valid profile snapshots and display assignments in HA."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize an unloaded profile store."""
        self._store: Store[dict[str, Any]] = Store(
            hass, DASHBOARD_STORAGE_VERSION, DASHBOARD_STORAGE_KEY
        )
        self._profiles: dict[str, DashboardProfile] = {}
        self._displays: dict[str, DisplayRegistration] = {}
        self._assignments: dict[str, str] = {}
        self._display_themes: dict[str, str] = {}
        self._drafts: dict[str, DashboardProfile] = {}
        self._previous: dict[str, DashboardProfile] = {}
        self._mutation_lock = asyncio.Lock()

    @property
    def profiles(self) -> tuple[DashboardProfile, ...]:
        """Return the current valid profiles in stable ID order."""
        return tuple(self._profiles[key] for key in sorted(self._profiles))

    @property
    def drafts(self) -> tuple[DashboardProfile, ...]:
        return tuple(self._drafts[key] for key in sorted(self._drafts))

    @property
    def restorable_profile_ids(self) -> list[str]:
        return sorted(self._previous)

    @property
    def assignments(self) -> dict[str, str]:
        """Return a copy of current display-to-profile assignments."""
        return dict(self._assignments)

    @property
    def displays(self) -> tuple[DisplayRegistration, ...]:
        """Return registered displays in stable ID order."""
        return tuple(self._displays[key] for key in sorted(self._displays))

    @property
    def display_themes(self) -> dict[str, str]:
        """Return a copy of current display theme selections."""
        return dict(self._display_themes)

    def theme_for_display(self, display_id: str) -> str:
        """Resolve a display theme independently from its dashboard profile."""
        return self._display_themes.get(display_id, "butler_neon")

    async def async_load(self) -> None:
        """Load valid data and guarantee that the built-in profile exists."""
        self._profiles = {
            DEFAULT_PROFILE_ID: parse_dashboard_profile(DEFAULT_PROFILE_PAYLOAD)
        }
        self._displays = {}
        self._assignments = {}
        self._display_themes = {}
        self._drafts = {}
        self._previous = {}
        stored = await self._store.async_load()
        if not isinstance(stored, Mapping):
            return
        recovered = False
        rejected_profile = False
        display_aliases: dict[str, str] = {}

        profiles = stored.get("profiles")
        if isinstance(profiles, list):
            for payload in profiles:
                try:
                    profile = parse_dashboard_profile(payload)
                except (ProfileValidationError, TypeError) as err:
                    recovered = True
                    rejected_profile = True
                    _LOGGER.warning(
                        "Preserving dashboard storage after rejecting profile %r: %s",
                        payload.get("profile_id") if isinstance(payload, Mapping) else None,
                        err,
                    )
                    continue
                if (
                    profile.profile_id == "biofects_butler"
                    and profile.name == "Biofects Butler"
                ):
                    profile = replace(profile, name="Biofects Profile")
                    recovered = True
                self._profiles[profile.profile_id] = profile
                if payload != profile.as_dict():
                    recovered = True
        elif profiles is not None:
            recovered = True

        for key, destination in (("drafts", self._drafts), ("previous", self._previous)):
            records = stored.get(key, ())
            if not isinstance(records, list):
                continue
            for payload in records:
                try:
                    saved = parse_dashboard_profile(payload)
                except (ProfileValidationError, TypeError):
                    continue
                destination[saved.profile_id] = saved

        displays = stored.get("displays")
        if isinstance(displays, list):
            for payload in displays:
                try:
                    display = parse_display_registration(payload)
                except (ProfileValidationError, TypeError):
                    recovered = True
                    continue
                matches = _display_matches(self._displays.values(), display)
                physical_match = matches[0] if matches else None
                if physical_match is None:
                    self._displays[display.display_id] = display
                elif _DISPLAY_EDITION_PRIORITY[display.edition] > (
                    _DISPLAY_EDITION_PRIORITY[physical_match.edition]
                ):
                    del self._displays[physical_match.display_id]
                    self._displays[display.display_id] = display
                    for alias, canonical in display_aliases.items():
                        if canonical == physical_match.display_id:
                            display_aliases[alias] = display.display_id
                    display_aliases[physical_match.display_id] = display.display_id
                    recovered = True
                else:
                    if physical_match.display_id != display.display_id:
                        display_aliases[display.display_id] = physical_match.display_id
                    recovered = True
        elif displays is not None:
            recovered = True

        assignments = stored.get("assignments")
        if isinstance(assignments, Mapping):
            valid_assignments: dict[str, str] = {}
            for display_id, profile_id in assignments.items():
                canonical_id = display_aliases.get(display_id, display_id)
                if canonical_id in self._displays and profile_id in self._profiles:
                    if canonical_id not in valid_assignments or canonical_id == display_id:
                        valid_assignments[canonical_id] = profile_id
            self._assignments = valid_assignments
            if dict(assignments) != valid_assignments:
                recovered = True
        elif assignments is not None:
            recovered = True

        display_themes = stored.get("display_themes")
        if isinstance(display_themes, Mapping):
            valid_themes: dict[str, str] = {}
            for display_id, theme in display_themes.items():
                if not isinstance(theme, str):
                    continue
                theme = restore_display_theme(theme)
                canonical_id = display_aliases.get(display_id, display_id)
                if (
                    canonical_id in self._displays
                    and (theme in THEMES or theme == "robot_butler")
                    and (canonical_id not in valid_themes or canonical_id == display_id)
                ):
                    valid_themes[canonical_id] = (
                    "biofects_hud"
                    if theme == "robot_butler"
                    and self._displays[canonical_id].supports_aurora
                    else "butler_neon"
                    if theme in {"robot_butler", "biofects_hud"}
                    and not self._displays[canonical_id].supports_aurora
                    else theme
                )
            self._display_themes = valid_themes
            if dict(display_themes) != valid_themes:
                recovered = True
        elif display_themes is not None:
            recovered = True

        for display_id, profile_id in self._assignments.items():
            if display_id not in self._display_themes:
                self._display_themes[display_id] = self._profiles[profile_id].theme
                recovered = True

        if recovered and not rejected_profile:
            await self._async_save_snapshot(
                self._profiles, self._displays, self._assignments, self._display_themes
            )

    def get(self, profile_id: str) -> DashboardProfile | None:
        """Return one profile by ID."""
        return self._profiles.get(profile_id)

    def for_display(self, display_id: str) -> DashboardProfile:
        """Resolve an assigned profile or the built-in fallback."""
        profile_id = self._assignments.get(display_id, DEFAULT_PROFILE_ID)
        fallback = self._profiles[DEFAULT_PROFILE_ID]
        profile = self._profiles.get(profile_id, fallback)
        display = self._displays.get(display_id)
        return profile if display is None or display.renderer_schema_version >= profile.minimum_renderer_version else fallback

    async def async_save_draft(
        self, payload: Mapping[str, Any], expected_draft: Mapping[str, Any] | None = None,
        expected_published: Mapping[str, Any] | None = None,
    ) -> DashboardProfile:
        """Save a profile without changing what displays render."""
        profile = parse_dashboard_profile(payload)
        async with self._mutation_lock:
            if expected_published is not None:
                published = self._profiles.get(profile.profile_id)
                draft = self._drafts.get(profile.profile_id)
                if (published is None or published.as_dict() != expected_published
                        or (draft.as_dict() if draft else None) != expected_draft):
                    raise ProfileValidationError("The dashboard or saved draft changed. Reload and try again.")
            drafts = {**self._drafts, profile.profile_id: profile}
            await self._async_save_snapshot(
                self._profiles, self._displays, self._assignments, self._display_themes, drafts=drafts,
            )
            self._drafts = drafts
        return profile

    async def async_upsert(
        self, payload: Mapping[str, Any], expected: Mapping[str, Any] | None = None,
    ) -> DashboardProfile:
        """Validate, compare the editor revision, and publish one complete profile."""
        profile = parse_dashboard_profile(payload)
        async with self._mutation_lock:
            return await self._async_publish(profile, expected)

    async def async_restore(self, profile_id: str) -> DashboardProfile:
        """Republish the previous revision with the same compatibility guarantees."""
        async with self._mutation_lock:
            profile = self._previous.get(profile_id)
            if profile is None:
                raise ProfileValidationError("No previous revision is available")
            return await self._async_publish(profile, clear_draft=False)

    async def _async_publish(
        self, profile: DashboardProfile, expected: Mapping[str, Any] | None = None,
        *, clear_draft: bool = True,
    ) -> DashboardProfile:
        if profile.profile_id == DEFAULT_PROFILE_ID and profile.minimum_renderer_version > 1:
            raise ProfileValidationError("Duplicate the default profile before enabling Layout Center")
        current = self._profiles.get(profile.profile_id)
        if expected is not None and (current is None or current.as_dict() != expected):
            raise ProfileValidationError("The published profile changed. Reload it before publishing.")
        if any(
            assigned == profile.profile_id
            and display_id in self._displays
            and self._displays[display_id].renderer_schema_version < profile.minimum_renderer_version
            for display_id, assigned in self._assignments.items()
        ):
            raise ProfileValidationError("Update the assigned displays or save a duplicate for testing first")
        profiles = {**self._profiles, profile.profile_id: profile}
        previous = dict(self._previous)
        if current is not None and current != profile:
            previous[profile.profile_id] = current
        drafts = dict(self._drafts)
        if clear_draft:
            drafts.pop(profile.profile_id, None)
        await self._async_save_snapshot(
            profiles, self._displays, self._assignments, self._display_themes,
            drafts=drafts, previous=previous,
        )
        self._profiles, self._drafts, self._previous = profiles, drafts, previous
        return profile

    async def async_delete(self, profile_id: str) -> None:
        """Delete a non-default profile and clear its display assignments."""
        async with self._mutation_lock:
            if profile_id == DEFAULT_PROFILE_ID:
                raise ProfileValidationError(
                    "the built-in default profile cannot be deleted"
                )
            if profile_id not in self._profiles and profile_id not in self._drafts:
                raise ProfileValidationError(f"unknown profile {profile_id!r}")
            profiles = {
                stored_id: profile
                for stored_id, profile in self._profiles.items()
                if stored_id != profile_id
            }
            assignments = {
                display_id: assigned_profile_id
                for display_id, assigned_profile_id in self._assignments.items()
                if assigned_profile_id != profile_id
            }
            drafts = {key: value for key, value in self._drafts.items() if key != profile_id}
            previous = {key: value for key, value in self._previous.items() if key != profile_id}
            await self._async_save_snapshot(
                profiles, self._displays, assignments, self._display_themes,
                drafts=drafts, previous=previous,
            )
            self._profiles, self._assignments = profiles, assignments
            self._drafts, self._previous = drafts, previous

    async def async_register_display(
        self, payload: Mapping[str, Any]
    ) -> DisplayRegistration:
        """Validate and persist renderer capabilities for one display."""
        display = parse_display_registration(payload)
        async with self._mutation_lock:
            matches = _display_matches(self._displays.values(), display)
            preferred = max(
                matches,
                key=lambda registered: (
                    _DISPLAY_EDITION_PRIORITY[registered.edition],
                    registered.display_id == display.display_id,
                    registered.display_id == display.previous_display_id,
                    display.device_key is not None
                    and registered.device_key == display.device_key,
                ),
                default=None,
            )
            if preferred is not None:
                if _DISPLAY_EDITION_PRIORITY[preferred.edition] > _DISPLAY_EDITION_PRIORITY[
                    display.edition
                ]:
                    # An older client can reconnect without replacing the canonical row.
                    display = preferred
                elif display.edition == "unified":
                    # Keep saved assignments stable across APK packages and signing keys.
                    display = replace(
                        display,
                        display_id=preferred.display_id,
                        device_key=display.device_key or preferred.device_key,
                    )
                elif display.device_key is None:
                    keyed_match = next(
                        (registered for registered in matches if registered.device_key),
                        None,
                    )
                    if keyed_match is not None:
                        display = replace(
                            display,
                            display_id=keyed_match.display_id,
                            device_key=keyed_match.device_key,
                        )
            replacement_ids = [
                registered.display_id
                for registered in matches
                if registered.display_id != display.display_id
            ]
            remaining_displays = {
                display_id: registered
                for display_id, registered in self._displays.items()
                if display_id not in replacement_ids
            }
            if (
                display.edition == "free"
                and display.display_id not in remaining_displays
                and len(remaining_displays) >= MAX_FREE_DISPLAYS
                and not replacement_ids
            ):
                raise ProfileValidationError(
                    "This app version supports up to 2 devices. "
                    "Update Butler or delete an existing display before adding another."
                )
            displays = {**remaining_displays, display.display_id: display}
            assignments = {
                display_id: profile_id
                for display_id, profile_id in self._assignments.items()
                if display_id not in replacement_ids
            }
            display_themes = {
                display_id: theme
                for display_id, theme in self._display_themes.items()
                if display_id not in replacement_ids
            }
            if display.display_id not in assignments:
                inherited_profile = next(
                    (
                        self._assignments[display_id]
                        for display_id in replacement_ids
                        if display_id in self._assignments
                    ),
                    None,
                )
                if inherited_profile is not None:
                    assignments[display.display_id] = inherited_profile
            if display.display_id not in display_themes:
                inherited_theme = next(
                    (
                        self._display_themes[display_id]
                        for display_id in replacement_ids
                        if display_id in self._display_themes
                    ),
                    None,
                )
                if inherited_theme is not None:
                    display_themes[display.display_id] = inherited_theme
            await self._async_save_snapshot(
                self._profiles, displays, assignments, display_themes
            )
            self._displays = displays
            self._assignments = assignments
            self._display_themes = display_themes
        return display

    async def async_delete_display(self, display_id: str) -> None:
        """Delete a display and its profile and theme assignments."""
        async with self._mutation_lock:
            if not _valid_display_id(display_id):
                raise ProfileValidationError("display_id must be a lowercase ID")
            if display_id not in self._displays:
                raise ProfileValidationError(f"unknown display {display_id!r}")
            displays = {
                stored_id: display
                for stored_id, display in self._displays.items()
                if stored_id != display_id
            }
            assignments = {
                stored_id: profile_id
                for stored_id, profile_id in self._assignments.items()
                if stored_id != display_id
            }
            display_themes = {
                stored_id: theme
                for stored_id, theme in self._display_themes.items()
                if stored_id != display_id
            }
            await self._async_save_snapshot(
                self._profiles, displays, assignments, display_themes
            )
            self._displays = displays
            self._assignments = assignments
            self._display_themes = display_themes

    async def async_assign(
        self, display_id: str, profile_id: str, theme: str | None = None
    ) -> None:
        """Assign a profile and theme to a persistent display ID."""
        async with self._mutation_lock:
            if not _valid_display_id(display_id):
                raise ProfileValidationError("display_id must be a lowercase ID")
            if display_id not in self._displays:
                raise ProfileValidationError(f"unknown display {display_id!r}")
            if profile_id not in self._profiles:
                raise ProfileValidationError(f"unknown profile {profile_id!r}")
            if self._displays[display_id].renderer_schema_version < self._profiles[profile_id].minimum_renderer_version:
                raise ProfileValidationError("This profile requires a newer Butler display app")
            if theme is not None and theme not in THEMES:
                raise ProfileValidationError("display theme is unsupported")
            if (
                theme == "biofects_hud"
                and not self._displays[display_id].supports_aurora
            ):
                raise ProfileValidationError("Biofects Aurora requires a compatible Butler app")
            assignments = {**self._assignments, display_id: profile_id}
            display_themes = {
                **self._display_themes,
                display_id: theme or self.theme_for_display(display_id),
            }
            await self._async_save_snapshot(
                self._profiles, self._displays, assignments, display_themes
            )
            self._assignments = assignments
            self._display_themes = display_themes

    async def _async_save_snapshot(
        self,
        profiles: Mapping[str, DashboardProfile],
        displays: Mapping[str, DisplayRegistration],
        assignments: Mapping[str, str],
        display_themes: Mapping[str, str],
        *,
        drafts: Mapping[str, DashboardProfile] | None = None,
        previous: Mapping[str, DashboardProfile] | None = None,
    ) -> None:
        """Persist one complete valid snapshot."""
        saved_drafts = self._drafts if drafts is None else drafts
        saved_previous = self._previous if previous is None else previous
        saved_previous = {key: value for key, value in saved_previous.items() if key in profiles}
        await self._store.async_save(
            {
                "profiles": [profiles[key].as_dict() for key in sorted(profiles)],
                "displays": [displays[key].as_dict() for key in sorted(displays)],
                "assignments": dict(sorted(assignments.items())),
                "display_themes": dict(sorted(display_themes.items())),
                **({"drafts": [saved_drafts[k].as_dict() for k in sorted(saved_drafts)]} if saved_drafts else {}),
                **({"previous": [saved_previous[k].as_dict() for k in sorted(saved_previous)]} if saved_previous else {}),
            }
        )


def _display_matches(
    registered: Iterable[DisplayRegistration], incoming: DisplayRegistration
) -> list[DisplayRegistration]:
    displays = list(registered)
    identified = [
        display
        for display in displays
        if display.display_id in {incoming.display_id, incoming.previous_display_id}
        or (incoming.device_key is not None and incoming.device_key == display.device_key)
    ]
    if identified:
        return identified

    # Legacy installs can report different device keys after a signing-key change.
    # Two unified clients with different keys may be separate devices of the same model.
    fingerprint_matches = [
        display
        for display in displays
        if display.name == incoming.name
        and display.model == incoming.model
        and display.viewport_class == incoming.viewport_class
        and (display.edition != "unified" or incoming.edition != "unified")
    ]
    return fingerprint_matches if len(fingerprint_matches) == 1 else []


def _valid_display_id(value: Any) -> bool:
    return isinstance(value, str) and _DISPLAY_ID_PATTERN.fullmatch(value) is not None


def parse_display_registration(payload: Mapping[str, Any]) -> DisplayRegistration:
    """Validate one display registration payload."""
    if not isinstance(payload, Mapping):
        raise ProfileValidationError("display must be an object")
    expected = {
        "display_id",
        "name",
        "model",
        "viewport_class",
        "renderer_schema_version",
    }
    optional = {"edition", "device_key", "previous_display_id"}
    missing = expected - payload.keys()
    unknown = payload.keys() - expected - optional
    if missing:
        raise ProfileValidationError(
            f"display missing {', '.join(sorted(missing))}"
        )
    if unknown:
        raise ProfileValidationError(
            f"display has unknown {', '.join(sorted(unknown))}"
        )

    display_id = payload["display_id"]
    if not _valid_display_id(display_id):
        raise ProfileValidationError("display_id must be a lowercase ID")
    name = _display_text(payload["name"], "display.name", 80)
    model = _display_text(payload["model"], "display.model", 100)
    viewport_class = payload["viewport_class"]
    if viewport_class not in VIEWPORT_CLASSES:
        raise ProfileValidationError(
            "display.viewport_class must be compact, medium, or expanded"
        )
    renderer_schema_version = payload["renderer_schema_version"]
    if not isinstance(renderer_schema_version, int) or isinstance(
        renderer_schema_version, bool
    ) or not 1 <= renderer_schema_version <= 2:
        raise ProfileValidationError("display renderer schema version is unsupported")
    edition = payload.get("edition", "free")
    if not isinstance(edition, str) or edition not in _DISPLAY_EDITION_PRIORITY:
        raise ProfileValidationError("display.edition is unsupported")
    device_key = payload.get("device_key")
    if device_key is not None and not _valid_display_id(device_key):
        raise ProfileValidationError("display.device_key must be a lowercase ID")
    previous_display_id = payload.get("previous_display_id")
    if previous_display_id is not None and not _valid_display_id(
        previous_display_id
    ):
        raise ProfileValidationError(
            "display.previous_display_id must be a lowercase ID"
        )
    return DisplayRegistration(
        display_id=display_id,
        name=name,
        model=model,
        viewport_class=viewport_class,
        renderer_schema_version=renderer_schema_version,
        edition=edition,
        device_key=device_key,
        previous_display_id=previous_display_id,
    )


def _display_text(value: Any, path: str, maximum: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > maximum:
        raise ProfileValidationError(f"{path} must be 1 to {maximum} characters")
    return value.strip()