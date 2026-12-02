import { useQuery } from "../../../../../apps/web/src/lib/react-query";
import { useState } from "react";
import { Badge } from "@systutor/shell/ui/badge";
import { Button } from "@systutor/shell/ui/button";
import { PaginatedDataTable } from "@systutor/shell/ui/paginated-data-table";
import { Dialog } from "@systutor/shell/ui/dialog";
import { CommerceSection } from "../../../../commerce/frontend/components";
import { downloadEmissionZip, listEmissions } from "../api";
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
  const [selectedEmission, setSelectedEmission] = useState<FiscalEmission | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const handleDownloadZip = async () => {
    if (!selectedEmission) return;
    setDownloadingZip(true);
    try {
      const download = await downloadEmissionZip(selectedEmission.id);
      const bytes = Uint8Array.from(atob(download.content_base64), (character) => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: download.mime_type }));
      const link = document.createElement("a");
      link.href = url;
      link.download = download.filename;
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  };

  const emissionsQuery = useQuery({
    queryKey: ["ventas", "emissions", "list", { status: statusFilter, docType: docTypeFilter }],
    queryFn: () =>
      listEmissions({
        emit_status: statusFilter || undefined,
        document_type: docTypeFilter || undefined,
        limit: 10,
        offset: 0,
      }),
  });

  const emissions = emissionsQuery.data?.items ?? [];

  return (
    <>
      <CommerceSection
        title="Emisiones SUNAT"
        description="Historial de emisiones fiscales a SUNAT desde las órdenes de venta."
      >
        <div className="flex gap-2">
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); }}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <select
            value={docTypeFilter}
            onChange={(e) => { setDocTypeFilter(e.target.value); }}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            {DOC_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <PaginatedDataTable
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
          pageSize={10}
        />
      </CommerceSection>

      <Dialog
        open={selectedEmission !== null}
        title="Detalle de emisión"
        description={selectedEmission ? `${selectedEmission.document_type} ${selectedEmission.document_series}-${selectedEmission.document_number}` : undefined}
        onClose={() => setSelectedEmission(null)}
        widthClassName="w-[400px]"
        maxWidthClassName="max-w-[400px]"
        actions={selectedEmission?.cdr_zip_path ? (
          <div className="flex justify-end">
            <Button type="button" disabled={downloadingZip} onClick={() => { void handleDownloadZip(); }}>
              {downloadingZip ? "Descargando…" : "Descargar ZIP"}
            </Button>
          </div>
        ) : undefined}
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
