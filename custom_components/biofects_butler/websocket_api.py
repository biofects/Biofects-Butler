"""WebSocket API for Biofects Butler."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)

from .const import (
    DASHBOARD_PROFILE_SCHEMA_VERSION,
    DATA_PROFILE_STORE,
    DEFAULT_ASSISTANT_NAME,
    DOMAIN,
    SIGNAL_PROFILES_UPDATED,
    SIGNAL_STATUS_UPDATED,
)
from .profiles import ProfileValidationError
from .lovelace_yaml import LovelaceYamlError, MAX_YAML_LENGTH, convert_lovelace_yaml
from .status import get_status
from .setup_options import async_get_setup_options


@callback
def async_register_websocket_api(hass: HomeAssistant) -> None:
    """Register Butler WebSocket commands."""
    websocket_api.async_register_command(hass, websocket_status)
    websocket_api.async_register_command(hass, websocket_subscribe_status)
    websocket_api.async_register_command(hass, websocket_get_setup_options)
    websocket_api.async_register_command(hass, websocket_get_dashboard_profiles)
    websocket_api.async_register_command(hass, websocket_convert_lovelace_yaml)
    websocket_api.async_register_command(hass, websocket_save_dashboard_profile)
    websocket_api.async_register_command(hass, websocket_get_profile_drafts)
    websocket_api.async_register_command(hass, websocket_dashboard_design_agents)
    websocket_api.async_register_command(hass, websocket_design_dashboard)
    websocket_api.async_register_command(hass, websocket_save_profile_draft)
    websocket_api.async_register_command(hass, websocket_restore_profile)
    websocket_api.async_register_command(hass, websocket_delete_dashboard_profile)
    websocket_api.async_register_command(hass, websocket_register_display)
    websocket_api.async_register_command(hass, websocket_delete_display)
    websocket_api.async_register_command(hass, websocket_assign_dashboard_profile)
    websocket_api.async_register_command(hass, websocket_subscribe_dashboard_profiles)


def _status_payload(hass: HomeAssistant) -> dict[str, Any]:
    """Build the current status payload."""
    return get_status(hass, DEFAULT_ASSISTANT_NAME).as_dict()


@callback
@websocket_api.websocket_command(
    {vol.Required("type"): "biofects_butler/status"}
)
def websocket_status(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return aggregated Butler status."""
    connection.send_result(msg["id"], _status_payload(hass))


@callback
@websocket_api.websocket_command(
    {vol.Required("type"): "biofects_butler/subscribe_status"}
)
def websocket_subscribe_status(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Subscribe a Butler client to live status updates."""

    @callback
    def send_status(*_: Any) -> None:
        connection.send_message(
            websocket_api.event_message(msg["id"], _status_payload(hass))
        )

    async def async_pipeline_changed(*_: Any) -> None:
        send_status()

    pipeline_store = hass.data["assist_pipeline"].pipeline_store
    remove_pipeline_listener = pipeline_store.async_add_listener(
        async_pipeline_changed
    )
    remove_registry_listener = hass.bus.async_listen(
        er.EVENT_ENTITY_REGISTRY_UPDATED, send_status
    )
    remove_butler_listener = async_dispatcher_connect(
        hass, SIGNAL_STATUS_UPDATED, send_status
    )

    @callback
    def unsubscribe() -> None:
        remove_pipeline_listener()
        remove_registry_listener()
        remove_butler_listener()

    connection.subscriptions[msg["id"]] = unsubscribe
    connection.send_result(msg["id"])
    send_status()


@websocket_api.websocket_command(
    {vol.Required("type"): "biofects_butler/get_setup_options"}
)
@websocket_api.async_response
async def websocket_get_setup_options(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return setup choices owned by integrations available in HA."""
    connection.send_result(msg["id"], await async_get_setup_options(hass))


def _profile_store(hass: HomeAssistant) -> Any:
    """Return the loaded dashboard profile store."""
    return hass.data[DOMAIN][DATA_PROFILE_STORE]


def _profiles_payload(hass: HomeAssistant) -> dict[str, Any]:
    """Return one canonical versioned dashboard configuration snapshot."""
    store = _profile_store(hass)
    return {
        "version": DASHBOARD_PROFILE_SCHEMA_VERSION,
        "profiles": [profile.as_dict() for profile in store.profiles],
        "displays": [display.as_dict() for display in store.displays],
        "assignments": store.assignments,
        "display_themes": store.display_themes,
    }


def _send_profile_error(
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    error: ProfileValidationError,
) -> None:
    """Return a stable validation error without exposing internals."""
    connection.send_error(msg["id"], "invalid_format", str(error))


@callback
@websocket_api.websocket_command(
    {vol.Required("type"): "biofects_butler/get_dashboard_profiles"}
)
def websocket_get_dashboard_profiles(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return all profiles, registered displays, and assignments."""
    connection.send_result(msg["id"], _profiles_payload(hass))


@callback
@websocket_api.websocket_command(
    {
        vol.Required("type"): "biofects_butler/convert_lovelace_yaml",
        vol.Required("yaml"): vol.All(str, vol.Length(max=MAX_YAML_LENGTH)),
    }
)
def websocket_convert_lovelace_yaml(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Convert supported pasted Lovelace YAML into a native Butler panel."""
    try:
        panel = convert_lovelace_yaml(msg["yaml"])
    except LovelaceYamlError as error:
        connection.send_error(msg["id"], "unsupported_yaml", str(error))
        return
    connection.send_result(msg["id"], {"panel": panel})


def _editor_allowed(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> bool:
    if connection.user.is_admin:
        return True
    connection.send_error(msg["id"], "unauthorized", "Administrator access is required")
    return False


@callback
@websocket_api.websocket_command({vol.Required("type"): "biofects_butler/dashboard_design_agents"})
def websocket_dashboard_design_agents(hass, connection, msg):
    if not _editor_allowed(connection, msg):
        return
    from .dashboard_ai import design_agents

    connection.send_result(msg["id"], {"agents": design_agents(hass, connection.user)})


@websocket_api.websocket_command({
    vol.Required("type"): "biofects_butler/design_dashboard",
    vol.Required("profile"): dict,
    vol.Required("page_id"): str,
    vol.Optional("view_id"): str,
    vol.Required("mode"): vol.In(("new", "edit")),
    vol.Required("agent_id"): str,
    vol.Required("prompt"): vol.All(str, vol.Strip, vol.Length(min=1, max=4000)),
    vol.Optional("conversation_id"): vol.All(str, vol.Length(max=100)),
})
@websocket_api.async_response
async def websocket_design_dashboard(hass, connection, msg):
    if not _editor_allowed(connection, msg):
        return
    from asyncio import timeout
    from homeassistant.components.conversation import async_converse
    from homeassistant.core import Context
    from .dashboard_ai import (
        REQUESTS, DesignRequest, add_avatar_draft, avatar_only_draft, clear_page_draft, design_agents, hue_panel_draft,
        hue_inventory, rename_page_draft,
    )
    from .profiles import parse_dashboard_profile

    agent = msg["agent_id"]
    if agent not in {item["entity_id"] for item in design_agents(hass, connection.user)}:
        connection.send_error(msg["id"], "invalid_format", "Choose an agent configured exclusively with Butler Dashboard Design")
        return
    try:
        profile = parse_dashboard_profile(msg["profile"]).as_dict()
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    view_id = msg.get("view_id") if msg["mode"] == "edit" else None
    if view_id and not any(
        page["screen_id"] == msg["page_id"] and any(view["screen_id"] == view_id for view in page.get("views", []))
        for page in profile["screens"]
    ):
        connection.send_error(msg["id"], "invalid_format", "The selected view no longer exists")
        return
    request = DesignRequest(profile, msg["page_id"], msg["mode"], connection.user, agent, view_id=view_id)
    active = hass.data.setdefault(REQUESTS, {})
    if any(item.user.id == connection.user.id for item in active.values()):
        connection.send_error(msg["id"], "busy", "Wait for your current design request")
        return
    inventory = hue_inventory(hass, request, msg["prompt"])
    if inventory is not None:
        connection.send_result(msg["id"], {
            "message": inventory, "conversation_id": msg.get("conversation_id"), "profile": None,
        })
        return
    try:
        direct_edit = rename_page_draft(request, msg["prompt"]) if not view_id else None
        if not view_id and direct_edit is None:
            direct_edit = clear_page_draft(request, msg["prompt"])
        if not view_id and direct_edit is None:
            direct_edit = hue_panel_draft(hass, request, msg["prompt"])
        if direct_edit is not None:
            edited_profile, message = direct_edit
            connection.send_result(msg["id"], {"message": message, "conversation_id": None, "profile": edited_profile})
            return
        avatar_profile = avatar_only_draft(request, msg["prompt"]) if not view_id else None
        added_avatar = add_avatar_draft(request, msg["prompt"]) if not view_id and avatar_profile is None else None
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    if added_avatar is not None:
        profile, message = added_avatar
        connection.send_result(msg["id"], {"message": message, "conversation_id": None, "profile": profile})
        return
    if avatar_profile is not None:
        message = (
            "Updated the selected page to show only the Butler avatar."
            if request.mode == "edit"
            else "Added a page with only the Butler avatar."
        )
        connection.send_result(msg["id"], {
            "message": message,
            "conversation_id": None,
            "profile": avatar_profile,
        })
        return
    context = Context(user_id=connection.user.id)
    active[context.id] = request
    try:
        async with timeout(90):
            result = await async_converse(
                hass, msg["prompt"], msg.get("conversation_id"), context, agent_id=agent,
            )
    except (TimeoutError, ValueError):
        connection.send_error(msg["id"], "design_failed", "The Home Assistant design agent could not complete the request")
        return
    finally:
        active.pop(context.id, None)
    if request.dashboard_import is not None:
        connection.send_result(msg["id"], {
            "message": "The Home Assistant dashboard is ready to import.",
            "dashboard_import": request.dashboard_import,
            "conversation_id": result.conversation_id,
            "profile": None,
        })
        return
    response = result.response.as_dict()
    if response["response_type"] == "error":
        connection.send_error(msg["id"], "design_failed", "The Home Assistant design agent returned an error")
        return
    speech = response.get("speech", {}).get("plain", {}).get("speech", "")
    message = speech[:4000] or "Draft page ready to review."
    if not request.changed:
        message = "No changes were made to the draft."
        if request.searched or speech.strip().endswith("?"):
            message += f"\n\n{speech[:3900]}"
    connection.send_result(msg["id"], {
        "message": message,
        "conversation_id": result.conversation_id,
        "view_id": request.view_id,
        "profile": request.profile if request.changed else None,
    })


@callback
@websocket_api.websocket_command({vol.Required("type"): "biofects_butler/get_profile_drafts"})
def websocket_get_profile_drafts(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any],
) -> None:
    if not _editor_allowed(connection, msg):
        return
    store = _profile_store(hass)
    connection.send_result(msg["id"], {
        "drafts": [draft.as_dict() for draft in store.drafts],
        "restorable_profile_ids": store.restorable_profile_ids,
    })


@websocket_api.websocket_command({
    vol.Required("type"): "biofects_butler/save_profile_draft",
    vol.Required("profile"): dict,
})
@websocket_api.async_response
async def websocket_save_profile_draft(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any],
) -> None:
    if not _editor_allowed(connection, msg):
        return
    try:
        profile = await _profile_store(hass).async_save_draft(msg["profile"])
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    connection.send_result(msg["id"], {"profile": profile.as_dict()})


@websocket_api.websocket_command({
    vol.Required("type"): "biofects_butler/restore_profile",
    vol.Required("profile_id"): vol.All(str, vol.Strip),
})
@websocket_api.async_response
async def websocket_restore_profile(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any],
) -> None:
    if not _editor_allowed(connection, msg):
        return
    try:
        profile = await _profile_store(hass).async_restore(msg["profile_id"])
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    connection.send_result(msg["id"], {"profile": profile.as_dict()})
    async_dispatcher_send(hass, SIGNAL_PROFILES_UPDATED)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "biofects_butler/save_dashboard_profile",
        vol.Required("profile"): dict,
        vol.Optional("expected"): dict,
    }
)
@websocket_api.async_response
async def websocket_save_dashboard_profile(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Validate and persist one complete dashboard profile."""
    if not _editor_allowed(connection, msg):
        return
    try:
        profile = await _profile_store(hass).async_upsert(msg["profile"], msg.get("expected"))
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    connection.send_result(msg["id"], {"profile": profile.as_dict()})
    async_dispatcher_send(hass, SIGNAL_PROFILES_UPDATED)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "biofects_butler/delete_dashboard_profile",
        vol.Required("profile_id"): vol.All(str, vol.Strip),
    }
)
@websocket_api.async_response
async def websocket_delete_dashboard_profile(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Delete a non-default dashboard profile."""
    if not _editor_allowed(connection, msg):
        return
    try:
        await _profile_store(hass).async_delete(msg["profile_id"])
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    connection.send_result(msg["id"], {"profile_id": msg["profile_id"]})
    async_dispatcher_send(hass, SIGNAL_PROFILES_UPDATED)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "biofects_butler/register_display",
        vol.Required("display"): dict,
    }
)
@websocket_api.async_response
async def websocket_register_display(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Register display capabilities and return its resolved profile."""
    try:
        display = await _profile_store(hass).async_register_display(msg["display"])
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    profile = _profile_store(hass).for_display(display.display_id)
    profile_payload = profile.as_dict()
    profile_payload["theme"] = _profile_store(hass).theme_for_display(
        display.display_id
    )
    connection.send_result(
        msg["id"], {"display": display.as_dict(), "profile": profile_payload}
    )
    async_dispatcher_send(hass, SIGNAL_PROFILES_UPDATED)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "biofects_butler/delete_display",
        vol.Required("display_id"): vol.All(str, vol.Strip),
    }
)
@websocket_api.async_response
async def websocket_delete_display(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Delete a stale Butler display registration."""
    try:
        await _profile_store(hass).async_delete_display(msg["display_id"])
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    connection.send_result(msg["id"], {"display_id": msg["display_id"]})
    async_dispatcher_send(hass, SIGNAL_PROFILES_UPDATED)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "biofects_butler/assign_dashboard_profile",
        vol.Required("display_id"): vol.All(str, vol.Strip),
        vol.Required("profile_id"): vol.All(str, vol.Strip),
        vol.Optional("theme"): vol.All(str, vol.Strip),
    }
)
@websocket_api.async_response
async def websocket_assign_dashboard_profile(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Assign a registered display to a known profile."""
    try:
        await _profile_store(hass).async_assign(
            msg["display_id"], msg["profile_id"], msg.get("theme")
        )
    except ProfileValidationError as error:
        _send_profile_error(connection, msg, error)
        return
    connection.send_result(
        msg["id"],
        {
            "display_id": msg["display_id"],
            "profile_id": msg["profile_id"],
            "theme": _profile_store(hass).theme_for_display(msg["display_id"]),
        },
    )
    async_dispatcher_send(hass, SIGNAL_PROFILES_UPDATED)


@callback
@websocket_api.websocket_command(
    {vol.Required("type"): "biofects_butler/subscribe_dashboard_profiles"}
)
def websocket_subscribe_dashboard_profiles(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Subscribe to complete, atomic dashboard configuration snapshots."""

    @callback
    def send_profiles(*_: Any) -> None:
        snapshot = _profiles_payload(hass)
        store = _profile_store(hass)
        snapshot["assignments"] = {
            display_id: store.for_display(display_id).profile_id
            for display_id in snapshot["assignments"]
        }
        connection.send_message(websocket_api.event_message(msg["id"], snapshot))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, SIGNAL_PROFILES_UPDATED, send_profiles
    )
    connection.send_result(msg["id"])
    send_profiles()