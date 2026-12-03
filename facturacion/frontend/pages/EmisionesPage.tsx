import { useQuery } from "../../../../../apps/web/src/lib/react-query";
import { useState } from "react";
import { Badge } from "@systutor/shell/ui/badge";
import { Button } from "@systutor/shell/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@systutor/shell/ui/card";
import { PaginatedDataTable } from "@systutor/shell/ui/paginated-data-table";
import { Dialog } from "@systutor/shell/ui/dialog";
import { downloadEmissionZip, listEmissions } from "../api";
import { CreditNoteSection } from "../components/CreditNoteSection";
import { DebitNoteSection } from "../components/DebitNoteSection";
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
  const [isCreditNoteOpen, setIsCreditNoteOpen] = useState(false);
  const [isDebitNoteOpen, setIsDebitNoteOpen] = useState(false);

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
      <div className="space-y-4 p-4 sm:p-6">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Emisiones SUNAT</h1>
          <p className="text-sm text-muted-foreground">
            Historial de emisiones fiscales a SUNAT desde las órdenes de venta.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Historial de emisiones</CardTitle>
            <CardDescription>
              Comprobantes enviados, su estado tributario, intentos y respuesta de SUNAT.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block space-y-1.5 text-sm">
                <span className="block font-medium text-foreground">Estado</span>
                <select
                  value={statusFilter}
                  onChange={(e) => { setStatusFilter(e.target.value); }}
                  className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground outline-none transition focus:border-ring focus:ring-1 focus:ring-ring"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="block font-medium text-foreground">Tipo de documento</span>
                <select
                  value={docTypeFilter}
                  onChange={(e) => { setDocTypeFilter(e.target.value); }}
                  className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm text-foreground outline-none transition focus:border-ring focus:ring-1 focus:ring-ring"
                >
                  {DOC_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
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
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={selectedEmission !== null}
        title="Detalle de emisión"
        description={selectedEmission ? `${selectedEmission.document_type} ${selectedEmission.document_series}-${selectedEmission.document_number}` : undefined}
        onClose={() => {
          setSelectedEmission(null);
          setIsCreditNoteOpen(false);
        }}
        widthClassName="fiscal-dialog-400"
        maxWidthClassName="fiscal-dialog-400"
        actions={selectedEmission ? (
          <div className="flex flex-wrap justify-end gap-2">
            {selectedEmission.document_type === "FACTURA" &&
            (selectedEmission.status === "ACCEPTED" || selectedEmission.status === "ACCEPTED_WITH_OBSERVATIONS") ? (
              <Button type="button" variant="secondary" onClick={() => setIsCreditNoteOpen(true)}>
                Nota de crédito
              </Button>
            ) : null}
            {selectedEmission.document_type === "FACTURA" && (selectedEmission.status === "ACCEPTED" || selectedEmission.status === "ACCEPTED_WITH_OBSERVATIONS") ? <Button type="button" variant="secondary" onClick={() => setIsDebitNoteOpen(true)}>Nota de débito</Button> : null}
            {selectedEmission.cdr_zip_path ? (
              <Button type="button" disabled={downloadingZip} onClick={() => { void handleDownloadZip(); }}>
                {downloadingZip ? "Descargando…" : "Descargar ZIP"}
              </Button>
            ) : null}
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
      <Dialog open={isDebitNoteOpen && selectedEmission !== null} title="Nota de débito" description="Incremento fiscal SUNAT tipo 08" onClose={() => setIsDebitNoteOpen(false)} maxWidthClassName="max-w-2xl" zIndexClassName="fiscal-dialog-overlay">
        {selectedEmission ? <DebitNoteSection emission={selectedEmission} /> : null}
      </Dialog>

      <Dialog
        open={isCreditNoteOpen && selectedEmission !== null}
        title="Nota de crédito"
        description={
          selectedEmission
            ? `${selectedEmission.document_type} ${selectedEmission.document_series}-${selectedEmission.document_number}`
            : undefined
        }
        onClose={() => setIsCreditNoteOpen(false)}
        maxWidthClassName="max-w-xl"
        zIndexClassName="fiscal-dialog-overlay"
      >
        {selectedEmission ? <CreditNoteSection emission={selectedEmission} /> : null}
      </Dialog>
    </>
  );
}
