import type { PluginFrontendContext, PluginFrontendRegistration } from "@systutor/sdk/frontend";

import { SalesOrdersPage } from "./pages/SalesOrdersPage";
import { CotizacionesPage } from "./pages/CotizacionesPage";
import { EmisionesPage } from "../facturacion/frontend/pages/EmisionesPage";

export function registerPlugin(ctx: PluginFrontendContext): PluginFrontendRegistration {
  return {
    pluginId: "ventas",
    routes: [
      {
        path: "ventas/pedidos",
        title: "Órdenes de venta",
        component: SalesOrdersPage,
        requiredPermissions: ["ventas.order.read"],
      },
      {
        path: "ventas/cotizaciones",
        title: "Cotizaciones",
        component: CotizacionesPage,
        requiredPermissions: ["ventas.quote.read"],
      },
      {
        path: "ventas/emisiones",
        title: "Emisiones SUNAT",
        component: EmisionesPage,
        requiredPermissions: ["ventas.order.read"],
      },
    ],
    navigation: [
      {
        to: `${ctx.appBasePath}/ventas/pedidos`,
        label: "Ventas",
        requiredPermissions: ["ventas.order.read"],
        group: "Ventas",
      },
      {
        to: `${ctx.appBasePath}/ventas/cotizaciones`,
        label: "Cotizaciones",
        requiredPermissions: ["ventas.quote.read"],
        group: "Ventas",
      },
      {
        to: `${ctx.appBasePath}/ventas/emisiones`,
        label: "Emisiones SUNAT",
        requiredPermissions: ["ventas.order.read"],
        group: "Ventas",
      },
    ],
    widgets: [],
  };
}
