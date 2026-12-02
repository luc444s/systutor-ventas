import { useEffect, useState } from "react";

import { useMutation, useQuery, useQueryClient } from "../../../../../apps/web/src/lib/react-query";
import { Alert } from "@systutor/shell/ui/alert";
import { Badge } from "@systutor/shell/ui/badge";
import { Button } from "@systutor/shell/ui/button";
import { Dialog } from "@systutor/shell/ui/dialog";
import { Input } from "@systutor/shell/ui/input";

import { configuracionKeys, listDocumentSeries } from "../../../../configuracion/frontend/api";
import {
  createCreditNote,
  downloadCreditNoteArtifact,
  getCreditNoteBalance,
  listCreditNotes,
  reconcileCreditNote,
  repairCreditNoteArtifacts,
} from "../api";
import type { CreditNote, CreditNoteReasonCode, FiscalEmission } from "../api";
import { availableCreditNoteSeries, canIssueCreditNote, creditNoteStatusLabel } from "../creditNoteStatus";
import {
  CREDIT_NOTE_REASONS,
  buildCreditNotePayload,
  creditNoteReason,
  validateCreditNotePayload,
} from "../creditNoteReasons";

const ACCEPTED_STATUSES = new Set(["ACCEPTED", "ACCEPTED_WITH_OBSERVATIONS"]);

function saveBase64File(filename: string, mimeType: string, contentBase64: string) {
  const bytes = Uint8Array.from(atob(contentBase64), (character) => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

type CreditNoteSectionProps = {
  emission: FiscalEmission;
};

export function CreditNoteSection({ emission }: CreditNoteSectionProps) {
  const queryClient = useQueryClient();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [series, setSeries] = useState("");
  const [reasonCode, setReasonCode] = useState<CreditNoteReasonCode>("01");
  const [reason, setReason] = useState("ANULACION DE LA OPERACION");
  const [amount, setAmount] = useState("");
  const [percentage, setPercentage] = useState("");
  const [lineAmounts, setLineAmounts] = useState<Record<string, string>>({});
  const [lineQuantities, setLineQuantities] = useState<Record<string, string>>({});
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});
  const [installments, setInstallments] = useState<Array<{ number: number; amount: string; due_date: string }>>([
    { number: 1, amount: "", due_date: "" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const notesQuery = useQuery({
    queryKey: ["ventas", "credit-notes", emission.id],
    queryFn: () => listCreditNotes({ affected_document_id: emission.id }),
  });
  const balanceQuery = useQuery({
    queryKey: ["ventas", "credit-note-balance", emission.id],
    queryFn: () => getCreditNoteBalance(emission.id),
  });
  const seriesQuery = useQuery({
    queryKey: configuracionKeys.documentSeries,
    queryFn: listDocumentSeries,
  });

  const availableSeries = availableCreditNoteSeries(seriesQuery.data ?? []);
  const balance = balanceQuery.data;
  const selectedReason = creditNoteReason(reasonCode);

  useEffect(() => {
    if (!series && availableSeries.length > 0) setSeries(availableSeries[0].series);
  }, [availableSeries, series]);

  const notes = notesQuery.data ?? [];
  const eligible = emission.document_type === "FACTURA" && ACCEPTED_STATUSES.has(emission.status);
  const canIssue = canIssueCreditNote(balance, availableSeries.length);

  const formValues = {
    affectedDocumentId: emission.id,
    series,
    reasonCode,
    reason,
    amount,
    percentage,
    lineAmounts,
    lineQuantities,
    descriptions,
    installments,
  };
  const formError = validateCreditNotePayload(formValues, {
    hasCreditTerms: Boolean(balance?.has_credit_terms),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["ventas", "credit-notes", emission.id] });
    await queryClient.invalidateQueries({ queryKey: ["ventas", "credit-note-balance", emission.id] });
  };

  const createMut = useMutation({
    mutationFn: () => createCreditNote(buildCreditNotePayload(formValues), crypto.randomUUID()),
    onSuccess: async () => {
      setError(null);
      setIsFormOpen(false);
      await refresh();
    },
    onError: (cause) => setError(cause instanceof Error ? cause.message : "No se pudo emitir la nota"),
  });

  const reconcileMut = useMutation({
    mutationFn: (noteId: string) => reconcileCreditNote(noteId),
    onSuccess: refresh,
    onError: (cause) => setError(cause instanceof Error ? cause.message : "No se pudo conciliar"),
  });

  const repairMut = useMutation({
    mutationFn: (noteId: string) => repairCreditNoteArtifacts(noteId),
    onSuccess: refresh,
    onError: (cause) => setError(cause instanceof Error ? cause.message : "No se pudieron reparar los artefactos"),
  });

  const canSubmit = !formError && !createMut.isPending;

  function resetForm(nextReasonCode: CreditNoteReasonCode = "01") {
    setError(null);
    setReasonCode(nextReasonCode);
    const reasonMeta = creditNoteReason(nextReasonCode);
    setReason(reasonMeta?.label ?? "ANULACION DE LA OPERACION");
    setAmount("");
    setPercentage("");
    setLineAmounts({});
    setLineQuantities(
      Object.fromEntries(
        (balance?.lines ?? []).map((line) => [line.source_item_id, String(line.quantity_remaining)]),
      ),
    );
    setDescriptions(
      Object.fromEntries((balance?.lines ?? []).map((line) => [line.source_item_id, line.description])),
    );
    setInstallments(
      balance?.credit_terms?.length
        ? balance.credit_terms.map((row, index) => ({
            number: row.number ?? index + 1,
            amount: row.amount ?? "",
            due_date: row.due_date ?? "",
          }))
        : [{ number: 1, amount: "", due_date: "" }],
    );
  }

  async function download(note: CreditNote, kind: "xml" | "pdf" | "cdr") {
    setDownloading(`${note.id}:${kind}`);
    try {
      const artifact = await downloadCreditNoteArtifact(note.id, kind);
      saveBase64File(artifact.filename, artifact.mime_type, artifact.content_base64);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo descargar el artefacto");
    } finally {
      setDownloading(null);
    }
  }

  if (!eligible && notes.length === 0) return null;

  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-foreground">Notas de crédito</p>
          {balance ? (
            <p className="text-xs text-muted-foreground">
              Total {balance.currency} {balance.total.toFixed(2)} · Ajustado {balance.annulled.toFixed(2)} · Saldo{" "}
              {balance.remaining.toFixed(2)}
            </p>
          ) : balanceQuery.isPending ? (
            <p className="text-xs text-muted-foreground">Cargando saldo…</p>
          ) : null}
        </div>
        {eligible ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!canIssue}
            onClick={() => {
              resetForm("01");
              setIsFormOpen(true);
            }}
          >
            Emitir nota de crédito
          </Button>
        ) : null}
      </div>

      {error ? <Alert title="Nota de crédito">{error}</Alert> : null}
      {balanceQuery.isError ? (
        <Alert title="No se pudo cargar el saldo">
          <div className="space-y-2">
            <p>{balanceQuery.error instanceof Error ? balanceQuery.error.message : "Error al consultar el saldo fiscal"}</p>
            <Button type="button" variant="secondary" size="sm" onClick={() => void balanceQuery.refetch()}>
              Reintentar saldo
            </Button>
          </div>
        </Alert>
      ) : null}
      {eligible && !canIssue && balance ? (
        <p className="text-xs text-muted-foreground">
          {balance.remaining <= 0
            ? "La factura ya no tiene saldo ajustable."
            : "Configura una serie activa de nota de crédito (07) antes de emitir."}
        </p>
      ) : null}

      {notes.length > 0 ? (
        <div className="space-y-2">
          {notes.map((note) => (
            <div key={note.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium text-foreground">
                  {note.document_type} {note.series}-{note.number} · Motivo {note.reason_code} · {note.currency}{" "}
                  {note.total.toFixed(2)}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge>{creditNoteStatusLabel(note.transport_status)}</Badge>
                  <Badge>{creditNoteStatusLabel(note.tax_status)}</Badge>
                  {note.cdr_code ? <span>CDR {note.cdr_code}</span> : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {(["xml", "pdf", "cdr"] as const).map((kind) => (
                  <Button
                    key={kind}
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={downloading === `${note.id}:${kind}`}
                    onClick={() => {
                      void download(note, kind);
                    }}
                  >
                    {downloading === `${note.id}:${kind}` ? "…" : kind.toUpperCase()}
                  </Button>
                ))}
                {note.tax_status === "UNKNOWN" ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={reconcileMut.isPending}
                      onClick={() => reconcileMut.mutate(note.id)}
                    >
                      Conciliar
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={repairMut.isPending}
                      onClick={() => repairMut.mutate(note.id)}
                    >
                      Reparar artefactos
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Sin notas de crédito emitidas.</p>
      )}

      <Dialog
        open={isFormOpen}
        title="Emitir nota de crédito"
        description={`Ajuste Catálogo 09 sobre ${emission.document_type} ${emission.document_series}-${emission.document_number}`}
        onClose={() => setIsFormOpen(false)}
        maxWidthClassName="max-w-2xl"
        zIndexClassName="fiscal-dialog-overlay-top"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) createMut.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-2 text-sm text-foreground">
              <span>Serie de nota de crédito</span>
              <select
                value={series}
                onChange={(event) => setSeries(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {availableSeries.map((item) => (
                  <option key={item.id} value={item.series}>
                    {item.series}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-2 text-sm text-foreground">
              <span>Motivo SUNAT</span>
              <select
                value={reasonCode}
                onChange={(event) => resetForm(event.target.value as CreditNoteReasonCode)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {CREDIT_NOTE_REASONS.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {selectedReason ? <p className="text-xs text-muted-foreground">{selectedReason.hint}</p> : null}

          {selectedReason?.mechanism === "GLOBAL_AMOUNT" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-2 text-sm text-foreground">
                <span>Monto con IGV</span>
                <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
              </label>
              <label className="block space-y-2 text-sm text-foreground">
                <span>o porcentaje sobre valor de venta</span>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={percentage}
                  onChange={(event) => setPercentage(event.target.value)}
                />
              </label>
            </div>
          ) : null}

          {selectedReason?.mechanism === "VALUE_DECREASE" ? (
            <label className="block space-y-2 text-sm text-foreground">
              <span>Monto de disminución con IGV</span>
              <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
          ) : null}

          {selectedReason?.mechanism === "LINE_AMOUNT" ? (
            <div className="space-y-2">
              <p className="text-sm text-foreground">Descuento por línea (con IGV)</p>
              {(balance?.lines ?? []).map((line) => (
                <div key={line.source_item_id} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="min-w-40 flex-1">
                    {line.line_number}. {line.description} · saldo {line.amount_remaining.toFixed(2)}
                  </span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={lineAmounts[line.source_item_id] ?? ""}
                    onChange={(event) =>
                      setLineAmounts((current) => ({ ...current, [line.source_item_id]: event.target.value }))
                    }
                    className="w-32"
                  />
                </div>
              ))}
            </div>
          ) : null}

          {selectedReason?.mechanism === "PARTIAL_RETURN" ? (
            <div className="space-y-2">
              <p className="text-sm text-foreground">Cantidades a devolver</p>
              {(balance?.lines ?? []).map((line) => (
                <div key={line.source_item_id} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="min-w-40 flex-1">
                    {line.line_number}. {line.description} · pendiente {line.quantity_remaining}
                  </span>
                  <Input
                    type="number"
                    min="0"
                    max={line.quantity_remaining}
                    step="0.0001"
                    value={lineQuantities[line.source_item_id] ?? ""}
                    onChange={(event) =>
                      setLineQuantities((current) => ({ ...current, [line.source_item_id]: event.target.value }))
                    }
                    className="w-32"
                  />
                </div>
              ))}
            </div>
          ) : null}

          {selectedReason?.mechanism === "FULL_RETURN" ? (
            <div className="space-y-1 text-xs text-muted-foreground">
              {(balance?.lines ?? []).map((line) => (
                <p key={line.source_item_id}>
                  {line.line_number}. {line.description} · se devolverá {lineQuantities[line.source_item_id] ?? "0"} de{" "}
                  {line.quantity_remaining}
                </p>
              ))}
            </div>
          ) : null}

          {selectedReason?.mechanism === "DESCRIPTIVE" ? (
            <div className="space-y-2">
              <p className="text-sm text-foreground">Descripciones corregidas</p>
              {(balance?.lines ?? []).map((line) => (
                <label key={line.source_item_id} className="block space-y-1 text-xs">
                  <span>
                    {line.line_number}. {line.description}
                  </span>
                  <Input
                    value={descriptions[line.source_item_id] ?? ""}
                    onChange={(event) =>
                      setDescriptions((current) => ({ ...current, [line.source_item_id]: event.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
          ) : null}

          {selectedReason?.mechanism === "PAYMENT_TERMS" ? (
            <div className="space-y-2">
              {!balance?.has_credit_terms ? (
                <p className="text-xs text-muted-foreground">
                  La factura original no modela crédito con cuotas. El backend rechazará este motivo con 422.
                </p>
              ) : null}
              <p className="text-sm text-foreground">Nuevo cronograma de cuotas</p>
              {installments.map((row, index) => (
                <div key={index} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="w-14">Cuota {index + 1}</span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Importe"
                    value={row.amount}
                    onChange={(event) =>
                      setInstallments((current) =>
                        current.map((item, position) =>
                          position === index ? { ...item, amount: event.target.value } : item,
                        ),
                      )
                    }
                    className="w-32"
                  />
                  <Input
                    type="date"
                    value={row.due_date}
                    onChange={(event) =>
                      setInstallments((current) =>
                        current.map((item, position) =>
                          position === index ? { ...item, due_date: event.target.value } : item,
                        ),
                      )
                    }
                    className="w-40"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setInstallments((current) => current.filter((_, position) => position !== index))}
                  >
                    Quitar
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setInstallments((current) => [...current, { number: current.length + 1, amount: "", due_date: "" }])
                }
              >
                Agregar cuota
              </Button>
            </div>
          ) : null}

          <label className="block space-y-2 text-sm text-foreground">
            <span>Sustento</span>
            <textarea
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>

          {balance ? (
            <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <p>
                Saldo documento: {balance.currency} {balance.remaining.toFixed(2)} · Base {balance.remaining_taxable.toFixed(2)} ·
                IGV {balance.remaining_igv.toFixed(2)}
              </p>
              <p>El backend recalcula todos los importes; los valores mostrados no se envían como totales.</p>
            </div>
          ) : null}

          {formError ? <p className="text-xs text-destructive">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsFormOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {createMut.isPending ? "Emitiendo…" : "Emitir nota"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
