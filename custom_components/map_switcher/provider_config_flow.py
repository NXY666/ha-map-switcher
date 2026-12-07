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

    def parse_form(
        self, values: Mapping[str, Any]
    ) -> tuple[dict[str, Any] | None, dict[str, str]]:
        return dict(values), {}


class _KeyFields(_ProviderFields):
    """Share the API key field and validation."""

    fields = {
        vol.Required(CONF_API_KEY): selector.TextSelector(
            selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD)
        ),
    }

    def parse_form(
        self, values: Mapping[str, Any]
    ) -> tuple[dict[str, Any] | None, dict[str, str]]:
        if not values[CONF_API_KEY].strip():
            return None, {CONF_API_KEY: "required_api_key"}
        return super().parse_form(values)


class _BaiduVectorFields(_KeyFields):
    """Configure a Baidu vector map."""

    category = "vector"
    _MAP_CONTENTS = ("poi_icons", "buildings")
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


class _BaiduTileFields(_ProviderFields):
    """Configure a Baidu tile map."""

    fields = {
        vol.Required("label_style", default="normal"): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["hidden", "normal", "large"],
                translation_key="baidu_tile_label_style",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
        Required(
            "map_quality",
            default="hd",
            visible={"field": "label_style", "operator": "not_eq", "value": "large"},
        ): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["sd", "hd"],
                multiple=False,
                translation_key="map_quality",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
    }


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

    def parse_form(
        self, values: Mapping[str, Any]
    ) -> tuple[dict[str, Any] | None, dict[str, str]]:
        parameters = dict(values)
        if parameters["map_type"] == "imagery":
            parameters.pop("map_contents", None)
            parameters.pop("map_quality", None)
        return parameters, {}


class _TiandituTileFields(_KeyFields):
    """Configure a Tianditu tile map."""

    _MAP_TYPE_TAGS = {"vector": "road", "imagery": "imagery", "terrain": "terrain"}
    fields = {
        **_KeyFields.fields,
        vol.Required("map_type", default="vector"): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["vector", "imagery"],
                translation_key="tianditu_map_type",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
        vol.Optional("map_contents", default=["labels"]): selector.SelectSelector(
            selector.SelectSelectorConfig(
            options=["labels"],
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


class _TileZoomFields(_ProviderFields):
    """Configure the maximum tile zoom."""

    _MAX_ZOOM = "max_zoom"
    fields = {
        vol.Required(_MAX_ZOOM, default=19): selector.NumberSelector(),
    }

    def parse_form(
        self, values: Mapping[str, Any]
    ) -> tuple[dict[str, Any] | None, dict[str, str]]:
        zoom = values[self._MAX_ZOOM]
        if zoom >= 0 and zoom % 1 == 0:
            return {**values, self._MAX_ZOOM: int(zoom)}, {}
        return None, {self._MAX_ZOOM: "invalid_max_zoom"}


class _CustomTileFields(_TileZoomFields):
    """Configure a custom tile map."""

    _URL_TEMPLATE = "url_template"
    fields = {
        vol.Required(_URL_TEMPLATE): str,
        vol.Required("coordinate_system", default="wgs84"): selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=["wgs84", "gcj02", "bd09"],
                translation_key="coordinate_system",
                mode=selector.SelectSelectorMode.DROPDOWN,
            )
        ),
        **_TileZoomFields.fields,
    }

    def parse_form(
        self, values: Mapping[str, Any]
    ) -> tuple[dict[str, Any] | None, dict[str, str]]:
        value = values[self._URL_TEMPLATE]
        try:
            url = urlsplit(value)
            valid_url = (
                url.scheme in {"http", "https"}
                and bool(url.hostname)
                and not any(char.isspace() for char in value)
            )
        except ValueError:
            valid_url = False
        parameters, errors = super().parse_form(values)
        if not valid_url:
            errors[self._URL_TEMPLATE] = "invalid_url_template"
            return None, errors
        for axis in ("x", "y", "z"):
            if f"{{{axis}}}" not in value:
                errors[self._URL_TEMPLATE] = f"missing_url_template_{axis}"
                return None, errors
        return parameters, errors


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
            values = {
                field.schema: user_input[field.schema]
                for field in provider.fields
                if field.schema in user_input or not isinstance(field, (Required, Optional))
            }
            parameters, errors = provider.parse_form(values)
            if subentry is None and not user_input[CONF_NAME].strip():
                errors[CONF_NAME] = "required_name"
            if parameters is not None and not errors:
                data = {CONF_PROVIDER: provider_type, CONF_PROVIDER_CONFIG: parameters}
                if subentry is None:
                    return self.async_create_entry(title=user_input[CONF_NAME], data=data)
                return self.async_update_and_abort(
                    self._get_entry(), subentry, data=data, reason="reconfigure_successful"
                )
        elif subentry is not None:
            user_input = subentry.data[CONF_PROVIDER_CONFIG]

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