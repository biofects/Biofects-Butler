"""Biofects Butler integration."""

from __future__ import annotations

from urllib.parse import urlsplit

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv

from .const import DATA_PROFILE_STORE, DOMAIN, PLATFORMS
from .websocket_api import async_register_websocket_api

def _recording_api(value):
    """Validate the configured Frigate API root."""
    if not isinstance(value, str):
        raise vol.Invalid("Expected an HTTP(S) recording API URL")
    try:
        parsed = urlsplit(value)
        if (
            parsed.scheme not in {"http", "https"} or not parsed.hostname
            or parsed.username is not None or parsed.password is not None
            or parsed.query or parsed.fragment
        ):
            raise ValueError
        parsed.port
    except ValueError as err:
        raise vol.Invalid("Expected an HTTP(S) recording API URL without credentials, query, or fragment") from err
    return value.rstrip("/")


CONFIG_SCHEMA = vol.Schema(
    {
        vol.Optional(DOMAIN): {
            vol.Optional("doorbell_recording_api"): _recording_api,
            vol.Optional("doorbell_cameras"): {
                cv.entity_id: vol.Match(r"^[a-z0-9_]+$"),
            },
        },
    },
    extra=vol.ALLOW_EXTRA,
)


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Set up the Biofects Butler integration."""
    from .frontend import async_register_frontend
    from .profile_store import DashboardProfileStore

    profile_store = DashboardProfileStore(hass)
    await profile_store.async_load()
    hass.data.setdefault(DOMAIN, {})[DATA_PROFILE_STORE] = profile_store
    from homeassistant.helpers import llm
    from .dashboard_ai import API_ID, DashboardDesignAPI

    llm.async_register_api(hass, DashboardDesignAPI(
        hass=hass, id=API_ID, name="Butler Dashboard Design", requires_admin=True,
    ))
    async_register_websocket_api(hass)
    await async_register_frontend(hass)
    options = config.get(DOMAIN, {})
    if cameras := options.get("doorbell_cameras"):
        from .doorbell_recordings import async_register_doorbell_recordings
        async_register_doorbell_recordings(hass, cameras, options.get("doorbell_recording_api"))
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Biofects Butler from a config entry."""
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a Biofects Butler config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)