import { useQuery } from "../../../../../apps/web/src/lib/react-query";
import { useState } from "react";
import { Badge } from "@systutor/shell/ui/badge";
import { Button } from "@systutor/shell/ui/button";
import { DataTable } from "@systutor/shell/ui/data-table";
import { Dialog } from "@systutor/shell/ui/dialog";
import { CommerceSection } from "../../../../commerce/frontend/components";
import { listEmissions, getEmission } from "../api";
import { FiscalStatusBadge } from "../components/FiscalStatusBadge";
import type { FiscalEmission, FiscalEmissionStatus } from "../api";

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "PENDING", label: "Pendiente" },
  { value: "SENDING", label: "Enviando" },
  { value: "ACCEPTED", label: "Aceptado" },
  { value: "REJECTED", label: "Rechazado" },
  { value: "ERROR", label: "Error" },
  { value: "UNKNOWN", label: "Desconocido" },
];

const DOC_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "FACTURA", label: "Factura" },
  { value: "BOLETA", label: "Boleta" },
];

export function EmisionesPage() {
  const [statusFilter, setStatusFilter] = useState("");
  const [docTypeFilter, setDocTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [selectedEmission, setSelectedEmission] = useState<FiscalEmission | null>(null);

  const emissionsQuery = useQuery({
    queryKey: ["ventas", "emissions", "list", { status: statusFilter, docType: docTypeFilter, page }],
    queryFn: () =>
      listEmissions({
        emit_status: statusFilter || undefined,
        document_type: docTypeFilter || undefined,
        limit: 20,
        offset: (page - 1) * 20,
      }),
  });

  const emissions = emissionsQuery.data?.items ?? [];
  const total = emissionsQuery.data?.total ?? 0;
  const totalPages = Math.ceil(total / 20);

  return (
    <>
      <CommerceSection
        title="Emisiones SUNAT"
        description="Historial de emisiones fiscales a SUNAT desde las órdenes de venta."
      >
        <div className="flex gap-2">
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <select
            value={docTypeFilter}
            onChange={(e) => { setDocTypeFilter(e.target.value); setPage(1); }}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            {DOC_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <DataTable
          onRowClick={(row) => setSelectedEmission(row)}
          columns={[
            {
              key: "doc",
              header: "Documento",
              render: (row) => `${row.document_type} ${row.document_series}-${row.document_number}`,
            },
            {
              key: "status",
              header: "Estado",
              render: (row) => <FiscalStatusBadge status={row.status} />,
            },
            { key: "attempts", header: "Intentos", render: (row) => String(row.attempt_count) },
            {
              key: "last_attempt",
              header: "Último intento",
              render: (row) => row.last_attempt_at ? new Date(row.last_attempt_at).toLocaleString() : "-",
            },
          ]}
          rows={emissions}
          rowKey={(row) => row.id}
          emptyMessage="No hay emisiones registradas."
        />

        {totalPages > 1 ? (
          <div className="flex justify-center gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span className="px-3 py-2 text-sm">{page} / {totalPages}</span>
            <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
              Siguiente
            </Button>
          </div>
        ) : null}
      </CommerceSection>

      <Dialog
        open={selectedEmission !== null}
        title="Detalle de emisión"
        description={selectedEmission ? `${selectedEmission.document_type} ${selectedEmission.document_series}-${selectedEmission.document_number}` : undefined}
        onClose={() => setSelectedEmission(null)}
        maxWidthClassName="max-w-lg"
      >
        {selectedEmission && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-medium">Estado:</span>
              <FiscalStatusBadge status={selectedEmission.status} />
            </div>
            {selectedEmission.sunat_code && (
              <div><span className="font-medium">Código SUNAT:</span> {selectedEmission.sunat_code}</div>
            )}
            {selectedEmission.sunat_description && (
              <div><span className="font-medium">Descripción SUNAT:</span> {selectedEmission.sunat_description}</div>
            )}
            {selectedEmission.sunat_error_code && (
              <div><span className="font-medium">Error código:</span> {selectedEmission.sunat_error_code}</div>
            )}
            {selectedEmission.sunat_error_message && (
              <div><span className="font-medium">Error mensaje:</span> {selectedEmission.sunat_error_message}</div>
            )}
            {selectedEmission.xml_signed_hash && (
              <div><span className="font-medium">XML hash:</span> <code className="break-all text-xs">{selectedEmission.xml_signed_hash}</code></div>
            )}
            {selectedEmission.xml_filename && (
              <div><span className="font-medium">XML filename:</span> {selectedEmission.xml_filename}</div>
            )}
            <div><span className="font-medium">Intentos:</span> {selectedEmission.attempt_count}</div>
            {selectedEmission.last_attempt_at && (
              <div><span className="font-medium">Último intento:</span> {new Date(selectedEmission.last_attempt_at).toLocaleString()}</div>
            )}
            <div><span className="font-medium">Creado:</span> {new Date(selectedEmission.created_at).toLocaleString()}</div>
          </div>
        )}
      </Dialog>
    </>
  );
}
