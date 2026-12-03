import { ComponentType, useEffect, useMemo, useState, type KeyboardEvent } from "react";

import { useSearchParams } from "../../../../apps/web/src/lib/router";
import { useAuthStore } from "../../../../apps/web/src/features/auth/store";
import { usePluginFrontendRuntime } from "../../../../apps/web/src/features/plugins/runtime";
import { Alert } from "@systutor/shell/ui/alert";
import { Dialog } from "@systutor/shell/ui/dialog";
import { DropdownMenu, type DropdownItem } from "@systutor/shell/ui/dropdown-menu";
import { EmptyState } from "@systutor/shell/ui/empty-state";
import { Input } from "@systutor/shell/ui/input";
import { Pagination } from "@systutor/shell/ui/pagination";

import { NewSaleDialog } from "../pages/sales/NewSaleDialog";
import { OrderActionsDialog } from "../pages/sales/OrderActionsDialog";
import { CreditNoteSection } from "../../facturacion/frontend/components/CreditNoteSection";
import { DebitNoteSection } from "../../facturacion/frontend/components/DebitNoteSection";
import { EmissionDetailDialog } from "../../facturacion/frontend/components/EmissionDetailDialog";
import { useUnifiedFeed } from "./useUnifiedFeed";
import {
  UNIFIED_TABS,
  countByTab,
  filterByTab,
  formatAmount,
  formatRelativeTime,
  searchDocs,
  summarizeFeed,
  type StatusTone,
  type UnifiedDoc,
  type UnifiedTab,
} from "./feed";
import type { SalesDocumentType, SalesOrder } from "../types";
import type { FiscalEmission } from "../../facturacion/frontend/api";

const EMPTY_PERMISSIONS: string[] = [];
const PAGE_SIZE = 18;

type EmbeddedGreComponent = ComponentType<{
  documentId?: string;
  embedded?: boolean;
}>;

const TAB_PLACEHOLDER: Record<Exclude<UnifiedTab, "todos">, string> = {
  ventas: "No hay ventas en este momento.",
  facturacion: "No hay documentos de facturación.",
  guias: "No hay guías de remisión.",
  boletas: "No hay boletas en este momento.",
  facturas: "No hay facturas en este momento.",
  "notas-venta": "No hay notas de venta en este momento.",
  "notas-credito": "No hay notas de crédito en este momento.",
  "notas-debito": "No hay notas de débito en este momento.",
};

const TONE_TEXT: Record<StatusTone, string> = {
  muted: "text-muted-foreground",
  info: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
  neutral: "text-muted-foreground",
};

const TONE_DOT: Record<StatusTone, string> = {
  muted: "bg-muted-foreground",
  info: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  neutral: "bg-muted-foreground",
};

function isUnifiedTab(value: string | null): value is UnifiedTab {
  return UNIFIED_TABS.some((tab) => tab.value === value);
}

function DocCard({
  doc,
  selected,
  onSelect,
  onOpen,
}: {
  doc: UnifiedDoc;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${doc.documentType} ${doc.label}. Abrir con doble click o Enter.`}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onOpen();
        }
      }}
      className={[
        "group flex cursor-pointer flex-col rounded-lg border bg-transparent p-4 text-left transition",
        "hover:border-primary/50 hover:bg-accent/20",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary ring-1 ring-primary/30" : "border-border",
      ].join(" ")}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {doc.documentType}
        </span>
        <button
          type="button"
          aria-label={`Abrir ${doc.documentType} ${doc.label}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
          className="rounded px-1.5 py-0.5 text-base leading-none text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          ⋯
        </button>
      </div>

      <div className="mt-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{doc.label}</p>
          <p className="truncate text-sm text-muted-foreground">{doc.party}</p>
        </div>
        {doc.total ? (
          <p className="shrink-0 text-right text-lg font-semibold text-foreground">
            {formatAmount(doc.currency, doc.total)}
          </p>
        ) : null}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className={`inline-flex items-center gap-1.5 ${TONE_TEXT[doc.statusTone]}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[doc.statusTone]}`} />
          {doc.statusLabel}
        </span>
        <span className="text-muted-foreground">{formatRelativeTime(doc.updatedAt)}</span>
      </div>
    </div>
  );
}

export function CentroVentasPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const permissions = useAuthStore((state) => state.permissions ?? EMPTY_PERMISSIONS);
  const pluginRuntime = usePluginFrontendRuntime();

  const greDetailRoute = pluginRuntime.routes.find(
    (route) => route.pluginId === "gre" && route.path === "gre/:id",
  );
  const greNewRoute = pluginRuntime.routes.find(
    (route) => route.pluginId === "gre" && route.path === "gre/nueva",
  );
  const canReadGre = Boolean(greDetailRoute);
  const canManageGre = Boolean(greNewRoute) && permissions.includes("gre.despatch.manage");
  const GreDetailComponent = greDetailRoute?.component as EmbeddedGreComponent | undefined;
  const GreNewComponent = greNewRoute?.component as EmbeddedGreComponent | undefined;

  const { docs, isLoading, error } = useUnifiedFeed({ includeGre: canReadGre });

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saleType, setSaleType] = useState<SalesDocumentType | null>(null);
  const [activeOrder, setActiveOrder] = useState<SalesOrder | null>(null);
  const [activeEmission, setActiveEmission] = useState<FiscalEmission | null>(null);
  const [activeCreditEmission, setActiveCreditEmission] = useState<FiscalEmission | null>(null);
  const [activeDebitEmission, setActiveDebitEmission] = useState<FiscalEmission | null>(null);
  const [activeGreId, setActiveGreId] = useState<string | null>(null);
  const [isGreNewOpen, setIsGreNewOpen] = useState(false);

  const requestedTab = searchParams.get("tab");
  const activeTab: UnifiedTab = isUnifiedTab(requestedTab) ? requestedTab : "facturas";
  const effectiveTab: UnifiedTab = activeTab === "guias" && !canReadGre ? "facturas" : activeTab;

  useEffect(() => {
    if (activeTab === "guias" && !canReadGre && !pluginRuntime.isLoading) {
      const next = new URLSearchParams(searchParams);
      next.delete("tab");
      setSearchParams(next, { replace: true });
    }
  }, [activeTab, canReadGre, pluginRuntime.isLoading, searchParams, setSearchParams]);

  const tabCounts = countByTab(docs);
  const summary = summarizeFeed(docs, effectiveTab);
  const currentTabDocs = useMemo(
    () => filterByTab(docs, effectiveTab),
    [docs, effectiveTab],
  );
  const visibleDocs = useMemo(
    () => searchDocs(currentTabDocs, search),
    [currentTabDocs, search],
  );

  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(visibleDocs.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedDocs = visibleDocs.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [effectiveTab, search]);

  const availableTabs = UNIFIED_TABS.filter(
    (tab) => tab.value !== "guias" || canReadGre,
  );

  function setTab(tab: UnifiedTab) {
    const next = new URLSearchParams(searchParams);
    if (tab === "todos") {
      next.delete("tab");
    } else {
      next.set("tab", tab);
    }
    setSearchParams(next, { replace: true });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const currentIndex = availableTabs.findIndex((tab) => tab.value === effectiveTab);
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (currentIndex + delta + availableTabs.length) % availableTabs.length;
    setTab(availableTabs[nextIndex].value);
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    buttons[nextIndex]?.focus();
  }

  function openDoc(doc: UnifiedDoc) {
    setSelectedId(doc.id);

    if (doc.note) {
      if (!doc.emission) return;
      if (doc.note.kind === "credit") {
        setActiveCreditEmission(doc.emission);
      } else {
        setActiveDebitEmission(doc.emission);
      }
      return;
    }
    if (doc.tab === "facturacion" && doc.emission) {
      setActiveEmission(doc.emission);
      return;
    }
    if (doc.tab === "guias" && doc.despatch && canReadGre) {
      setActiveGreId(doc.despatch.id);
      return;
    }
    if (doc.source === "sale" && doc.order) {
      setActiveOrder(doc.order);
    }
  }

  const newSaleItems: DropdownItem[] = [];
  if (permissions.includes("ventas.order.manage")) {
    newSaleItems.push(
      { label: "Nueva venta", onClick: () => setSaleType("NOTA_VENTA") },
      { label: "Nueva factura", onClick: () => setSaleType("FACTURA") },
      { label: "Nueva boleta", onClick: () => setSaleType("BOLETA") },
    );
  }
  if (canManageGre && GreNewComponent) {
    newSaleItems.push({ label: "Nueva guía de remisión", onClick: () => setIsGreNewOpen(true) });
  }

  return (
    <>
      <div className="space-y-5 p-4 sm:p-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold text-foreground">Centro de ventas</h1>
              <p className="text-sm text-muted-foreground">
                Ventas, SUNAT y guías en un solo lugar.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {newSaleItems.length > 0 ? (
                <DropdownMenu
                  align="end"
                  trigger={
                    <span className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90">
                      + Nueva
                      <span aria-hidden="true">▾</span>
                    </span>
                  }
                  items={newSaleItems}
                />
              ) : null}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {summary.documents} documentos · {summary.toIssue} por emitir ·{" "}
            {summary.withObservations} con observaciones
          </p>
        </div>

        {error ? <Alert title="No se pudo cargar el flujo de documentos">{error}</Alert> : null}

        <div
          role="tablist"
          aria-label="Flujo de documentos"
          onKeyDown={handleTabKeyDown}
          className="flex flex-wrap items-center gap-5 border-b border-border"
        >
          {availableTabs.map((tab) => {
            const isActive = tab.value === effectiveTab;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setTab(tab.value)}
                className={[
                  "relative -mb-px px-1 pb-2.5 pt-1 text-sm font-medium transition",
                  isActive
                    ? "text-foreground after:absolute after:-bottom-px after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                {tab.label}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  · {tabCounts[tab.value]}
                </span>
              </button>
            );
          })}
        </div>

        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por cliente, serie o número…"
          aria-label="Buscar documentos"
        />

        {visibleDocs.length > 0 ? (
          <>
            <div className="grid gap-3 grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {pagedDocs.map((doc) => (
                <DocCard
                  key={doc.id}
                  doc={doc}
                  selected={selectedId === doc.id}
                  onSelect={() => setSelectedId(doc.id)}
                  onOpen={() => openDoc(doc)}
                />
              ))}
            </div>
            <div className="flex flex-col items-center gap-2 pt-2">
              <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
              <p className="text-xs text-muted-foreground">
                Mostrando {(currentPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentPage * PAGE_SIZE, visibleDocs.length)} de {visibleDocs.length}
              </p>
            </div>
          </>
        ) : (
          <EmptyState
            title={isLoading ? "Cargando documentos…" : search ? "Sin resultados" : "Sin documentos"}
            description={
              isLoading
                ? undefined
                : search
                  ? "Ajusta la búsqueda o cambia de pestaña."
                  : effectiveTab === "todos"
                    ? "Todavía no hay ventas, emisiones ni guías registradas."
                    : TAB_PLACEHOLDER[effectiveTab]
            }
          />
        )}
      </div>

      <NewSaleDialog
        open={saleType !== null}
        initialDocumentType={saleType ?? "NOTA_VENTA"}
        onClose={() => setSaleType(null)}
      />

      <OrderActionsDialog order={activeOrder} onClose={() => setActiveOrder(null)} />

      <EmissionDetailDialog
        emission={activeEmission}
        onClose={() => setActiveEmission(null)}
      />

      <Dialog
        open={activeCreditEmission !== null}
        title="Notas de crédito"
        description={
          activeCreditEmission
            ? `Ajustes 07 sobre ${activeCreditEmission.document_type} ${activeCreditEmission.document_series}-${activeCreditEmission.document_number}`
            : undefined
        }
        onClose={() => setActiveCreditEmission(null)}
        maxWidthClassName="max-w-2xl"
        zIndexClassName="fiscal-dialog-overlay"
      >
        {activeCreditEmission ? <CreditNoteSection emission={activeCreditEmission} /> : null}
      </Dialog>

      <Dialog
        open={activeDebitEmission !== null}
        title="Notas de débito"
        description={
          activeDebitEmission
            ? `Ajustes 08 sobre ${activeDebitEmission.document_type} ${activeDebitEmission.document_series}-${activeDebitEmission.document_number}`
            : undefined
        }
        onClose={() => setActiveDebitEmission(null)}
        maxWidthClassName="max-w-2xl"
        zIndexClassName="fiscal-dialog-overlay"
      >
        {activeDebitEmission ? <DebitNoteSection emission={activeDebitEmission} /> : null}
      </Dialog>

      <Dialog
        open={activeGreId !== null}
        title="Guía de remisión"
        description={activeGreId ? `Guía ${activeGreId.slice(0, 8)}` : undefined}
        onClose={() => setActiveGreId(null)}
        maxWidthClassName="max-w-[1200px]"
        zIndexClassName="z-[990]"
      >
        {GreDetailComponent && activeGreId ? (
          <GreDetailComponent documentId={activeGreId} embedded />
        ) : null}
      </Dialog>

      <Dialog
        open={isGreNewOpen}
        title="Nueva guía de remisión"
        description="Asistente de siete pasos para remitente 09 y transportista 31."
        onClose={() => setIsGreNewOpen(false)}
        maxWidthClassName="max-w-[1200px]"
        zIndexClassName="z-[990]"
      >
        {GreNewComponent ? <GreNewComponent embedded /> : null}
      </Dialog>
    </>
  );
}
