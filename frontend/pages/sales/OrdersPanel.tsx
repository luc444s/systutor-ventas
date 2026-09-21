import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "../../../../../apps/web/src/lib/react-query";
import { Link } from "../../../../../apps/web/src/lib/router";
import { Alert } from "@systutor/shell/ui/alert";
import { Badge } from "@systutor/shell/ui/badge";
import { Button } from "@systutor/shell/ui/button";
import { Combobox } from "@systutor/shell/ui/combobox";
import { DataTable } from "@systutor/shell/ui/data-table";
import { Dialog } from "@systutor/shell/ui/dialog";
import { Input } from "@systutor/shell/ui/input";
import { CommerceSection } from "../../../../commerce/frontend/components";
import { listCustomers } from "../../../../crm/frontend/api";
import { listAllProducts, listProductPrices } from "../../../../productos/frontend/api";
import { createOrder, listOrders } from "../../api";
import type { SalesDocumentType, SalesOrder, SalesOrderItemPayload } from "../../types";
import type { ProductListItem } from "../../../../productos/frontend/types";

const STATUS_BADGE: Record<string, string> = {
  DRAFT: "border-border bg-muted text-muted-foreground",
  CONFIRMED: "border-primary/30 bg-primary/10 text-primary",
  PARTIAL: "border-warning/30 bg-warning/10 text-warning",
  DISPATCHED: "border-success/30 bg-success/10 text-success",
  CLOSED: "border-border bg-secondary text-secondary-foreground",
  CANCELLED: "border-destructive/30 bg-destructive/10 text-destructive",
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Borrador",
  CONFIRMED: "Confirmado",
  PARTIAL: "Parcial",
  DISPATCHED: "Despachado",
  CLOSED: "Cerrado",
  CANCELLED: "Cancelado",
};

type OrdersPanelProps = {
  error: string | null;
  setError: (value: string | null) => void;
  products: ProductListItem[];
  onOrderClick: (order: SalesOrder) => void;
  onOpenReport: () => void;
};

export function OrdersPanel({ error, setError, products, onOrderClick, onOpenReport }: OrdersPanelProps) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isItemDialogOpen, setIsItemDialogOpen] = useState(false);
  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(null);
  const [batchTotalTouched, setBatchTotalTouched] = useState(false);
  const [itemPriceError, setItemPriceError] = useState<string | null>(null);
  const [itemDraft, setItemDraft] = useState<{ product_id: string; quantity: string; unit_price: string; line_total: string; tax_rate: string }>({
    product_id: "",
    quantity: "1",
    unit_price: "",
    line_total: "",
    tax_rate: "18",
  });
  const [createForm, setCreateForm] = useState<{
    document_type: SalesDocumentType;
    customer_id: string;
    customer_name: string;
    customer_document_type: string;
    customer_document_number: string;
    customer_address: string;
    items: SalesOrderItemPayload[];
    notes: string;
  }>({
    document_type: "NOTA_VENTA",
    customer_id: "",
    customer_name: "",
    customer_document_type: "",
    customer_document_number: "",
    customer_address: "",
    items: [],
    notes: "",
  });

  const ordersQuery = useQuery({
    queryKey: ["ventas", "orders", { status: statusFilter, page }],
    queryFn: () => listOrders({ status: statusFilter || undefined, limit: 20, offset: (page - 1) * 20 }),
  });
  const customersQuery = useQuery({
    queryKey: ["crm", "customers", "ventas-orders-picker"],
    queryFn: () => listCustomers({ limit: 100, offset: 0 }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      createOrder({
        document_type: createForm.document_type,
        customer_id: createForm.customer_id || null,
        customer_name: createForm.customer_name || null,
        customer_document_type: createForm.customer_document_type || null,
        customer_document_number: createForm.customer_document_number || null,
        customer_address: createForm.customer_address || null,
        items: createForm.items,
        notes: createForm.notes || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ventas", "orders"] });
      setIsCreateOpen(false);
      setCreateForm({
        document_type: "NOTA_VENTA",
        customer_id: "",
        customer_name: "",
        customer_document_type: "",
        customer_document_number: "",
        customer_address: "",
        items: [],
        notes: "",
      });
      setError(null);
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Error al crear pedido"),
  });

  const customers = customersQuery.data?.items ?? [];
  const customerOptions = customers.map((customer) => ({
    value: customer.id,
    label: customer.display_name ?? customer.legal_name ?? customer.document_number ?? "Sin nombre",
  }));
  const rucCustomerOptions = customers
    .filter((customer) => customer.document_type_code === "RUC" && customer.document_number)
    .map((customer) => ({
      value: customer.id,
      label: customer.display_name ?? customer.legal_name ?? customer.document_number ?? "Sin nombre",
    }));
  const productOptions = products.map((product) => ({ value: product.id, label: `${product.sku} · ${product.name}` }));
  const itemRows = createForm.items.map((item, index) => ({ ...item, index }));
  const fiscalTotals = createForm.items.reduce(
    (totals, item) => {
      const lineTotal = Number(item.line_total ?? item.quantity * item.unit_price);
      const taxRate = Number(item.tax_rate ?? 18);
      const taxable = taxRate === 0 ? lineTotal : lineTotal / (1 + taxRate / 100);
      const igv = lineTotal - taxable;
      return {
        taxable: totals.taxable + taxable,
        igv: totals.igv + igv,
        total: totals.total + lineTotal,
      };
    },
    { taxable: 0, igv: 0, total: 0 },
  );
  const inferredLineTotal = (() => {
    const quantity = Number(itemDraft.quantity.trim().replace(",", "."));
    const unitPrice = Number(itemDraft.unit_price.trim().replace(",", "."));
    if (!quantity || !unitPrice) return null;
    return Number((quantity * unitPrice).toFixed(2));
  })();
  const orders = ordersQuery.data?.items ?? [];
  const total = ordersQuery.data?.total ?? 0;
  const totalPages = Math.ceil(total / 20);

  useEffect(() => {
    if (!isItemDialogOpen || batchTotalTouched) return;
    setItemDraft((current) => {
      const nextLineTotal = inferredLineTotal === null ? "" : String(inferredLineTotal);
      return current.line_total === nextLineTotal ? current : { ...current, line_total: nextLineTotal };
    });
  }, [batchTotalTouched, inferredLineTotal, isItemDialogOpen]);

  function openNewItemDialog() {
    setEditingItemIndex(null);
    setItemDraft({ product_id: "", quantity: "1", unit_price: "", line_total: "", tax_rate: "18" });
    setBatchTotalTouched(false);
    setItemPriceError(null);
    setIsItemDialogOpen(true);
  }

  function openEditItemDialog(index: number) {
    const item = createForm.items[index];
    if (!item) return;
    setEditingItemIndex(index);
    setItemDraft({
      product_id: item.product_id,
      quantity: String(item.quantity),
      unit_price: String(item.unit_price),
      line_total: String(item.line_total ?? Number((item.quantity * item.unit_price).toFixed(2))),
      tax_rate: String(item.tax_rate ?? 18),
    });
    setBatchTotalTouched(false);
    setItemPriceError(null);
    setIsItemDialogOpen(true);
  }

  async function applyProductPrice(productId: string) {
    setItemPriceError(null);
    setItemDraft((current) => ({ ...current, product_id: productId, unit_price: "", line_total: "" }));
    if (!productId) return;
    try {
      const prices = await listProductPrices(productId);
      const today = new Date().toISOString().slice(0, 10);
      const activePrices = prices.filter((price) => !price.valid_to || price.valid_to >= today);
      const selectedPrice = activePrices.find((price) => price.price_list === "UNITARIO") ?? activePrices[0];
      if (!selectedPrice) {
        setItemPriceError("El producto no tiene precio vigente en productos.");
        return;
      }
      setItemDraft((current) => ({ ...current, unit_price: String(selectedPrice.amount) }));
      setBatchTotalTouched(false);
    } catch (err) {
      setItemPriceError(err instanceof Error ? err.message : "Error al cargar precio del producto");
    }
  }

  function saveItemDraft() {
    const normalizedUnitPrice = itemDraft.unit_price.trim().replace(",", ".");
    const normalizedQuantity = itemDraft.quantity.trim().replace(",", ".");
    const normalizedLineTotal = itemDraft.line_total.trim().replace(",", ".");
    const parsedTaxRate = Number(itemDraft.tax_rate.trim().replace(",", "."));
    const parsedLineTotal = normalizedLineTotal ? Number(normalizedLineTotal) : inferredLineTotal;
    const nextItem: SalesOrderItemPayload = {
      product_id: itemDraft.product_id,
      quantity: Number(normalizedQuantity) || 0,
      unit_price: Number(normalizedUnitPrice) || 0,
      line_total: parsedLineTotal ?? undefined,
      tax_rate: Number.isFinite(parsedTaxRate) ? parsedTaxRate : 18,
    };
    setCreateForm((current) => {
      const items = [...current.items];
      if (editingItemIndex === null) {
        return { ...current, items: [...items, nextItem] };
      }
      items[editingItemIndex] = nextItem;
      return { ...current, items };
    });
    setIsItemDialogOpen(false);
    setBatchTotalTouched(false);
  }

  function removeItem(index: number) {
    setCreateForm((current) => ({ ...current, items: current.items.filter((_, currentIndex) => currentIndex !== index) }));
  }

  return (
    <>
      <CommerceSection
        title="Órdenes de venta"
        description="Gestiona órdenes de clientes y cruza el flujo comercial con CRM, inventario y logística."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onOpenReport}>Reporte de ventas</Button>
            <Link to="/app/crm/customers">
              <Button variant="secondary">Clientes</Button>
            </Link>
            <Button
              onClick={() => {
                setCreateForm({
                  document_type: "NOTA_VENTA",
                  customer_id: "",
                  customer_name: "",
                  customer_document_type: "",
                  customer_document_number: "",
                  customer_address: "",
                  items: [],
                  notes: "",
                });
                setError(null);
                setIsCreateOpen(true);
              }}
            >
              Nueva orden
            </Button>
          </div>
        }
      >
        {error ? <Alert title="Error">{error}</Alert> : null}

        <div className="flex gap-2">
          <div className="max-w-xs">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">Todos</option>
              <option value="DRAFT">Borrador</option>
              <option value="CONFIRMED">Confirmado</option>
              <option value="PARTIAL">Parcial</option>
              <option value="DISPATCHED">Despachado</option>
              <option value="CANCELLED">Cancelado</option>
              <option value="CLOSED">Cerrado</option>
            </select>
          </div>
        </div>

        <DataTable
          onRowClick={onOrderClick}
          columns={[
            { key: "doc", header: "Documento", render: (row) => row.document_full_number ?? "-" },
            { key: "customer", header: "Cliente", render: (row) => row.customer?.name ?? row.customer_name ?? "-" },
            {
              key: "status",
              header: "Estado",
              render: (row) => <Badge className={STATUS_BADGE[row.status] ?? ""}>{STATUS_LABEL[row.status] ?? row.status}</Badge>,
            },
            { key: "date", header: "Fecha", render: (row) => row.order_date },
          ]}
          rows={orders}
          rowKey={(row) => row.id}
          emptyMessage="No hay órdenes de venta."
        />

        {totalPages > 1 ? (
          <div className="flex justify-center gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span className="px-3 py-2 text-sm">
              {page} / {totalPages}
            </span>
            <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
              Siguiente
            </Button>
          </div>
        ) : null}

        <Dialog
          open={isCreateOpen}
          title="Nueva orden de venta"
          description="Selecciona cliente y agrega productos."
          onClose={() => setIsCreateOpen(false)}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
          >
            <label className="block space-y-2 text-sm text-foreground">
              <span>Tipo de documento</span>
              <select
                value={createForm.document_type}
                onChange={(e) => {
                  const documentType = e.target.value as SalesDocumentType;
                  setCreateForm((current) => ({
                    ...current,
                    document_type: documentType,
                    customer_id: "",
                    customer_name: "",
                    customer_document_type: documentType === "BOLETA" ? "1" : "",
                    customer_document_number: "",
                    customer_address: "",
                  }));
                }}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="FACTURA">Factura</option>
                <option value="BOLETA">Boleta</option>
                <option value="NOTA_VENTA">Nota de venta</option>
              </select>
            </label>
            {createForm.document_type === "FACTURA" ? (
              <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-4">
                <label className="block space-y-2 text-sm text-foreground">
                  <span>Cliente RUC registrado opcional</span>
                  <Combobox
                    value={createForm.customer_id}
                    onChange={(value) => {
                      const selected = customers.find((customer) => customer.id === value);
                      setCreateForm((current) => ({
                        ...current,
                        customer_id: value,
                        customer_name: selected?.display_name ?? selected?.legal_name ?? current.customer_name,
                        customer_document_type: selected?.document_type_code ?? (current.customer_document_type || "RUC"),
                        customer_document_number: selected?.document_number ?? current.customer_document_number,
                        customer_address: selected?.fiscal_address_summary ?? current.customer_address,
                      }));
                    }}
                    options={rucCustomerOptions}
                    placeholder="Usar cliente existente"
                    searchPlaceholder="Buscar cliente"
                  />
                </label>
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="block space-y-2 text-sm text-foreground">
                    <span>RUC *</span>
                    <Input value={createForm.customer_document_number} onChange={(e) => setCreateForm((current) => ({ ...current, customer_document_number: e.target.value }))} placeholder="11 dígitos" />
                  </label>
                  <label className="block space-y-2 text-sm text-foreground">
                    <span>Razón social / nombre completo *</span>
                    <Input value={createForm.customer_name} onChange={(e) => setCreateForm((current) => ({ ...current, customer_name: e.target.value }))} />
                  </label>
                </div>
                <label className="block space-y-2 text-sm text-foreground">
                  <span>Dirección fiscal</span>
                  <Input value={createForm.customer_address} onChange={(e) => setCreateForm((current) => ({ ...current, customer_address: e.target.value }))} placeholder="Dirección fiscal del cliente" />
                </label>
              </div>
            ) : (
              <div className="space-y-4">
                <label className="block space-y-2 text-sm text-foreground">
                  <span>Cliente registrado opcional</span>
                  <Combobox
                    value={createForm.customer_id}
                    onChange={(value) => {
                      const selected = customers.find((customer) => customer.id === value);
                      setCreateForm((current) => ({
                        ...current,
                        customer_id: value,
                        customer_name: selected?.display_name ?? selected?.legal_name ?? current.customer_name,
                        customer_document_type: selected?.document_type_code ?? current.customer_document_type,
                        customer_document_number: selected?.document_number ?? current.customer_document_number,
                        customer_address: selected?.fiscal_address_summary ?? current.customer_address,
                      }));
                    }}
                    options={customerOptions}
                    placeholder="Sin cliente registrado"
                    searchPlaceholder="Buscar cliente"
                  />
                </label>
                <div className="grid gap-4 md:grid-cols-3">
                  <label className="block space-y-2 text-sm text-foreground">
                    <span>Nombre del cliente</span>
                    <Input value={createForm.customer_name} onChange={(e) => setCreateForm((current) => ({ ...current, customer_name: e.target.value }))} />
                  </label>
                  <label className="block space-y-2 text-sm text-foreground">
                    <span>Tipo doc.</span>
                    <Input value={createForm.document_type === "BOLETA" ? "DNI" : createForm.customer_document_type} onChange={(e) => setCreateForm((current) => ({ ...current, customer_document_type: e.target.value }))} placeholder="DNI" disabled={createForm.document_type === "BOLETA"} />
                  </label>
                  <label className="block space-y-2 text-sm text-foreground">
                    <span>Número doc.</span>
                    <Input value={createForm.customer_document_number} onChange={(e) => setCreateForm((current) => ({ ...current, customer_document_number: e.target.value }))} placeholder={createForm.document_type === "BOLETA" ? "8 dígitos (DNI)" : ""} />
                  </label>
                  <label className="block space-y-2 text-sm text-foreground md:col-span-3">
                    <span>Dirección</span>
                    <Input value={createForm.customer_address} onChange={(e) => setCreateForm((current) => ({ ...current, customer_address: e.target.value }))} />
                  </label>
                </div>
              </div>
            )}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-foreground">Productos</span>
                <Button type="button" variant="secondary" onClick={openNewItemDialog}>
                  + Agregar
                </Button>
              </div>
              <DataTable
                dense
                columns={[
                  {
                    key: "product",
                    header: "Producto",
                    render: (row: (typeof itemRows)[number]) => productOptions.find((option) => option.value === row.product_id)?.label ?? "Sin producto",
                  },
                  { key: "quantity", header: "Cantidad", render: (row: (typeof itemRows)[number]) => row.quantity },
                  { key: "unit_price", header: "Precio unitario", render: (row: (typeof itemRows)[number]) => row.unit_price },
                  { key: "tax_rate", header: "IGV %", render: (row: (typeof itemRows)[number]) => row.tax_rate ?? 18 },
                  {
                    key: "line_total",
                    header: "Total",
                    render: (row: (typeof itemRows)[number]) => row.line_total ?? Number((row.quantity * row.unit_price).toFixed(2)),
                  },
                  {
                    key: "actions",
                    header: "",
                    render: (row: (typeof itemRows)[number]) => (
                      <div className="flex gap-2">
                        <Button type="button" variant="secondary" size="sm" onClick={() => openEditItemDialog(row.index)}>
                          Editar
                        </Button>
                        <Button type="button" variant="secondary" size="sm" onClick={() => removeItem(row.index)}>
                          X
                        </Button>
                      </div>
                    ),
                  },
                ]}
                rows={itemRows}
                rowKey={(row) => String(row.index)}
                emptyMessage="Todavía no agregaste productos."
              />
            </div>
            <div className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4 text-sm md:grid-cols-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Op. gravada</p>
                <p className="font-semibold">S/ {fiscalTotals.taxable.toFixed(2)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">IGV</p>
                <p className="font-semibold">S/ {fiscalTotals.igv.toFixed(2)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Total</p>
                <p className="font-semibold">S/ {fiscalTotals.total.toFixed(2)}</p>
              </div>
            </div>
            <label className="block space-y-2 text-sm text-foreground">
              <span>Notas</span>
              <Input value={createForm.notes} onChange={(e) => setCreateForm((current) => ({ ...current, notes: e.target.value }))} />
            </label>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setIsCreateOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={createMut.isPending || (createForm.document_type === "FACTURA" && (!createForm.customer_document_number || !createForm.customer_name)) || (createForm.document_type === "BOLETA" && (!/^\d{8}$/.test(createForm.customer_document_number) || !createForm.customer_name))}>
                {createMut.isPending ? "Creando..." : "Crear pedido"}
              </Button>
            </div>
          </form>
        </Dialog>

        <Dialog
          open={isItemDialogOpen}
          title={editingItemIndex === null ? "Agregar producto" : "Editar producto"}
          description="Selecciona el producto y completa cantidad, precio unitario y total antes de volver a la tabla."
          onClose={() => setIsItemDialogOpen(false)}
          maxWidthClassName="max-w-xl"
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveItemDraft();
            }}
          >
            <label className="block space-y-2 text-sm text-foreground">
              <span>Producto</span>
              <Combobox
                value={itemDraft.product_id}
                onChange={(value) => { void applyProductPrice(value); }}
                options={productOptions}
                placeholder="Buscar producto"
                searchPlaceholder="SKU o nombre"
              />
            </label>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block space-y-2 text-sm text-foreground">
                <span>Cantidad</span>
                <Input value={itemDraft.quantity} onChange={(e) => setItemDraft((current) => ({ ...current, quantity: e.target.value }))} placeholder="1" />
              </label>
              <label className="block space-y-2 text-sm text-foreground">
                <span>Precio unitario</span>
                <Input value={itemDraft.unit_price} onChange={(e) => { setItemPriceError(null); setItemDraft((current) => ({ ...current, unit_price: e.target.value })); }} placeholder="Precio con IGV" />
              </label>
              <label className="block space-y-2 text-sm text-foreground">
                <span>IGV %</span>
                <Input value={itemDraft.tax_rate} onChange={(e) => setItemDraft((current) => ({ ...current, tax_rate: e.target.value }))} placeholder="18" />
              </label>
              <div className="space-y-2">
                <label className="block space-y-2 text-sm text-foreground">
                  <span>Total</span>
                  <Input
                    value={itemDraft.line_total}
                    onChange={(e) => { setBatchTotalTouched(true); setItemDraft((current) => ({ ...current, line_total: e.target.value })); }}
                    placeholder="Total con IGV"
                  />
                </label>
                <p className="text-xs text-muted-foreground">Se autocalcula con cantidad y precio, pero puedes modificarlo.</p>
              </div>
            </div>
            {itemPriceError ? <Alert title="Precio requerido">{itemPriceError}</Alert> : null}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setIsItemDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!itemDraft.product_id || !itemDraft.unit_price}>
                Guardar
              </Button>
            </div>
          </form>
        </Dialog>
      </CommerceSection>
    </>
  );
}
