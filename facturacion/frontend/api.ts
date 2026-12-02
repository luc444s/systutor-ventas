import { apiRequest } from "@systutor/shell/api/client";

function buildQuery(params: Record<string, unknown>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    query.set(key, String(value));
  }
  const qs = query.toString();
  return qs ? `?${qs}` : "";
}

export type FiscalEmissionStatus = "PENDING" | "SENDING" | "ACCEPTED" | "REJECTED" | "ERROR" | "UNKNOWN";

export type FiscalEmission = {
  id: string;
  order_id: string;
  document_type: string;
  document_series: string;
  document_number: number;
  status: FiscalEmissionStatus;
  sunat_code: string | null;
  sunat_description: string | null;
  sunat_notes: string | null;
  sunat_error_code: string | null;
  sunat_error_message: string | null;
  xml_filename: string | null;
  xml_signed_hash: string | null;
  cdr_zip_path: string | null;
  cdr_zip_hash: string | null;
  cdr_zip_size: number | null;
  attempt_count: number;
  last_attempt_at: string | null;
  created_at: string;
  updated_at: string;
};

export type EmissionZipDownload = {
  filename: string;
  mime_type: "application/zip";
  content_base64: string;
};

export type FiscalEmissionPage = {
  items: FiscalEmission[];
  total: number;
  limit: number;
  offset: number;
};

const EMISSIONS_BASE = "/api/v1/plugins/ventas/emissions";
const ORDERS_BASE = "/api/v1/plugins/ventas/orders";

export function listEmissions(params: Record<string, unknown> = {}) {
  return apiRequest<FiscalEmissionPage>(`${EMISSIONS_BASE}${buildQuery(params)}`);
}

export function getEmission(id: string) {
  return apiRequest<FiscalEmission>(`${EMISSIONS_BASE}/${id}`);
}

export function downloadEmissionZip(id: string) {
  return apiRequest<EmissionZipDownload>(`${EMISSIONS_BASE}/${id}/zip`);
}

export function emitSunatOrder(orderId: string) {
  return apiRequest<FiscalEmission>(`${ORDERS_BASE}/${orderId}/emit-sunat`, {
    method: "POST",
  });
}

export function retryEmission(emissionId: string) {
  return apiRequest<FiscalEmission>(`${EMISSIONS_BASE}/${emissionId}/retry`, {
    method: "POST",
  });
}

export function listOrderEmissions(orderId: string, params: Record<string, unknown> = {}) {
  return apiRequest<FiscalEmissionPage>(`${ORDERS_BASE}/${orderId}/emissions${buildQuery(params)}`);
}
