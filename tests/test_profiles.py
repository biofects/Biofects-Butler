"""Tests for the versioned dashboard profile contract."""

from __future__ import annotations

import importlib
from copy import deepcopy

import pytest

pytestmark = pytest.mark.usefixtures("websocket_modules")


def valid_profile() -> dict:
    """Return a representative v1 dashboard profile."""
    return {
        "schema_version": 1,
        "profile_id": "kitchen_tablet",
        "name": "Kitchen Tablet",
        "default_screen_id": "home",
        "screens": [
            {
                "screen_id": "home",
                "title": "Home",
                "composition": "radial_command_overview",
                "sections": [
                    {
                        "section_id": "home_overview",
                        "type": "status_overview",
                        "slot": "overview",
                        "title": "Indoor Climate",
                        "bindings": [
                            {
                                "kind": "entity",
                                "target_id": "sensor.kitchen_temperature",
                                "name": "Kitchen Comfort",
                                "icon": "mdi:thermometer-lines",
                                "display_attributes": ["state", "last_updated"],
                            }
                        ],
                    },
                    {
                        "section_id": "home_left_menu",
                        "type": "orbital_menu",
                        "slot": "left_menu",
                        "actions": [
                            {
                                "gesture": "tap",
                                "type": "navigate",
                                "target_id": "climate",
                            },
                        ],
                    },
                    {
                        "section_id": "home_reactor",
                        "type": "entity_controls",
                        "slot": "reactor",
                    },
                    {
                        "section_id": "home_right_menu",
                        "type": "orbital_menu",
                        "slot": "right_menu",
                    },
                    {"section_id": "home_media", "type": "media", "slot": "media"},
                    {"section_id": "home_events", "type": "events", "slot": "events"},
                ],
            },
            {
                "screen_id": "climate",
                "title": "Climate",
                "composition": "focused_control",
                "font_scale": 135,
                "sections": [
                    {
                        "section_id": "climate_core",
                        "type": "climate",
                        "slot": "core",
                        "bindings": [
                            {"kind": "entity", "target_id": "climate.downstairs"}
                        ],
                        "actions": [
                            {
                                "gesture": "tap",
                                "type": "call_service",
                                "target_id": "climate.downstairs",
                                "domain": "climate",
                                "service": "set_temperature",
                                "data": {"temperature": 72},
                            }
                        ],
                    }
                ],
            },
        ],
    }


def test_round_trips_screen_font_scale() -> None:
    """Per-screen text scaling survives profile validation and serialization."""
    module = load_profiles_module()
    profile = module.parse_dashboard_profile(valid_profile())

    assert profile.screens[0].font_scale == 100
    assert profile.screens[1].font_scale == 135
    assert profile.as_dict()["screens"][1]["font_scale"] == 135


def test_rejects_screen_font_scale_outside_supported_range() -> None:
    """Extreme text scales cannot create unusable dashboard layouts."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][1]["font_scale"] = 200

    with pytest.raises(module.ProfileValidationError, match="font_scale"):
        module.parse_dashboard_profile(payload)


def legacy_v0_profile() -> dict:
    """Return the documented pre-release profile shape."""
    return {
        "version": 0,
        "id": "kitchen_tablet",
        "name": "Kitchen Tablet",
        "default_screen": "home",
        "screens": [
            {
                "id": "home",
                "title": "Home",
                "layout": "focused_control",
                "sections": [
                    {
                        "id": "climate_core",
                        "type": "climate",
                        "region": "core",
                        "entities": ["climate.downstairs"],
                    }
                ],
            }
        ],
    }


def load_profiles_module():
    """Import the contract without requiring a Home Assistant runtime."""
    return importlib.import_module("custom_components.biofects_butler.profiles")


def test_profile_round_trip() -> None:
    """Parse a complete profile into immutable typed models and back to JSON."""
    module = load_profiles_module()

    profile = module.parse_dashboard_profile(valid_profile())

    assert profile.profile_id == "kitchen_tablet"
    assert profile.screens[1].sections[0].actions[0].service == "set_temperature"
    assert profile.as_dict() == valid_profile()


def test_calendar_list_week_round_trips() -> None:
    """Calendar presentation remains display metadata while HA owns event data."""
    module = load_profiles_module()
    payload = valid_profile()
    events = payload["screens"][0]["sections"][-1]
    events["initial_view"] = "listWeek"
    events["bindings"] = [{"kind": "entity", "target_id": "calendar.tfam_calendar"}]

    profile = module.parse_dashboard_profile(payload)

    parsed_events = profile.screens[0].sections[-1]
    assert parsed_events.initial_view == "listWeek"
    assert profile.as_dict() == payload


def test_multi_entity_card_round_trips() -> None:
    """One card can group related entities while retaining a primary target."""
    module = load_profiles_module()
    payload = valid_profile()
    binding = payload["screens"][0]["sections"][0]["bindings"][0]
    binding["entity_ids"] = [
        "sensor.kitchen_temperature",
        "sensor.kitchen_humidity",
        "binary_sensor.kitchen_window",
    ]

    profile = module.parse_dashboard_profile(payload)

    parsed = profile.screens[0].sections[0].bindings[0]
    assert parsed.entity_ids == tuple(binding["entity_ids"])
    assert profile.as_dict() == payload


def test_recipe_browser_round_trips() -> None:
    """Recipe helper entities can be configured as one native full-page panel."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"].append(
        {
            "screen_id": "recipes",
            "title": "Recipes",
            "composition": "full_page",
            "sections": [
                {
                    "section_id": "recipes_full_page",
                    "type": "recipe_browser",
                    "slot": "full_page",
                    "title": "Recipes",
                    "default_image": "/local/images/recipe-default.jpg",
                    "bindings": [
                        {"kind": "entity", "target_id": "sensor.recipe_search_results", "role": "recipe_results"},
                        {"kind": "entity", "target_id": "input_text.recipe_search_query", "role": "recipe_search"},
                        {"kind": "entity", "target_id": "input_text.recipe_selected_id", "role": "recipe_selected"},
                        {"kind": "entity", "target_id": "sensor.selected_recipe", "role": "recipe_detail"},
                    ],
                }
            ],
        }
    )

    profile = module.parse_dashboard_profile(payload)

    recipes = profile.screens[-1].sections[0]
    assert recipes.section_type == "recipe_browser"
    assert recipes.default_image == "/local/images/recipe-default.jpg"
    assert profile.as_dict() == payload


def test_legacy_holographic_theme_is_accepted_but_not_serialized() -> None:
    """A legacy profile theme remains available for display migration only."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = "holographic_interface"

    profile = module.parse_dashboard_profile(payload)

    assert profile.theme == "holographic_interface"
    assert "theme" not in profile.as_dict()


def test_biofects_hud_theme_is_accepted() -> None:
    """The Biofects Aurora presentation is assignable as the third theme."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = "biofects_hud"

    profile = module.parse_dashboard_profile(payload)

    assert profile.theme == "biofects_hud"


def test_robot_butler_theme_is_rejected() -> None:
    """The retired Robot presentation cannot be newly assigned."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = "robot_butler"

    with pytest.raises(module.ProfileValidationError, match="profile.theme"):
        module.parse_dashboard_profile(payload)


def test_greeting_weather_entity_round_trips() -> None:
    """A profile can select a Home Assistant weather source for its greeting."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["greeting_weather_entity_id"] = "weather.home"

    profile = module.parse_dashboard_profile(payload)

    assert profile.greeting_weather_entity_id == "weather.home"
    assert profile.as_dict() == payload


def test_greeting_weather_entity_rejects_other_domains() -> None:
    """Greeting weather must come from a Home Assistant weather provider."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["greeting_weather_entity_id"] = "sensor.outdoor_temperature"

    with pytest.raises(module.ProfileValidationError, match="weather entity"):
        module.parse_dashboard_profile(payload)


def test_migrates_v0_without_mutating_source() -> None:
    """Known historical names migrate to canonical v1 before validation."""
    module = load_profiles_module()
    payload = legacy_v0_profile()
    original = legacy_v0_profile()

    profile = module.parse_dashboard_profile(payload)

    assert payload == original
    assert profile.schema_version == 1
    assert profile.default_screen_id == "home"
    assert profile.screens[0].sections[2].slot == "reactor"
    assert profile.screens[0].sections[2].bindings[0].target_id == (
        "climate.downstairs"
    )


def test_binding_icon_override_round_trips() -> None:
    """Dashboard-specific MDI icons survive strict parsing and serialization."""
    module = load_profiles_module()

    profile = module.parse_dashboard_profile(valid_profile())

    binding = profile.screens[0].sections[0].bindings[0]
    assert binding.name == "Kitchen Comfort"
    assert binding.icon == "mdi:thermometer-lines"
    assert binding.display_attributes == ("state", "last_updated")
    assert profile.as_dict()["screens"][0]["sections"][0]["bindings"][0]["icon"] == "mdi:thermometer-lines"
    assert profile.as_dict()["screens"][0]["sections"][0]["title"] == "Indoor Climate"


def test_binding_graph_type_round_trips() -> None:
    """Native graph presentation can be selected per entity card."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][0]["bindings"][0]["graph_type"] = "gauge"
    payload["screens"][0]["sections"][0]["bindings"][0]["role"] = "weather_source"

    profile = module.parse_dashboard_profile(payload)

    assert profile.screens[0].sections[0].bindings[0].graph_type == "gauge"
    assert profile.screens[0].sections[0].bindings[0].role == "weather_source"
    assert profile.as_dict()["screens"][0]["sections"][0]["bindings"][0]["graph_type"] == "gauge"
    assert profile.as_dict()["screens"][0]["sections"][0]["bindings"][0]["role"] == "weather_source"


def test_binding_lovelace_presentation_round_trips() -> None:
    module = load_profiles_module()
    payload = valid_profile()
    binding = payload["screens"][0]["sections"][0]["bindings"][0]
    binding["group"] = "Zone Controls"
    binding["display_mode"] = "tile"

    profile = module.parse_dashboard_profile(payload)
    parsed = profile.screens[0].sections[0].bindings[0]

    assert parsed.group == "Zone Controls"
    assert parsed.display_mode == "tile"
    assert profile.as_dict()["screens"][0]["sections"][0]["bindings"][0] == binding


def test_call_service_source_id_round_trips() -> None:
    module = load_profiles_module()
    payload = valid_profile()
    action = {
        "gesture": "tap",
        "type": "call_service",
        "source_id": "switch.hose_timer",
        "target_id": "automation.ac_cooler",
        "domain": "automation",
        "service": "trigger",
        "data": {"skip_condition": True},
    }
    payload["screens"][0]["sections"][0]["actions"] = [action]

    profile = module.parse_dashboard_profile(payload)
    parsed = profile.screens[0].sections[0].actions[0]

    assert parsed.source_id == "switch.hose_timer"
    assert profile.as_dict()["screens"][0]["sections"][0]["actions"][0] == action


def test_freeform_panel_and_card_presentation_round_trip() -> None:
    module = load_profiles_module()
    payload = valid_profile()
    screen = deepcopy(payload["screens"][0])
    screen.update({"screen_id": "lighting", "title": "Lighting"})
    payload["screens"].append(screen)
    screen["composition"] = "freeform_grid"
    section = screen["sections"][0]
    section.update({"slot": "panel_lighting", "type": "assistant", "column_span": 3, "row_span": 2})
    binding = section["bindings"][0]
    binding.update({"display_mode": "tile", "card_width": 2, "card_height": 2, "card_shape": "rounded"})

    profile = module.parse_dashboard_profile(payload)
    parsed_section = profile.screens[2].sections[0]
    parsed_binding = parsed_section.bindings[0]

    assert (parsed_section.column_span, parsed_section.row_span) == (3, 2)
    assert (parsed_binding.card_width, parsed_binding.card_height, parsed_binding.card_shape) == (2, 2, "rounded")
    assert profile.as_dict()["screens"][2] == screen


def test_weather_forecast_type_round_trips() -> None:
    """Weather sections retain a supported forecast mode."""
    module = load_profiles_module()
    payload = valid_profile()
    section = payload["screens"][0]["sections"][0]
    section["type"] = "weather"
    section["forecast_type"] = "hourly"

    profile = module.parse_dashboard_profile(payload)

    assert profile.screens[0].sections[0].forecast_type == "hourly"
    assert profile.as_dict()["screens"][0]["sections"][0]["forecast_type"] == "hourly"


def test_weather_forecast_type_rejects_unknown_value() -> None:
    """Weather forecast modes must match Home Assistant's API values."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][0]["forecast_type"] = "weekly"

    with pytest.raises(module.ProfileValidationError, match="forecast_type"):
        module.parse_dashboard_profile(payload)


def test_quick_command_button_round_trips() -> None:
    """Custom command appearance and service calls remain profile-owned."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][0]["actions"] = [{
        "gesture": "tap",
        "type": "call_service",
        "domain": "script",
        "service": "dinner_time",
        "name": "Dinner Time",
        "icon": "mdi:food",
        "icon_height": 70,
        "color": "#29B6F6",
        "active_color": "#66FF99",
        "role": "form_submit",
        "active_states": ["on", "playing"],
        "data": {"announce": True},
    }]

    profile = module.parse_dashboard_profile(payload)
    action = profile.screens[0].sections[0].actions[0]

    assert action.name == "Dinner Time"
    assert action.icon == "mdi:food"
    assert action.icon_height == 70
    assert action.role == "form_submit"
    serialized_action = profile.as_dict()["screens"][0]["sections"][0]["actions"][0]
    assert "color" not in serialized_action
    assert "active_color" not in serialized_action
    assert "active_states" not in serialized_action
    assert action.data == {"announce": True}


def test_calendar_form_section_round_trips() -> None:
    """Calendar forms are explicit profile-owned panels."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][1]["sections"][0]["type"] = "calendar_form"
    payload["screens"][1]["sections"][0].update({
        "popup_style": "projector", "popup_width": 64, "popup_max_width": 800,
        "popup_max_height": 640, "content_scale": 90,
        "projection_color": "#00CCFF", "projection_origin": 20,
        "projection_strength": 25,
    })

    profile = module.parse_dashboard_profile(payload)

    assert profile.screens[1].sections[0].section_type == "calendar_form"
    assert profile.screens[1].sections[0].popup_style == "projector"
    assert profile.screens[1].sections[0].projection_strength == 25


def test_quick_command_allows_blank_optional_target() -> None:
    """An untouched optional target field is treated as absent."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][0]["actions"] = [{
        "gesture": "tap",
        "type": "call_service",
        "domain": "script",
        "service": "dinner_time",
        "target_id": "",
        "name": "Dinner Time",
    }]

    action = module.parse_dashboard_profile(payload).screens[0].sections[0].actions[0]

    assert action.target_id is None


def test_home_panel_preserves_quick_commands_type() -> None:
    """Home normalization does not discard a user-selected panel renderer."""
    module = load_profiles_module()
    payload = valid_profile()
    media = next(section for section in payload["screens"][0]["sections"] if section["slot"] == "media")
    media["type"] = "quick_commands"

    saved = module.parse_dashboard_profile(payload).as_dict()

    saved_media = next(section for section in saved["screens"][0]["sections"] if section["slot"] == "media")
    assert saved_media["type"] == "quick_commands"


def test_media_event_headings_round_trip() -> None:
    """Home media and event panels retain independent headings."""
    module = load_profiles_module()
    payload = valid_profile()
    media = payload["screens"][0]["sections"][-2]
    events = payload["screens"][0]["sections"][-1]
    media["title"] = "Now Playing"
    events["title"] = "Family Calendar"

    saved = module.parse_dashboard_profile(payload).as_dict()["screens"][0]["sections"]

    assert saved[-2]["title"] == "Now Playing"
    assert saved[-1]["title"] == "Family Calendar"


def test_panel_height_and_removed_panels_round_trip() -> None:
    """Panel presentation and intentional removal survive normalization."""
    module = load_profiles_module()
    payload = valid_profile()
    home = payload["screens"][0]
    home["sections"] = [home["sections"][0]]
    home["sections"][0]["panel_height"] = "full_height"

    saved = module.parse_dashboard_profile(payload).as_dict()["screens"][0]["sections"]

    assert len(saved) == 1
    assert saved[0]["slot"] == "overview"
    assert saved[0]["panel_height"] == "full_height"


def test_empty_dashboard_round_trips() -> None:
    """Removing every panel leaves an editable empty dashboard."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"] = []

    saved = module.parse_dashboard_profile(payload).as_dict()

    assert saved["screens"][0]["sections"] == []


def test_adds_primary_home_to_existing_profile() -> None:
    """Older profiles gain an editable Home overview without losing pages."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"] = payload["screens"][1:]
    payload["default_screen_id"] = "climate"

    profile = module.parse_dashboard_profile(payload)

    assert profile.default_screen_id == "home"
    assert [screen.screen_id for screen in profile.screens] == ["home", "climate"]
    assert profile.screens[0].composition == "radial_command_overview"
    assert len(profile.screens[0].sections) == 6


def test_normalizes_existing_home_without_losing_card_data() -> None:
    """A valid custom Home becomes fixed while its editable card data survives."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0] = {
        "screen_id": "home",
        "title": "My Dashboard",
        "composition": "focused_control",
        "sections": [
            {
                "section_id": "custom_core",
                "type": "climate",
                "slot": "core",
                "bindings": [
                    {
                        "kind": "entity",
                        "target_id": "climate.downstairs",
                        "icon": "mdi:hvac",
                        "display_attributes": ["climate_current"],
                    }
                ],
                "actions": [
                    {
                        "gesture": "tap",
                        "type": "activate",
                        "target_id": "script.good_night",
                    }
                ],
            }
        ],
    }

    profile = module.parse_dashboard_profile(payload)

    home = profile.screens[0]
    reactor = home.sections[2]
    assert home.title == "My Dashboard"
    assert home.composition == "radial_command_overview"
    assert [section.slot for section in home.sections] == [
        "overview", "left_menu", "reactor", "right_menu", "media", "events"
    ]
    assert reactor.bindings[0].icon == "mdi:hvac"
    assert reactor.bindings[0].display_attributes == ("climate_current",)
    assert reactor.actions[0].target_id == "script.good_night"


def test_normalizes_home_sidebar_blueprint_actions() -> None:
    """Home sidebars retain only five ordered tap-navigation entries."""
    module = load_profiles_module()
    payload = valid_profile()
    left_menu = payload["screens"][0]["sections"][1]
    left_menu["actions"] = [
        {"gesture": "hold", "type": "navigate", "target_id": "climate"}
        for _ in range(6)
    ] + [
        {"gesture": "tap", "type": "activate", "target_id": "script.good_night"}
    ]

    profile = module.parse_dashboard_profile(payload)

    actions = profile.screens[0].sections[1].actions
    assert len(actions) == 5
    assert all(action.action_type == "navigate" for action in actions)
    assert all(action.gesture == "tap" for action in actions)


def test_legacy_home_assistant_card_settings_are_discarded() -> None:
    """Profiles saved during card-host support migrate back to native pages."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][1].update(
        ha_dashboard_path="lovelace",
        ha_view_path="climate",
        ha_card_scale=85,
    )

    profile = module.parse_dashboard_profile(payload)

    saved_screen = profile.as_dict()["screens"][1]
    assert saved_screen["screen_id"] == "climate"
    assert "ha_dashboard_path" not in saved_screen
    assert "ha_view_path" not in saved_screen
    assert "ha_card_scale" not in saved_screen


def test_rejects_newer_and_unversioned_profiles() -> None:
    """Unknown future or ambiguous profiles never replace current data."""
    module = load_profiles_module()
    future = valid_profile()
    future["schema_version"] = 2
    unversioned = valid_profile()
    del unversioned["schema_version"]

    with pytest.raises(module.ProfileMigrationError, match="newer than supported"):
        module.parse_dashboard_profile(future)
    with pytest.raises(module.ProfileMigrationError, match="version is required"):
        module.parse_dashboard_profile(unversioned)


def test_migrated_profile_still_requires_strict_v1_content() -> None:
    """Migration translates known fields but cannot bypass v1 validation."""
    module = load_profiles_module()
    payload = legacy_v0_profile()
    payload["screens"][0]["sections"][0]["type"] = "custom_html"

    with pytest.raises(module.ProfileValidationError, match="type"):
        module.parse_dashboard_profile(payload)


@pytest.mark.parametrize(
    ("mutate", "message"),
    [
        (lambda profile: profile.update(schema_version=2), "schema_version"),
        (lambda profile: profile.update(injected_css="cyan"), "unknown"),
        (
            lambda profile: profile["screens"][0].update(composition="freeform"),
            "composition",
        ),
        (
            lambda profile: profile["screens"][0]["sections"][0].update(
                slot="absolute_pixels"
            ),
            "slot",
        ),
        (
            lambda profile: profile["screens"][0]["sections"][0].update(
                type="custom_html"
            ),
            "type",
        ),
    ],
)
def test_rejects_unsupported_contract(mutate, message: str) -> None:
    """Reject version, styling, composition, slot, and renderer injection."""
    module = load_profiles_module()
    payload = valid_profile()
    mutate(payload)

    with pytest.raises(module.ProfileValidationError, match=message):
        module.parse_dashboard_profile(payload)


def test_rejects_duplicate_slots() -> None:
    """A composition slot can host only one section."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][1]["slot"] = "overview"

    with pytest.raises(module.ProfileValidationError, match="duplicate.*slots"):
        module.parse_dashboard_profile(payload)


def test_accepts_full_page_composition() -> None:
    """A full-page dashboard contains one panel spanning the content body."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][1].update(
        composition="full_page",
        sections=[
            {
                "section_id": "climate_full_page",
                "type": "climate",
                "slot": "full_page",
                "bindings": [
                    {"kind": "entity", "target_id": "climate.downstairs"}
                ],
            }
        ],
    )

    profile = module.parse_dashboard_profile(payload)

    assert profile.screens[1].composition == "full_page"
    assert profile.screens[1].sections[0].slot == "full_page"


def test_rejects_unknown_navigation_target() -> None:
    """Navigation actions must resolve within the same atomic profile."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][1]["actions"][0]["target_id"] = "missing"

    with pytest.raises(module.ProfileValidationError, match="unknown screen"):
        module.parse_dashboard_profile(payload)


def test_rejects_activation_for_unapproved_domain() -> None:
    """Activate actions are limited to scenes, scripts, and automations."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][1]["actions"][0] = {
        "gesture": "tap",
        "type": "activate",
        "target_id": "lock.front_door",
    }

    with pytest.raises(module.ProfileValidationError, match="scene, script"):
        module.parse_dashboard_profile(payload)


def test_rejects_non_json_service_data() -> None:
    """Service payloads cannot contain executable or process-local objects."""
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][1]["sections"][0]["actions"][0]["data"] = {
        "callback": object()
    }

    with pytest.raises(module.ProfileValidationError, match="JSON-compatible"):
        module.parse_dashboard_profile(payload)


@pytest.mark.parametrize("layout", ["theme_default", "console", "orbital", "observatory", "wings", "companion"])
def test_command_layout_round_trip(layout):
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["command_layout"] = layout
    profile = module.parse_dashboard_profile(payload)
    assert profile.screens[0].command_layout == layout
    assert module.parse_dashboard_profile(profile.as_dict()).screens[0].command_layout == layout


def test_invalid_command_layout_rejected():
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["command_layout"] = "unknown"
    with pytest.raises(module.ProfileValidationError):
        module.parse_dashboard_profile(payload)


def test_advanced_grid_round_trip():
    module = load_profiles_module()
    payload = valid_profile()
    screen = payload["screens"][0]
    screen.update(composition="freeform_grid", grid_columns=12, grid_row_height=120, grid_gap=0)
    screen["sections"] = [dict(section_id="hero", type="assistant", slot="panel_1", column_span=8, row_span=4, grid_column=5, grid_row=7)]
    profile = module.parse_dashboard_profile(payload)
    assert profile.as_dict()["screens"][0] == screen


@pytest.mark.parametrize("field,value", [("grid_columns", 0), ("grid_columns", 13), ("grid_row_height", 79), ("grid_row_height", 401), ("grid_gap", -1), ("grid_gap", 33)])
def test_grid_settings_reject_invalid_values(field, value):
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0][field] = value
    with pytest.raises(module.ProfileValidationError):
        module.parse_dashboard_profile(payload)


@pytest.mark.parametrize("field,value", [("column_span", 13), ("row_span", 9), ("grid_column", -1), ("grid_column", 13), ("grid_row", -1), ("grid_row", 41)])
def test_grid_panels_reject_invalid_values(field, value):
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["sections"][0][field] = value
    with pytest.raises(module.ProfileValidationError):
        module.parse_dashboard_profile(payload)


@pytest.mark.parametrize("kind", ["heading", "text", "image"])
def test_theme_elements_and_hidden_header_round_trip(kind):
    module = load_profiles_module()
    payload = valid_profile()
    screen = payload["screens"][0]
    screen.update(title="Our home", composition="freeform_grid", show_header=False)
    screen["sections"] = [{"section_id":"custom", "type":kind, "slot":"custom", "title":"Family home", "secondary_title":"Welcome home", "default_image":"/local/logo.png", "bindings":[{"kind":"entity", "target_id":"input_text.home_greeting"}]}]
    parsed = module.parse_dashboard_profile(payload)
    assert parsed.as_dict()["screens"][0] == screen


def test_custom_home_title_survives_command_center_normalization():
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["title"] = "Our home"
    assert module.parse_dashboard_profile(payload).as_dict()["screens"][0]["title"] == "Our home"


def test_header_setting_rejects_string_booleans():
    module = load_profiles_module()
    payload = valid_profile()
    payload["screens"][0]["show_header"] = "false"
    with pytest.raises(module.ProfileValidationError):
        module.parse_dashboard_profile(payload)


def test_companion_theme_is_accepted() -> None:
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = "companion"
    assert module.parse_dashboard_profile(payload).theme == "companion"


def test_butler_theme_is_accepted() -> None:
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = "butler"
    assert module.parse_dashboard_profile(payload).theme == "butler"


@pytest.mark.parametrize('theme', ['simpsons_homer', 'simpsons_marge', 'simpsons_bart', 'simpsons_lisa', 'simpsons_maggie'])
def test_simpsons_character_theme_preserves_profile_layout(theme):
    module = load_profiles_module()
    payload = valid_profile()
    payload['theme'] = theme
    payload['screens'][0]['command_layout'] = 'orbital'
    profile = module.parse_dashboard_profile(payload)
    assert profile.theme == theme
    assert profile.screens[0].command_layout == 'orbital'
    # Display themes are stored separately from the shared profile geometry.
    assert module.parse_dashboard_profile(profile.as_dict()).screens[0].command_layout == 'orbital'


def test_hal_theme_preserves_dashboard_layout() -> None:
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = "hal_9000"
    payload["screens"][0]["command_layout"] = "orbital"
    profile = module.parse_dashboard_profile(payload)
    restored = module.parse_dashboard_profile(profile.as_dict())
    assert profile.theme == "hal_9000"
    # Themes belong to display assignments, not serialized dashboard geometry.
    assert "theme" not in profile.as_dict()
    assert restored.screens[0].command_layout == "orbital"
    assert restored.screens == profile.screens


@pytest.mark.parametrize("theme", ["futurama_bender", "futurama_bender__planet_express", "futurama_bender__new_new_york", "futurama_bender__robot_bar"])
def test_bender_backgrounds_preserve_layout(theme):
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = theme
    payload["screens"][0]["command_layout"] = "orbital"
    profile = module.parse_dashboard_profile(payload)
    assert profile.theme == theme
    restored = module.parse_dashboard_profile(profile.as_dict())
    assert restored.screens == profile.screens
    assert restored.screens[0].command_layout == "orbital"


@pytest.mark.parametrize("theme", ["pickle_rick", "pickle_rick__garage", "pickle_rick__portal_world", "pickle_rick__sewer_lab"])
def test_pickle_rick_backgrounds_preserve_layout(theme):
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = theme
    payload["screens"][0]["command_layout"] = "orbital"
    profile = module.parse_dashboard_profile(payload)
    assert profile.theme == theme
    restored = module.parse_dashboard_profile(profile.as_dict())
    assert restored.screens == profile.screens
    assert restored.screens[0].command_layout == "orbital"


@pytest.mark.parametrize("theme", ["santa_claus", "santa_claus__plain"])
def test_santa_backgrounds_are_accepted(theme):
    module = load_profiles_module()
    payload = valid_profile()
    payload["theme"] = theme
    assert module.parse_dashboard_profile(payload).theme == theme


def test_list_detail_round_trips_and_legacy_visits_supply_server_fields():
    profiles = importlib.import_module("custom_components.biofects_butler.profiles")
    payload = valid_profile()
    section = payload["screens"][0]["sections"][0]
    section.update(type="list_detail", list_detail={
        "attribute": "notices", "title": "name", "detail": "description",
    })
    result = profiles.parse_dashboard_profile(payload).as_dict()["screens"][0]["sections"][0]
    assert result["list_detail"] == section["list_detail"]
    assert result["bindings"] == section["bindings"]

    section["type"] = "doorbell_visits"
    del section["list_detail"]
    result = profiles.parse_dashboard_profile(payload).as_dict()["screens"][0]["sections"][0]
    assert result["type"] == "doorbell_visits"
    assert result["list_detail"]["detail"] == "caption"
    assert result["list_detail"]["api_path"].startswith("/api/")


@pytest.mark.parametrize("path", ["https://example.com/api/items", "/api/../auth", "/api//items"])
def test_list_detail_rejects_nonlocal_api_paths(path):
    profiles = importlib.import_module("custom_components.biofects_butler.profiles")
    payload = valid_profile()
    section = payload["screens"][0]["sections"][0]
    section.update(type="list_detail", list_detail={"api_path": path})
    with pytest.raises(profiles.ProfileValidationError, match="local Home Assistant API path"):
        profiles.parse_dashboard_profile(payload)


def test_configured_form_retains_fields_and_action():
    profiles = load_profiles_module()
    payload = valid_profile()
    section = payload["screens"][0]["sections"][0]
    section.update(
        type="form",
        form_fields=[
            {"key": "summary", "label": "Summary", "kind": "text", "required": True},
            {"key": "priority", "label": "Priority", "kind": "select",
             "source": "input_select.priority", "options": ["Normal", "Urgent"]},
        ],
        form_success="clear",
        actions=[{"gesture": "tap", "type": "call_service", "role": "form_submit",
                  "domain": "script", "service": "save_request", "data": {"title": "{{ summary }}"}}],
    )
    encoded = profiles.parse_dashboard_profile(payload).as_dict()["screens"][0]["sections"][0]
    assert encoded["form_fields"] == section["form_fields"]
    assert encoded["form_success"] == "clear"
    assert encoded["actions"] == section["actions"]
    section["form_fields"][1]["key"] = "summary"
    with pytest.raises(profiles.ProfileValidationError, match="duplicate"):
        profiles.parse_dashboard_profile(payload)


def test_layout_center_keeps_custom_start_page_and_independent_views():
    profiles = load_profiles_module()
    payload = valid_profile()
    payload.update(layout_center=True, default_screen_id="climate")
    home, climate = payload["screens"][:2]
    home["screen_id"] = "overview"
    climate["views"] = [{
        "screen_id": "history", "title": "History", "composition": "freeform_grid",
        "sections": [{"section_id": "chart", "type": "entity_controls", "slot": "panel_1"}],
    }]
    profile = profiles.parse_dashboard_profile(payload)
    assert profile.minimum_renderer_version == 2
    assert profile.default_screen_id == "climate"
    assert profile.screens[0].screen_id == "overview"
    assert profile.as_dict()["screens"][1]["views"] == climate["views"]
    assert profiles.parse_dashboard_profile(profile.as_dict()) == profile


def test_view_navigation_and_responsive_overrides_round_trip():
    profiles = load_profiles_module()
    payload = valid_profile()
    payload["layout_center"] = True
    page = payload["screens"][0]
    page["views"] = [{"screen_id": "monitor", "title": "Monitor", "composition": "freeform_grid", "sections": []}]
    section = page["sections"][0]
    section["actions"] = [{"gesture": "tap", "type": "navigate", "target_id": "home", "view_id": "monitor",
                           "source_id": "sensor.kitchen_temperature"}]
    section["responsive"] = {"phone": {"grid_row": 2}, "tablet": {"grid_column": 3, "row_span": 2}}
    result = profiles.parse_dashboard_profile(payload).as_dict()["screens"][0]["sections"][0]
    assert result["actions"] == section["actions"]
    assert result["responsive"] == section["responsive"]
    section["actions"][0]["view_id"] = "missing"
    with pytest.raises(profiles.ProfileValidationError, match="unknown view"):
        profiles.parse_dashboard_profile(payload)
