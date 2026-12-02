"""Configure the shared Map Switcher settings."""

from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.config_entries import ConfigFlowResult, ConfigSubentryFlow
from homeassistant.core import callback
from homeassistant.helpers import selector
from homeassistant.helpers.translation import async_get_translations

from . import provider_config_flow as providers
from .const import CONF_PROVIDER, CONF_PROVIDER_CONFIG, CONF_SELECTED_PROVIDER_ID, DISABLED_PROVIDER_ID, DOMAIN, SUBENTRY_TYPE_BASEMAP


class MapSwitcherConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Set up Map Switcher and register its provider types."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        translations = await async_get_translations(
            self.hass, self.hass.config.language, "title", {DOMAIN}
        )
        return self.async_create_entry(
            title=translations[f"component.{DOMAIN}.title"], data={}, options={}
        )

    @classmethod
    @callback
    def async_get_supported_subentry_types(cls, config_entry) -> dict[str, type[ConfigSubentryFlow]]:
        return {SUBENTRY_TYPE_BASEMAP: providers.BasemapSubentryFlow}

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry) -> config_entries.OptionsFlow:
        return MapSwitcherOptionsFlow()


class MapSwitcherOptionsFlow(config_entries.OptionsFlow):
    """Configure enablement and the active provider."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        subentries = {
            subentry_id: subentry
            for subentry_id, subentry in self.config_entry.subentries.items()
            if subentry.subentry_type == SUBENTRY_TYPE_BASEMAP
        }
        if user_input is not None:
            selected_id = user_input[CONF_SELECTED_PROVIDER_ID]
            if selected_id == DISABLED_PROVIDER_ID or selected_id in subentries:
                return self.async_create_entry(title="", data=user_input)

        translations = await async_get_translations(
            self.hass, self.hass.config.language, "selector", {DOMAIN}
        )
        options: list[selector.SelectOptionDict] = [
            {"value": DISABLED_PROVIDER_ID, "label": translations[f"component.{DOMAIN}.selector.basemap_selection.options.disabled"]}
        ]
        for subentry in subentries.values():
            label = providers.basemap_label(
                translations, subentry.data[CONF_PROVIDER], subentry.data[CONF_PROVIDER_CONFIG], title=subentry.title
            )
            options.append({"value": subentry.subentry_id, "label": label})
        suggested = dict(self.config_entry.options if user_input is None else user_input)
        if suggested.get(CONF_SELECTED_PROVIDER_ID) not in subentries:
            suggested[CONF_SELECTED_PROVIDER_ID] = DISABLED_PROVIDER_ID
        schema = vol.Schema({
            vol.Required(CONF_SELECTED_PROVIDER_ID, default=DISABLED_PROVIDER_ID): selector.SelectSelector(
                selector.SelectSelectorConfig(options=options, mode=selector.SelectSelectorMode.DROPDOWN)
            ),
        })
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(schema, suggested),
            errors={CONF_SELECTED_PROVIDER_ID: "provider_removed"} if user_input is not None else None,
        )
