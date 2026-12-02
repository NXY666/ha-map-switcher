"""Configure individual map providers as Home Assistant subentries."""

from collections.abc import Mapping
from typing import Any
from urllib.parse import urlsplit

import probatio as vol

from homeassistant.config_entries import ConfigSubentryFlow, SubentryFlowResult
from homeassistant.const import CONF_API_KEY, CONF_NAME
from homeassistant.data_entry_flow import Optional, Required
from homeassistant.helpers import selector
from homeassistant.helpers.translation import async_get_translations

from .const import CONF_PROVIDER, CONF_PROVIDER_CONFIG, DOMAIN


class _ProviderFields:
    """Define provider parameters, validation, and display tags."""

    category = "tile"
    fields: dict[vol.Required | vol.Optional, Any] = {}

    def __init__(self, parameters: Mapping[str, Any] | None = None) -> None:
        self._parameters = {} if parameters is None else parameters

    @property
    def tags(self) -> list[str]:
        return []

    def form_values(self, parameters: Mapping[str, Any]) -> dict[str, Any]:
        return dict(parameters)

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        return {}


class _KeyFields(_ProviderFields):
    """Share the API key field and validation."""

    fields = {
        vol.Required(CONF_API_KEY): selector.TextSelector(
            selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD)
        ),
    }

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        return {} if data[CONF_API_KEY].strip() else {CONF_API_KEY: "required_api_key"}


class _BaiduVectorFields(_KeyFields):
    """Configure a Baidu vector map."""

    category = "vector"
    _MAP_CONTENTS = ("poi_icon", "building")
    fields = {
        **_KeyFields.fields,
        vol.Optional("map_contents", default=list(_MAP_CONTENTS)): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=list(_MAP_CONTENTS),
                multiple=True,
                translation_key="baidu_vector_map_contents",
                mode=selector.SelectSelectorMode.LIST,
            )
        ),
        vol.Optional("style_id", default=""): str,
    }

    def form_values(self, parameters: Mapping[str, Any]) -> dict[str, Any]:
        values = super().form_values(parameters)
        values["map_contents"] = [option for option in self._MAP_CONTENTS if values.pop(option, True)]
        return values

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        errors = super().validate(data)
        if errors:
            return errors

        map_contents = data.pop("map_contents")
        for option in self._MAP_CONTENTS:
            data[option] = option in map_contents
        return errors


class _BaiduTileFields(_ProviderFields):
    """Configure a Baidu tile map."""

    fields = {
        vol.Optional("map_contents", default=["show_text"]): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["show_text"],
                multiple=True,
                translation_key="baidu_tile_map_contents",
                mode=selector.SelectSelectorMode.LIST,
            )
        ),
        Required(
            "map_quality", default="hd", visible={"field": "senior_mode", "value": False}
        ): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["sd", "hd"],
                multiple=False,
                translation_key="map_quality",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
        Optional(
            "map_quality_fixed", default="hd", visible={"field": "senior_mode", "value": True}
        ): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["hd"],
                translation_key="map_quality",
                mode=selector.SelectSelectorMode.DROPDOWN,
                read_only=True,
            )
        ),
        vol.Required("senior_mode", default=False): selector.BooleanSelector(),
    }

    def form_values(self, parameters: Mapping[str, Any]) -> dict[str, Any]:
        values = super().form_values(parameters)
        values["map_contents"] = ["show_text"] if values.pop("show_text", True) else []
        return values

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        data["show_text"] = "show_text" in data.pop("map_contents")
        data.pop("map_quality_fixed", None)
        if data["senior_mode"]:
            data["map_quality"] = "hd"
        return {}


class _AmapTileFields(_ProviderFields):
    """Configure an Amap tile map."""

    _MAP_CONTENTS = ("land", "roads", "labels", "buildings")
    fields = {
        vol.Required("map_type", default="road"): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["road", "imagery"],
                translation_key="amap_map_type",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
        Optional(
            "map_contents",
            default=list(_MAP_CONTENTS),
            visible={"field": "map_type", "value": "road"},
        ): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=list(_MAP_CONTENTS),
                multiple=True,
                translation_key="amap_map_contents",
                mode=selector.SelectSelectorMode.LIST,
            )
        ),
        Required(
            "map_quality", default="hd", visible={"field": "map_type", "value": "road"}
        ): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["sd", "hd"],
                multiple=False,
                translation_key="map_quality",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
    }

    @property
    def tags(self) -> list[str]:
        return [self._parameters.get("map_type", "road")]

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        if data["map_type"] == "imagery":
            data.pop("map_contents", None)
            data.pop("map_quality", None)
        return {}


class _TiandituTileFields(_KeyFields):
    """Configure a Tianditu tile map."""

    _MAP_TYPE_TAGS = {"vector": "road", "imagery": "imagery", "terrain": "terrain"}
    fields = {
        **_KeyFields.fields,
        vol.Required("map_type", default="vector"): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["vector", "imagery", "terrain"],
                translation_key="tianditu_map_type",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
        vol.Optional("map_contents", default=["show_labels"]): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["show_labels"],
                multiple=True,
                translation_key="tianditu_map_contents",
                mode=selector.SelectSelectorMode.LIST,
            )
        ),
    }

    @property
    def tags(self) -> list[str]:
        map_type = self._parameters.get("map_type")
        return [] if map_type is None else [self._MAP_TYPE_TAGS[map_type]]

    def form_values(self, parameters: Mapping[str, Any]) -> dict[str, Any]:
        values = super().form_values(parameters)
        values["map_contents"] = ["show_labels"] if values.pop("show_labels", True) else []
        return values

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        errors = super().validate(data)
        if errors:
            return errors

        data["show_labels"] = "show_labels" in data.pop("map_contents")
        return errors


class _TileZoomFields(_ProviderFields):
    """Configure the maximum tile zoom."""

    _TILE_MAX_ZOOM = "tile_max_zoom"
    fields = {
        vol.Required(_TILE_MAX_ZOOM, default=19): selector.NumberSelector(),
    }

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        zoom = data[self._TILE_MAX_ZOOM]
        if zoom >= 0 and zoom % 1 == 0:
            data[self._TILE_MAX_ZOOM] = int(zoom)
            return {}
        return {self._TILE_MAX_ZOOM: "invalid_tile_max_zoom"}


class _CustomTileFields(_TileZoomFields):
    """Configure a custom tile map."""

    _TILE_URL = "tile_url"
    fields = {
        vol.Required(_TILE_URL): str,
        vol.Required("coordinate_system", default="wgs84"): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["wgs84", "gcj02", "bd09"],
                translation_key="coordinate_system",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
        **_TileZoomFields.fields,
    }

    def validate(self, data: dict[str, Any]) -> dict[str, str]:
        value = data[self._TILE_URL]
        try:
            url = urlsplit(value)
            valid_url = (
                url.scheme in {"http", "https"}
                and bool(url.hostname)
                and not any(char.isspace() for char in value)
                and all(token in value for token in ("{x}", "{y}", "{z}"))
            )
        except ValueError:
            valid_url = False
        errors = super().validate(data)
        if not valid_url:
            errors[self._TILE_URL] = "invalid_tile_url"
        return errors


_PROVIDER_FIELDS = {
    "baidu_vector_map": _BaiduVectorFields,
    "amap_tile_map": _AmapTileFields,
    "baidu_tile_map": _BaiduTileFields,
    "tianditu_tile_map": _TiandituTileFields,
    "arcgis_imagery_tile_map": _TileZoomFields,
    "custom_tile_map": _CustomTileFields,
}


def _provider_name(translations: Mapping[str, str], provider_type: str) -> str:
    return translations[f"component.{DOMAIN}.selector.basemap_provider.options.{provider_type}"]


def basemap_label(
    translations: Mapping[str, str],
    provider_type: str,
    parameters: Mapping[str, Any] | None = None,
    *,
    title: str | None = None,
) -> str:
    provider = _PROVIDER_FIELDS[provider_type](parameters)
    provider_name = _provider_name(translations, provider_type)
    prefix = f"component.{DOMAIN}.selector"
    category = translations[f"{prefix}.basemap_category.options.{provider.category}"]
    if title is None:
        return f"{provider_name}\uff08{category}\uff09"

    parts = [provider_name]
    parts.extend(translations[f"{prefix}.basemap_tag.options.{tag}"] for tag in provider.tags)
    parts.append(category)
    return f"{title}\uff08{' / '.join(parts)}\uff09"


class BasemapSubentryFlow(ConfigSubentryFlow):
    """Add or reconfigure a basemap subentry."""

    _provider_type: str

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> SubentryFlowResult:
        """Choose the provider for a new basemap."""
        if user_input is not None:
            self._provider_type = user_input[CONF_PROVIDER]
            return await self._async_step_provider()

        translations = await async_get_translations(
            self.hass, self.hass.config.language, "selector", {DOMAIN}
        )
        options: list[selector.SelectOptionDict] = []
        for provider_type in _PROVIDER_FIELDS:
            options.append({"value": provider_type, "label": basemap_label(translations, provider_type)})
        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_PROVIDER): selector.SelectSelector(
                        selector.SelectSelectorConfig(
                            options=options,
                            mode=selector.SelectSelectorMode.DROPDOWN,
                        )
                    )
                }
            ),
        )

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> SubentryFlowResult:
        """Open the saved provider's parameter form directly."""
        return await self._async_step_provider(user_input)

    async def _async_step_provider(
        self, user_input: dict[str, Any] | None = None
    ) -> SubentryFlowResult:
        """Show or submit the active provider's parameter form."""
        subentry = self._get_reconfigure_subentry() if self.source == "reconfigure" else None
        provider_type = (
            self._provider_type if subentry is None else subentry.data[CONF_PROVIDER]
        )
        provider = _PROVIDER_FIELDS[provider_type]()
        fields = provider.fields
        if subentry is None:
            fields = {vol.Required(CONF_NAME): str, **fields}

        errors: dict[str, str] = {}
        if user_input is not None:
            parameters = {
                field.schema: user_input[field.schema]
                for field in provider.fields
                if field.schema in user_input or not isinstance(field, (Required, Optional))
            }
            errors = provider.validate(parameters)
            if subentry is None and not user_input[CONF_NAME].strip():
                errors[CONF_NAME] = "required_name"
            if not errors:
                data = {CONF_PROVIDER: provider_type, CONF_PROVIDER_CONFIG: parameters}
                if subentry is None:
                    return self.async_create_entry(title=user_input[CONF_NAME], data=data)
                return self.async_update_and_abort(
                    self._get_entry(), subentry, data=data, reason="reconfigure_successful"
                )
        elif subentry is not None:
            user_input = provider.form_values(subentry.data[CONF_PROVIDER_CONFIG])

        if subentry is None:
            translations = await async_get_translations(
                self.hass, self.hass.config.language, "selector", {DOMAIN}
            )
            title_name = _provider_name(translations, provider_type)
            if user_input is None:
                names = {entry.title for entry in self._get_entry().subentries.values()}
                name = title_name
                number = 2
                while name in names:
                    name = f"{title_name} ({number})"
                    number += 1
                user_input = {CONF_NAME: name}
        else:
            title_name = subentry.title
        return self.async_show_form(
            step_id=provider_type,
            data_schema=self.add_suggested_values_to_schema(vol.Schema(fields), user_input),
            errors=errors,
            description_placeholders={"provider": title_name},
        )

    async_step_baidu_vector_map = _async_step_provider
    async_step_amap_tile_map = _async_step_provider
    async_step_baidu_tile_map = _async_step_provider
    async_step_tianditu_tile_map = _async_step_provider
    async_step_arcgis_imagery_tile_map = _async_step_provider
    async_step_custom_tile_map = _async_step_provider