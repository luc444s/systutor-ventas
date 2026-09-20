from __future__ import annotations

from systutor.sdk import PluginContext

from plugins.ventas.backend.router import router
from plugins.ventas.facturacion.backend.routers.emissions import router as emissions_router

VENTAS_PERMISSIONS = [
    "ventas.quote.read",
    "ventas.quote.manage",
    "ventas.customer.read",
    "ventas.customer.manage",
    "ventas.order.read",
    "ventas.order.create",
    "ventas.order.manage",
]
VENTAS_EVENTS = [
    "ventas.quote.created",
    "ventas.quote.status_changed",
    "ventas.quote.confirmed",
    "ventas.quote.converted",
    "ventas.order.created",
    "ventas.order.status_changed",
    "ventas.order.confirmed",
    "ventas.order.dispatched",
    "ventas.order.cancelled",
    "ventas.order.closed",
]


def register(context: PluginContext) -> None:
    context.register_router(router)
    context.register_router(emissions_router)
    context.register_permissions(VENTAS_PERMISSIONS)
    context.register_events(VENTAS_EVENTS)
