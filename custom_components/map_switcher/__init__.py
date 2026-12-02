"""Load Map Switcher and expose its browser configuration."""

from pathlib import Path
from typing import Any

from homeassistant import loader
from homeassistant.components import frontend, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.typing import ConfigType

from .const import (
    CONF_ENABLED,
    CONF_PROVIDER,
    CONF_PROVIDER_CONFIG,
    CONF_SELECTED_PROVIDER_ID,
    DOMAIN,
    SUBENTRY_TYPE_BASEMAP,
)

JS_PATH = "/map_switcher/map-switcher.js"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register static resources and the authenticated configuration command."""
    await hass.http.async_register_static_paths(
        [StaticPathConfig("/map_switcher", str(Path(__file__).parent / "frontend"), False)]
    )
    websocket_api.async_register_command(hass, websocket_config)
    return True


@callback
@websocket_api.websocket_command({"type": "map_switcher/config"})
def websocket_config(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return provider settings only when the integration is enabled."""
    entry = hass.data.get(DOMAIN)
    selected = None
    if entry is not None:
        provider_id = entry.options.get(CONF_SELECTED_PROVIDER_ID)
        if provider_id is not None:
            selected = entry.subentries.get(provider_id)
    if selected is None or selected.subentry_type != SUBENTRY_TYPE_BASEMAP:
        connection.send_result(msg["id"], {CONF_ENABLED: False})
        return
    connection.send_result(
        msg["id"],
        {
            CONF_ENABLED: True,
            CONF_PROVIDER: selected.data[CONF_PROVIDER],
            CONF_PROVIDER_CONFIG: dict(selected.data[CONF_PROVIDER_CONFIG]),
        },
    )


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Store the shared entry and register the versioned browser module."""
    hass.data[DOMAIN] = entry
    version = loader.async_get_loaded_integration(hass, DOMAIN).version
    frontend.add_extra_js_url(hass, f"{JS_PATH}?v={version}")
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove browser registration and stop exposing the configuration."""
    del hass.data[DOMAIN]
    version = loader.async_get_loaded_integration(hass, DOMAIN).version
    frontend.remove_extra_js_url(hass, f"{JS_PATH}?v={version}")
    return True