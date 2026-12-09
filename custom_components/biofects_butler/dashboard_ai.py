"""Home Assistant LLM tools scoped to one in-memory Butler editor draft."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import json
import re
from typing import Any

import probatio
import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.core import HomeAssistant
from homeassistant.helpers import llm

from .profiles import COMPOSITION_SLOTS, SECTION_TYPES, ProfileValidationError, parse_dashboard_profile

API_ID = "butler_dashboard_design"
REQUESTS = "butler_dashboard_design_requests"
MAX_PAGE_JSON = 24_000
INVALID_STATES = {"unavailable", "unknown"}


@dataclass
class DesignRequest:
    profile: dict
    page_id: str
    mode: str
    user: Any
    agent_id: str
    changed: bool = False
    searched: bool = False


def apply_page(request: DesignRequest, text: str, known_entities: set[str]) -> dict:
    """Validate a proposed page without modifying another page or publishing."""
    if len(text) > MAX_PAGE_JSON:
        raise ProfileValidationError("The proposed page is too large")
    page = json.loads(text)
    if not isinstance(page, dict):
        raise ProfileValidationError("The tool requires a page object")
    profile = deepcopy(request.profile)
    pages = profile["screens"]
    existing = next((p for p in pages if p["screen_id"] == request.page_id), None)
    if request.mode == "edit":
        if existing is None:
            raise ProfileValidationError("The selected page no longer exists")
        page["screen_id"] = request.page_id
        if "views" in existing:
            page["views"] = existing["views"]
        else:
            page.pop("views", None)
        pages[pages.index(existing)] = page
    else:
        base = re.sub(r"[^a-z0-9]+", "_", str(page.get("title", "")).lower()).strip("_")[:48] or "new_page"
        used = {p["screen_id"] for p in pages}
        page["screen_id"] = base
        index = 2
        while page["screen_id"] in used:
            page["screen_id"] = f"{base}_{index}"
            index += 1
        page.pop("views", None)
        page.setdefault("composition", "freeform_grid")
        pages.append(page)
    profile["layout_center"] = True
    validated = parse_dashboard_profile(profile).as_dict()
    result = next(p for p in validated["screens"] if p["screen_id"] == page["screen_id"])
    previously_bound = {
        entity_id
        for part in (existing or {}).get("sections", [])
        for binding in part.get("bindings", [])
        for entity_id in [binding.get("target_id"), *binding.get("entity_ids", [])]
    } if request.mode == "edit" else set()
    for section in result["sections"]:
        for binding in section.get("bindings", []):
            for entity_id in [binding.get("target_id"), *binding.get("entity_ids", [])]:
                if entity_id and entity_id not in known_entities and entity_id not in previously_bound:
                    raise ProfileValidationError(f"Unknown or inaccessible entity: {entity_id}")
    # The other pages retain their exact representation, including bindings and views.
    profile["screens"] = [result if p["screen_id"] == result["screen_id"] else p for p in pages]
    return profile


RENAME_PAGE_REQUEST = re.compile(
    r"(?:please )?(?:rename(?: (?P<source>.+?))?"
    r"|(?:change|set) (?:the |this )?(?:page(?: name| title)|title)) to (?P<title>.+)",
    re.IGNORECASE,
)


def rename_page_draft(request: DesignRequest, prompt: str) -> tuple[dict, str] | None:
    """Rename the selected page without regenerating its layout."""
    if not (match := RENAME_PAGE_REQUEST.fullmatch(prompt)):
        return None
    page = next((page for page in request.profile["screens"] if page["screen_id"] == request.page_id), None)
    if page is None:
        raise ProfileValidationError("Select an existing page to rename")
    generic_source_names = {"page", "the page", "this", "this page", "selected page", "current page",
                            "title", "the title", "page title", "the page title"}
    source = match["source"]
    if source:
        source = _unquote_title(source).casefold()
        if source not in generic_source_names and source != page["title"].casefold():
            raise ProfileValidationError(f'The selected page is "{page["title"]}". Select the page you want to rename.')
    title = _unquote_title(match["title"])
    profile = deepcopy(request.profile)
    next(item for item in profile["screens"] if item["screen_id"] == request.page_id)["title"] = title
    parse_dashboard_profile(profile)
    return profile, f"Renamed the selected page draft to {title}."


def _unquote_title(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and (value[0], value[-1]) in {('"', '"'), ("'", "'"), ("“", "”")}:
        return value[1:-1].strip()
    return value


AVATAR_ONLY_REQUEST = re.compile(
    r"(?:please )?(?:(?:make|turn) (?P<current>this(?: page)?|the current page) (?:into )?"
    r"(?:an avatar-only page|(?:a page )?with (?:just|only) (?:the )?(?:butler )?avatar)"
    r"|(?:add|create|make) (?:me )?an avatar-only page"
    r"|(?:just|only) (?:the )?(?:butler )?avatar"
    r"|l?i want (?:to have )?(?:the )?talking avatar as the only thing on (?:this|the) page"
    r"|i only want (?:the )?talking avatar on (?:this|the) page"
    r"|make (?:this|the) page (?:just|only) (?:the )?talking avatar"
    r"|(?:the )?only thin[kg] (?:in|on) (?P<page_name>.+?) should be (?:the )?talking avatar)[.!]?",
    re.IGNORECASE,
)


def avatar_only_draft(request: DesignRequest, prompt: str) -> dict | None:
    """Use the native theme-aware assistant panel for an explicit avatar-only request."""
    if not (match := AVATAR_ONLY_REQUEST.fullmatch(prompt)):
        return None
    if match["current"] or match["page_name"]:
        request.mode = "edit"
    selected = next((page for page in request.profile["screens"] if page["screen_id"] == request.page_id), None)
    if match["page_name"] and (selected is None or _unquote_title(match["page_name"]).casefold() != selected["title"].casefold()):
        raise ProfileValidationError("Select the page where you want the avatar")
    if request.mode == "edit" and selected is None:
        raise ProfileValidationError("The selected page no longer exists")
    page = {
        "screen_id": "avatar",
        "title": selected["title"] if request.mode == "edit" else "Avatar",
        "composition": "full_page",
        "show_header": False,
        "sections": [{"section_id": "avatar", "type": "assistant", "slot": "full_page"}],
    }
    if request.mode == "edit" and "font_scale" in selected:
        page["font_scale"] = selected["font_scale"]
    return apply_page(request, json.dumps(page), set())


ADD_AVATAR_REQUEST = re.compile(
    r"(?:please )?(?:add (?:the )?(?:talking avatar|optimus(?: card)?)"
    r"(?: (?:to (?:this|the selected) page|as well|too))?"
    r"|should (?:it|this page) (?:not )?have (?:the )?(?:talking avatar|optimus(?: card)?) as well)[.!?]?",
    re.IGNORECASE,
)


def add_avatar_draft(request: DesignRequest, prompt: str) -> tuple[dict | None, str] | None:
    """Add the display's avatar to the selected page while preserving its panels."""
    if request.mode != "edit" or not ADD_AVATAR_REQUEST.fullmatch(prompt):
        return None
    page = next((page for page in request.profile["screens"] if page["screen_id"] == request.page_id), None)
    if page is None:
        raise ProfileValidationError("The selected page no longer exists")
    sections = page["sections"]
    if any(section["type"] == "assistant" for section in sections):
        return None, "This page already has an Assistant panel. It displays the avatar configured for each display."
    if page["composition"] != "freeform_grid":
        return None, "Switch this page to Visual designer under Change page layout, then ask me to add the talking avatar."
    used = {section[key] for section in sections for key in ("slot", "section_id")}
    slot = "assistant"
    index = 2
    while slot in used:
        slot = f"assistant_{index}"
        index += 1
    panel = {"section_id": slot, "type": "assistant", "slot": slot}
    updated = {**page, "sections": [*sections, panel]}
    return apply_page(request, json.dumps(updated), set()), "Added the talking avatar to the selected page draft."


HUE_PANEL_REQUEST = re.compile(
    r"(?:actually[, ]+)?(?:let['’]?s |please )?add(?: in)? a left (?:side[- ]?)?panel "
    r"(?:that has|w(?:i)?th) (?:(?P<four>4|four) )?buttons?(?: cards?)? "
    r"(?:in (?:2|two) columns )?(?:to control|for|from) "
    r"(?:all |4 |four )?(?:phil{1,2}ips? )?hue lights[.!]?",
    re.IGNORECASE,
)


def hue_panel_draft(hass, request: DesignRequest, prompt: str) -> tuple[dict | None, str] | None:
    """Put a two-column grid of Hue toggle buttons beside the avatar."""
    if request.mode != "edit" or not (match := HUE_PANEL_REQUEST.fullmatch(prompt)):
        return None
    from homeassistant.helpers import entity_registry as er

    page = selected_page(request)
    sections = page["sections"]
    avatar_panel = next((panel for panel in sections if panel["type"] == "assistant"), None)
    existing = next((panel for panel in sections
                     if panel["section_id"] in {"hue_lights", "hue_controls"}
                     and panel["type"] == "quick_commands" and panel.get("title") == "Hue lights"), None)
    if avatar_panel is None or any(panel is not avatar_panel and panel is not existing for panel in sections):
        return None

    registry = er.async_get(hass)
    lights = []
    for state in hass.states.async_all("light"):
        entity = registry.async_get(state.entity_id)
        if (entity is not None and entity.platform == "hue" and not entity.disabled
                and entity.translation_key != "hue_grouped_light"
                and request.user.permissions.check_entity(state.entity_id, POLICY_READ)):
            lights.append(state)
    lights.sort(key=lambda state: (state.name.casefold(), state.entity_id))
    if match["four"]:
        lights = [state for state in lights if state.state in {"on", "off"}]
        if len(lights) < 4:
            return None, "I found fewer than four available individual Hue lights. Which light entities should the buttons use?"
        lights = lights[:4]
    if not lights:
        return None, "I found no individual Philips Hue lights to put in the panel."
    if len(lights) > 20:
        return None, f"I found {len(lights)} individual Hue lights. A panel holds 20 buttons. Which room or lights should go in this panel?"
    actions = [
        {"gesture": "tap", "type": "toggle", "target_id": state.entity_id,
         "name": state.name[:100], "icon": "mdi:lightbulb", "icon_height": 24}
        for state in lights
    ]
    avatar = {**avatar_panel, "grid_column": 3, "grid_row": 1, "column_span": 4, "row_span": 2}
    slot = "hue_lights" if "hue_lights" not in {avatar["slot"], avatar["section_id"]} else "hue_controls"
    lights_panel = {
        "section_id": slot, "slot": slot, "type": "quick_commands", "title": "Hue lights",
        "grid_column": 1, "grid_row": 1, "column_span": 2, "row_span": 2, "actions": actions,
    }
    updated = {
        **page, "composition": "freeform_grid", "grid_columns": 6, "sections": [lights_panel, avatar],
    }
    draft = apply_page(request, json.dumps(updated), set())
    names = ", ".join(state.name for state in lights)
    return draft, f"The left panel now has {len(lights)} Hue toggle buttons in two columns beside the avatar: {names}."


CLEAR_PAGE_REQUEST = re.compile(
    r"(?:please )?(?:clear (?:this|the) page(?: of all (?:cards and panels|panels and cards|cards|panels))?"
    r"|remove all (?:cards and panels|panels and cards|cards|panels) (?:from|on) (?:this|the) page)[.!]?",
    re.IGNORECASE,
)


def clear_page_draft(request: DesignRequest, prompt: str) -> tuple[dict, str] | None:
    """Clear the selected page explicitly, including its assistant panel."""
    if not CLEAR_PAGE_REQUEST.fullmatch(prompt):
        return None
    page = selected_page(request)
    request.mode = "edit"
    page["sections"] = []
    if page["screen_id"] == "home" and page["composition"] == "radial_command_overview":
        page["composition"] = "freeform_grid"
    draft = apply_page(request, json.dumps(page), set())
    return draft, "Cleared all cards and panels from the selected page draft."


def selected_page(request: DesignRequest) -> dict:
    page = next((page for page in request.profile["screens"] if page["screen_id"] == request.page_id), None)
    if page is None:
        raise ProfileValidationError("Select an existing page or create a new draft page first")
    return deepcopy(page)


def known_entities(hass, request: DesignRequest) -> set[str]:
    return {entity_id for entity_id in hass.states.async_entity_ids()
            if request.user.permissions.check_entity(entity_id, POLICY_READ)}


class LayoutTool(llm.Tool):
    integration = "biofects_butler"
    annotations = llm.ToolAnnotations(destructive=False, open_world=False)

    def __init__(self, request: DesignRequest):
        self.request = request

    async def async_call(self, hass, tool_input, llm_context):
        try:
            page = self.edit_page(hass, **tool_input.tool_args)
            old_ids = {item["screen_id"] for item in self.request.profile["screens"]}
            draft = apply_page(self.request, json.dumps(page), known_entities(hass, self.request))
        except (ProfileValidationError, IndexError, KeyError, TypeError, ValueError) as error:
            return {"error": str(error)}
        if self.request.mode == "new":
            self.request.page_id = next(item["screen_id"] for item in draft["screens"] if item["screen_id"] not in old_ids)
            self.request.mode = "edit"
        self.request.profile = draft
        self.request.changed = True
        return self.describe(draft)

    def describe(self, draft):
        return {"result": "Draft updated", "page_id": self.request.page_id}


class EditPage(LayoutTool):
    name = "edit_dashboard_page"
    description = (
        "Create the page in new mode, change selected page settings, or clear its panels. "
        "Set clear_panels true only when asked to remove every panel. For an avatar-only page, "
        "set avatar_only true to replace the panels with the native full-page avatar in one step."
    )
    parameters = probatio.Schema({
        vol.Optional("title"): vol.All(str, vol.Length(min=1, max=80)),
        vol.Optional("composition"): vol.In(sorted(COMPOSITION_SLOTS)),
        vol.Optional("show_header"): bool,
        vol.Optional("clear_panels"): bool,
        vol.Optional("avatar_only"): bool,
        vol.Optional("grid_columns"): vol.All(int, vol.Range(min=1, max=12)),
        vol.Optional("grid_row_height"): vol.All(int, vol.Range(min=80, max=400)),
        vol.Optional("grid_gap"): vol.All(int, vol.Range(min=0, max=32)),
        vol.Optional("font_scale"): vol.All(int, vol.Range(min=75, max=175)),
    })

    def edit_page(self, hass, clear_panels=False, avatar_only=False, **settings):
        if self.request.mode == "new":
            if "title" not in settings:
                raise ProfileValidationError("A new page requires a title")
            page = {"screen_id": "new_page", "composition": "freeform_grid", "sections": []}
        else:
            page = selected_page(self.request)
        page.update(settings)
        if avatar_only:
            avatar = next((panel for panel in page["sections"] if panel["type"] == "assistant"), None)
            page.update(composition="full_page", show_header=False, sections=[{
                "section_id": avatar["section_id"] if avatar else "avatar", "type": "assistant", "slot": "full_page",
            }])
            return page
        if clear_panels:
            page["sections"] = []
            if page["screen_id"] == "home" and page["composition"] == "radial_command_overview":
                page["composition"] = "freeform_grid"
        return page


class EditPanel(LayoutTool):
    name = "edit_dashboard_panel"
    description = (
        "Add, update, move, resize, reorder or remove a panel by its section ID. "
        "Use type assistant for the talking avatar. Grid positions start at 1 and 0 means automatic. "
        "For fixed page compositions supply an available slot when adding a panel."
    )
    parameters = probatio.Schema({
        vol.Required("operation"): vol.In(["add", "update", "remove"]),
        vol.Required("section_id"): vol.All(str, vol.Length(min=1, max=64)),
        vol.Optional("type"): vol.In(sorted(SECTION_TYPES)),
        vol.Optional("slot"): str,
        vol.Optional("title"): str,
        vol.Optional("secondary_title"): str,
        vol.Optional("default_image"): str,
        vol.Optional("grid_column"): vol.All(int, vol.Range(min=0, max=12)),
        vol.Optional("grid_row"): vol.All(int, vol.Range(min=0, max=40)),
        vol.Optional("column_span"): vol.All(int, vol.Range(min=1, max=12)),
        vol.Optional("row_span"): vol.All(int, vol.Range(min=1, max=8)),
        vol.Optional("position"): vol.All(int, vol.Range(min=1, max=20)),
    })

    def edit_page(self, hass, operation, section_id, position=None, **settings):
        if self.request.mode == "new":
            raise ProfileValidationError("Call edit_dashboard_page with a title to create the page first")
        page = selected_page(self.request)
        sections = page["sections"]
        panel = next((item for item in sections if item["section_id"] == section_id), None)
        if operation == "add":
            if panel is not None or "type" not in settings:
                raise ProfileValidationError("A new panel requires a unique section_id and a type")
            default_slot = "full_page" if page["composition"] == "full_page" else section_id
            panel = {"section_id": section_id, "slot": default_slot}
            sections.append(panel)
        elif panel is None:
            raise ProfileValidationError(f"Unknown panel: {section_id}")
        if operation == "remove":
            sections.remove(panel)
        else:
            panel.update(settings)
            if position is not None:
                sections.remove(panel)
                sections.insert(position - 1, panel)
        return page


class EditCard(LayoutTool):
    name = "edit_dashboard_card"
    description = (
        "Add or remove an entity card or a command button in a panel. "
        "Use entity ID from entity search. Button actions support toggle, more_info, or activate for scripts, scenes and automations."
    )
    parameters = probatio.Schema({
        vol.Required("operation"): vol.In(["add", "remove"]),
        vol.Required("section_id"): str,
        vol.Required("entity_id"): str,
        vol.Optional("kind"): vol.In(["card", "button"]),
        vol.Optional("action"): vol.In(["toggle", "more_info", "activate"]),
        vol.Optional("name"): str,
    })

    def edit_page(self, hass, operation, section_id, entity_id, kind="card", action=None, name=None):
        if self.request.mode == "new":
            raise ProfileValidationError("Create the draft page and panel first")
        page = selected_page(self.request)
        panel = next((item for item in page["sections"] if item["section_id"] == section_id), None)
        if panel is None:
            raise ProfileValidationError(f"Unknown panel: {section_id}")
        items = panel.setdefault("actions" if kind == "button" else "bindings", [])
        matches = [item for item in items if item.get("target_id") == entity_id]
        if operation == "remove":
            for item in matches:
                items.remove(item)
            return page
        if entity_id not in known_entities(hass, self.request):
            raise ProfileValidationError(f"Unknown or inaccessible entity: {entity_id}")
        if matches:
            raise ProfileValidationError(f"{entity_id} is already in this panel as a {kind}")
        if kind == "button":
            if action is None:
                raise ProfileValidationError("Choose toggle, more_info, or activate for this button")
            item = {"target_id": entity_id, "gesture": "tap", "type": action}
        else:
            item = {"target_id": entity_id, "kind": "entity"}
        if name:
            item["name"] = name
        items.append(item)
        return page


SEARCH_ALIASES = {
    "lights": "light", "bulb": "light", "bulbs": "light", "automations": "automation", "scripts": "script", "scenes": "scene",
    "sensors": "sensor", "switches": "switch", "cameras": "camera", "entities": "entity",
    "philip": "philips", "phillip": "philips", "phillips": "philips",
}
SEARCH_WORDS = frozenset({"a", "all", "are", "do", "find", "for", "from", "have", "i", "in", "list",
                          "me", "my", "of", "show", "the", "what", "which", "entity"})


def search_entities(hass, request: DesignRequest, query: str, domain: str = "", integration: str = "") -> list[dict]:
    """Find readable live entities by name, identifier, domain, or integration."""
    from homeassistant.helpers import entity_registry as er

    registry = er.async_get(hass)
    domain = domain.strip().casefold()
    domain = SEARCH_ALIASES.get(domain, domain)
    integration = integration.strip().casefold()
    if re.fullmatch(r"phil{1,2}ips?[ _-]+hue", integration):
        integration = "hue"
    terms = {
        SEARCH_ALIASES.get(word, word) for word in re.findall(r"[a-z0-9]+", query.casefold())
        if word not in SEARCH_WORDS
    }
    found = []
    for state in hass.states.async_all(domain or None):
        entity_id = state.entity_id
        if not request.user.permissions.check_entity(entity_id, POLICY_READ):
            continue
        entry = registry.async_get(entity_id)
        if entry is not None and entry.disabled:
            continue
        platform = entry.platform if entry is not None else ""
        if integration and platform != integration:
            continue
        aliases = "philips" if platform == "hue" else ""
        candidate = f"{state.name} {entity_id} {platform} {aliases}".casefold()
        if all(term in candidate for term in terms):
            found.append({
                "entity_id": entity_id, "name": state.name, "domain": state.domain,
                "integration": platform, "available": state.state not in INVALID_STATES,
                "is_group": platform == "group" or (entry is not None and entry.translation_key == "hue_grouped_light"),
            })
    return sorted(found, key=lambda item: (not item["available"], item["name"].casefold(), item["entity_id"]))


class BuildControlsPanel(LayoutTool):
    name = "build_dashboard_controls_panel"
    description = (
        "Build a panel from multiple real Home Assistant entities in one call. Use this for requests "
        "like a sidebar of buttons for a group of lights, or a panel of sensor cards. Filter by domain, "
        "integration, name query, or exact entity IDs. Filters select individual entities; include groups "
        "only by supplying their exact IDs. Buttons use two columns. Specify title, side, "
        "and kind. When adding alongside a single existing panel, it is kept on the opposite side."
    )
    parameters = probatio.Schema({
        vol.Required("title"): vol.All(str, vol.Length(min=1, max=80)),
        vol.Required("side"): vol.In(["left", "right"]),
        vol.Required("kind"): vol.In(["buttons", "cards"]),
        vol.Optional("domain"): vol.All(str, vol.Length(max=40)),
        vol.Optional("integration"): vol.All(str, vol.Length(max=60)),
        vol.Optional("query"): vol.All(str, vol.Length(max=120)),
        vol.Optional("entity_ids"): vol.All([str], vol.Length(min=1, max=20)),
        vol.Optional("limit"): vol.All(int, vol.Range(min=1, max=20)),
    })

    def edit_page(
        self, hass, title, side, kind, domain="", integration="", query="", entity_ids=None,
        limit=None,
    ):
        if self.request.mode == "new":
            raise ProfileValidationError("Create the draft page before adding its controls")
        if not any((domain, integration, query, entity_ids)):
            raise ProfileValidationError("Supply a domain, integration, query, or specific entity IDs")
        matches = search_entities(hass, self.request, query, domain, integration)
        if entity_ids:
            by_id = {item["entity_id"]: item for item in matches}
            missing = set(entity_ids) - by_id.keys()
            if missing:
                raise ProfileValidationError(f"Entity IDs outside the search or unavailable to this editor: {', '.join(sorted(missing))}")
            matches = [by_id[entity_id] for entity_id in dict.fromkeys(entity_ids)]
        else:
            matches = [item for item in matches if not item["is_group"]]
        if limit is not None:
            matches = matches[:limit]
        if not matches:
            raise ProfileValidationError("No entities matched. Use find_dashboard_entities to check the filter")
        if len(matches) > 20:
            raise ProfileValidationError(f"Found {len(matches)} entities. Narrow the filter or supply up to 20 entity IDs")

        page = selected_page(self.request)
        panels = page["sections"]
        title_key = title.casefold()
        panel_type = "quick_commands" if kind == "buttons" else "entity_controls"
        existing = next((panel for panel in panels
                         if panel.get("title", "").casefold() == title_key and panel["type"] == panel_type), None)
        others = [panel for panel in panels if panel is not existing]
        if len(others) > 1:
            raise ProfileValidationError("This page has multiple existing panels. Use edit_dashboard_panel to place a panel without rearranging them")
        used = {panel[key] for panel in others for key in ("section_id", "slot")}
        base = re.sub(r"[^a-z0-9]+", "_", title_key).strip("_")[:48] or "controls"
        section_id = existing["section_id"] if existing else base
        index = 2
        while section_id in used:
            section_id = f"{base}_{index}"
            index += 1
        group = {
            "section_id": section_id, "slot": section_id, "title": title, "type": panel_type,
            "grid_column": 1 if side == "left" else 5, "grid_row": 1, "column_span": 2, "row_span": 2,
        }
        if kind == "buttons":
            group["actions"] = [
                {"gesture": "tap", "type": self.action_type(item["domain"]), "target_id": item["entity_id"],
                 "name": item["name"][:100], "icon_height": 24,
                 "icon": "mdi:lightbulb" if item["domain"] == "light" else "mdi:gesture-tap-button"}
                for item in matches
            ]
        else:
            group["bindings"] = [{"kind": "entity", "target_id": item["entity_id"]} for item in matches]
        for panel in others:
            panel.update(grid_column=3 if side == "left" else 1, grid_row=1, column_span=4, row_span=2)
        page.update(composition="freeform_grid", grid_columns=6, sections=[group, *others] if side == "left" else [*others, group])
        self.panel_id = section_id
        return page

    def describe(self, draft):
        page = next(item for item in draft["screens"] if item["screen_id"] == self.request.page_id)
        panel = next(item for item in page["sections"] if item["section_id"] == self.panel_id)
        controls = panel.get("actions") or panel.get("bindings", [])
        return {**super().describe(draft), "title": panel["title"], "column": panel["grid_column"],
                "controls": [{"name": item.get("name"), "entity_id": item["target_id"]} for item in controls]}

    @staticmethod
    def action_type(domain):
        if domain in {"script", "scene", "automation"}:
            return "activate"
        if domain in {"light", "switch", "fan", "input_boolean"}:
            return "toggle"
        return "more_info"


class ExpandControlsPanel(LayoutTool):
    name = "expand_dashboard_controls_panel"
    description = (
        "When the user says 'all of them' or wants all matching devices in a panel already on the page, "
        "expand the existing panel in place. It infers the domain and integration from its existing "
        "entity targets. Supply section_id from the draft or omit it when there is one control panel. "
        "Use avatar_side left or right when the user asks to keep or restore the talking avatar on that side. "
        "Other panels keep their settings and content."
    )
    parameters = probatio.Schema({
        vol.Optional("section_id"): str,
        vol.Optional("domain"): str,
        vol.Optional("integration"): str,
        vol.Optional("avatar_side"): vol.In(["left", "right"]),
    })

    def edit_page(self, hass, section_id=None, domain="", integration="", avatar_side=None):
        if self.request.mode != "edit":
            raise ProfileValidationError("Select the existing page to edit")
        from homeassistant.helpers import entity_registry as er

        page = selected_page(self.request)
        panels = [
            panel for panel in page["sections"]
            if panel["type"] in {"quick_commands", "entity_controls"}
            and (section_id is None or panel["section_id"] == section_id)
        ]
        if len(panels) != 1:
            raise ProfileValidationError("Choose the existing controls panel by section_id")
        panel = panels[0]
        key = "actions" if panel["type"] == "quick_commands" else "bindings"
        existing = panel.get(key, [])
        targets = [item["target_id"] for item in existing if "." in item.get("target_id", "")]
        domains = {target.split(".", 1)[0] for target in targets}
        registry = er.async_get(hass)
        platforms = {entry.platform for target in targets if (entry := registry.async_get(target)) is not None}
        domain = domain or (next(iter(domains)) if len(domains) == 1 else "")
        integration = integration or (next(iter(platforms)) if len(platforms) == 1 else "")
        if not (domain or integration):
            raise ProfileValidationError("Specify the entity domain or integration to expand this panel")
        matches = [item for item in search_entities(hass, self.request, "", domain, integration) if not item["is_group"]]
        missing = [item for item in matches if item["entity_id"] not in targets]
        if not matches:
            raise ProfileValidationError("No matching entities were found")
        if len(existing) + len(missing) > 20:
            raise ProfileValidationError("More than 20 controls would fit this panel specification. Choose a narrower set.")
        additions = []
        for item in missing:
            target_id = item["entity_id"]
            if key == "actions":
                additions.append({
                    "gesture": "tap", "type": BuildControlsPanel.action_type(item["domain"]), "target_id": target_id,
                    "name": item["name"][:100], "icon_height": 24,
                    "icon": "mdi:lightbulb" if item["domain"] == "light" else "mdi:gesture-tap-button",
                })
            else:
                additions.append({"kind": "entity", "target_id": target_id})
        panel[key] = [*existing, *additions]
        if avatar_side:
            avatars = [item for item in page["sections"] if item["type"] == "assistant"]
            if len(avatars) > 1:
                raise ProfileValidationError("This page has multiple assistant panels. Choose one by section ID to move")
            if len(page["sections"]) > len(avatars) + 1:
                raise ProfileValidationError("This page has other panels. Use the panel editor to position the avatar without moving them")
            if avatars:
                avatar = avatars[0]
            else:
                used = {item[field] for item in page["sections"] for field in ("section_id", "slot")}
                slot = "assistant"
                index = 2
                while slot in used:
                    slot = f"assistant_{index}"
                    index += 1
                avatar = {"section_id": slot, "slot": slot, "type": "assistant"}
            left = avatar_side == "left"
            columns = page.get("grid_columns", 4)
            if page["composition"] != "freeform_grid" or (
                not avatars or not avatar.get("grid_column") or not panel.get("grid_column")
                or (avatar["grid_column"] < panel["grid_column"]) != left
            ):
                avatar.update(grid_column=1 if left else 3, grid_row=1, column_span=4, row_span=2)
                panel.update(grid_column=5 if left else 1, grid_row=1, column_span=2, row_span=2)
                columns = 6
            page.update(composition="freeform_grid", grid_columns=columns,
                        sections=[avatar, panel] if left else [panel, avatar])
        self.control_count = len(panel[key])
        return page

    def describe(self, draft):
        return {**super().describe(draft), "control_count": self.control_count}


HUE_INVENTORY_REQUEST = re.compile(
    r"(?:what|which) lights (?:do i have|are (?:available|configured)) (?:in|from|on) (?:phil{1,2}ips? )?hue[?.]?",
    re.IGNORECASE,
)


def hue_inventory(hass, request: DesignRequest, prompt: str) -> str | None:
    if not HUE_INVENTORY_REQUEST.fullmatch(prompt):
        return None
    lights = search_entities(hass, request, "", domain="light", integration="hue")
    if not lights:
        return "I found no readable light entities from the Philips Hue integration."
    lines = [f'{item["name"]} ({item["entity_id"]})' + ("" if item["available"] else " · unavailable")
             for item in lights[:35]]
    return "Philips Hue lights in Home Assistant:\n" + "\n".join(lines)


class FindEntities(llm.Tool):
    name = "find_dashboard_entities"
    description = (
        "Search live Home Assistant entities by name, entity ID, domain or integration. "
        "Examples: query Philips Hue lights; domain automation for automations; domain script for scripts. "
        "Use an empty query and a domain or integration to list matching entries."
    )
    parameters = probatio.Schema({
        vol.Optional("query"): vol.All(str, vol.Length(max=120)),
        vol.Optional("domain"): vol.All(str, vol.Length(max=40)),
        vol.Optional("integration"): vol.All(str, vol.Length(max=60)),
    })
    integration = "biofects_butler"
    annotations = llm.ToolAnnotations(read_only=True, destructive=False, idempotent=True, open_world=False)

    def __init__(self, request: DesignRequest):
        self.request = request

    async def async_call(self, hass, tool_input, llm_context):
        args = tool_input.tool_args
        found = search_entities(
            hass, self.request, args.get("query", ""), args.get("domain", ""), args.get("integration", ""),
        )
        self.request.searched = True
        return {"entities": found[:35], "more": len(found) > 35}


class ReadPage(llm.Tool):
    name = "read_dashboard_page"
    description = "Read the current page layout and a list of page IDs in the draft. Existing service values are omitted; preserve them on unchanged actions."
    integration = "biofects_butler"
    annotations = llm.ToolAnnotations(read_only=True, destructive=False, idempotent=True, open_world=False)

    def __init__(self, request: DesignRequest):
        self.request = request

    async def async_call(self, hass, tool_input, llm_context):
        profile = self.request.profile
        page = next((deepcopy(p) for p in profile["screens"] if p["screen_id"] == self.request.page_id), None)
        if page:
            page.pop("views", None)
            for section in page["sections"]:
                for action in section.get("actions", []):
                    action.pop("data", None)
        return {"mode": self.request.mode, "page": page,
                "pages": [{"id": p["screen_id"], "title": p["title"]} for p in profile["screens"]]}


class WritePage(llm.Tool):
    name = "propose_dashboard_page"
    description = "Propose the complete new or revised page as a JSON string. If validation fails, correct the reported field and call again. The editor previews valid proposals."
    parameters = probatio.Schema({vol.Required("page_json"): vol.All(str, vol.Length(max=MAX_PAGE_JSON))})
    integration = "biofects_butler"
    annotations = llm.ToolAnnotations(destructive=False, open_world=False)

    def __init__(self, request: DesignRequest):
        self.request = request

    async def async_call(self, hass, tool_input, llm_context):
        if self.request.changed:
            return {"error": "A page was already proposed. The user can review it in the editor."}
        known = {entity_id for entity_id in hass.states.async_entity_ids()
                 if self.request.user.permissions.check_entity(entity_id, POLICY_READ)}
        try:
            page_json = tool_input.tool_args["page_json"]
            if self.request.mode == "edit":
                page = json.loads(page_json)
                if isinstance(page, dict):
                    old = next(p for p in self.request.profile["screens"] if p["screen_id"] == self.request.page_id)
                    if (any(section["type"] == "assistant" for section in old["sections"])
                            and not any(isinstance(section, dict) and section.get("type") == "assistant"
                                        for section in page.get("sections", []))):
                        raise ProfileValidationError(
                            "This proposal would remove the avatar. Keep the assistant panel, or explicitly remove it with edit_dashboard_panel."
                        )
                    sections = {p["section_id"]: p for p in old["sections"]}
                    for section in page.get("sections", []):
                        if not isinstance(section, dict):
                            continue
                        prior_actions = sections.get(section.get("section_id"), {}).get("actions", [])
                        for action in section.get("actions", []):
                            if not isinstance(action, dict) or "data" in action:
                                continue
                            match = next((prior for prior in prior_actions
                                          if {k: v for k, v in prior.items() if k != "data"} == action), None)
                            if match and "data" in match:
                                action["data"] = match["data"]
                    page_json = json.dumps(page)
            self.request.profile = apply_page(self.request, page_json, known)
        except (ProfileValidationError, ValueError, TypeError, KeyError) as err:
            return {"error": str(err)}
        self.request.changed = True
        return {"result": "The draft page is ready to preview."}


class DashboardDesignAPI(llm.API):
    async def async_get_api_instance(self, llm_context):
        context = llm_context.context
        request = self.hass.data.get(REQUESTS, {}).get(context.id) if context else None
        if request is None or llm_context.agent_id != request.agent_id or context.user_id != request.user.id:
            return llm.APIInstance(self, "Dashboard design tools are available in the Butler editor.", llm_context, [])
        instructions = (
            "You edit the current Butler editor draft. Complete requested changes by calling a tool now. "
            "Keep existing panels unless explicitly asked to remove them. Butler's avatar, Optimus, or character "
            "means the native assistant panel. It is not an entity or image. "
            "For a group of entity controls beside an avatar or another panel, call build_dashboard_controls_panel "
            "directly with the desired side, title, kind, and entity filters. That tool moves the existing panel "
            "to the opposite side automatically; do not clear the page or change its composition first. "
            "If the user says all of them or asks to expand the existing controls, call expand_dashboard_controls_panel. "
            "When the user says keep the avatar on the left, pass avatar_side left even if the current draft lacks an avatar. "
            "A request for Hue lights with no count means all individual Hue lights; leave limit unset. "
            "Example: title Bulbs, side right, kind buttons, domain light, integration hue. "
            "This filter selects every individual bulb automatically; do not pass entity IDs for all lights. "
            "For three automation buttons use domain automation and limit 3. "
            "For other edits use read_dashboard_page, then edit_dashboard_page, edit_dashboard_panel or edit_dashboard_card. "
            "In new mode create the page with edit_dashboard_page before adding panels. "
            "For an avatar-only draft call edit_dashboard_page with avatar_only true. "
            "Find real entity IDs by name, domain or integration with find_dashboard_entities. "
            "Use toggle for lights and switches and activate for scripts, scenes, or automations. "
            "Use propose_dashboard_page only for advanced fields unavailable through specialized tools. "
            "Its JSON has title, screen_id, composition and sections, each with section_id, slot and type. "
            "After a tool error, correct the tool arguments or ask a short question. "
            "Report the applied result once the tool succeeds. Do not control devices or publish."
        )
        page = next((item for item in request.profile["screens"] if item["screen_id"] == request.page_id), None)
        if page and request.mode == "edit":
            panel_summary = [
                {"id": panel["section_id"], "type": panel["type"], "title": panel.get("title"),
                 "column": panel.get("grid_column"), "entities": [
                     item.get("target_id") for item in [*panel.get("actions", []), *panel.get("bindings", [])]
                 ][:20]}
                for panel in page["sections"]
            ]
            instructions += " Current draft panels in the selected page: " + json.dumps(panel_summary)
        return llm.APIInstance(self, instructions, llm_context,
                               [ExpandControlsPanel(request), BuildControlsPanel(request), FindEntities(request),
                                ReadPage(request), EditPage(request), EditPanel(request), EditCard(request), WritePage(request)])


def design_agents(hass, user) -> list[dict]:
    """Only use known agents configured with the design API as their sole tool set."""
    from homeassistant.helpers import entity_registry as er

    entities = er.async_get(hass)
    agents = []
    for state in hass.states.async_all("conversation"):
        if not user.permissions.check_entity(state.entity_id, POLICY_READ):
            continue
        entity = entities.async_get(state.entity_id)
        if entity is None or entity.platform not in {"local_openai", "openai_conversation"}:
            continue
        entry = hass.config_entries.async_get_entry(entity.config_entry_id) if entity.config_entry_id else None
        if entry is None:
            continue
        if entity.config_subentry_id:
            subentry = entry.subentries.get(entity.config_subentry_id)
            options = subentry.data if subentry else {}
        else:
            options = entry.options
        selected = options.get("llm_hass_api")
        if selected == API_ID or selected == [API_ID]:
            agents.append({"entity_id": state.entity_id, "name": state.name})
    return agents
