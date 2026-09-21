from __future__ import annotations

import os
from datetime import date
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.orm import Session

from plugins.ventas.backend.models import SalesOrder

_PROJECT_ROOT = Path(__file__).resolve().parents[5]  # plugins/ventas/facturacion/backend/services/ → librefact/
_ENV_FILE = _PROJECT_ROOT / ".env"


def _load_env() -> None:
    """Load missing SUNAT settings from .env at project root."""
    if not _ENV_FILE.exists():
        return
    for raw_line in _ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key and key not in os.environ:
            os.environ[key] = value.strip()


def _get_tenant_config(db: Session, *, tenant_id: str) -> dict:
    """Retrieve company config for issuer info from environment variables."""
    _load_env()
    ruc = os.environ.get("LIBREFACT_SUNAT_RUC", "")
    legal_name = os.environ.get("LIBREFACT_SUNAT_ISSUER_LEGAL_NAME", "LIBREFACT BETA TEST")
    address = _get_issuer_address_config()
    if not ruc:
        raise ValueError("LIBREFACT_SUNAT_RUC no configurado en variables de entorno")
    return {
        "ruc": ruc,
        "legal_name": legal_name,
        "address": address,
    }


def _get_issuer_address_config() -> dict:
    legacy_address = os.environ.get("LIBREFACT_SUNAT_ISSUER_ADDRESS", "")
    address = {
        "ubigueo": os.environ.get("LIBREFACT_SUNAT_ISSUER_UBIGEO", ""),
        "cod_local": os.environ.get("LIBREFACT_SUNAT_ISSUER_COD_LOCAL", "0000") or "0000",
        "direccion": os.environ.get("LIBREFACT_SUNAT_ISSUER_DIRECCION", ""),
        "departamento": os.environ.get("LIBREFACT_SUNAT_ISSUER_DEPARTAMENTO", ""),
        "provincia": os.environ.get("LIBREFACT_SUNAT_ISSUER_PROVINCIA", ""),
        "distrito": os.environ.get("LIBREFACT_SUNAT_ISSUER_DISTRITO", ""),
        "codigo_pais": os.environ.get("LIBREFACT_SUNAT_ISSUER_PAIS", "PE") or "PE",
    }
    if any(value for key, value in address.items() if key not in {"cod_local", "codigo_pais"}):
        return address
    return {"cod_local": "0000", "direccion": legacy_address or "Sin direccion", "codigo_pais": "PE"}


def _get_product_name(db: Session, *, tenant_id: str, product_id: str) -> str:
    return _get_product_details(db, tenant_id=tenant_id, product_id=product_id)["name"]


def _get_product_details(db: Session, *, tenant_id: str, product_id: str) -> dict[str, str | None]:
    row = db.execute(
        text(
            """
            SELECT
                p.name,
                p.sku,
                p.tax_product_code,
                p.tax_product_scheme,
                u.tax_unit_code,
                u.tax_unit_scheme
            FROM prod_products p
            JOIN prod_units u ON u.id = p.unit_id
            WHERE p.id = :product_id AND p.tenant_id = :tenant_id
            LIMIT 1
            """
        ),
        {"product_id": product_id, "tenant_id": tenant_id},
    ).first()
    if row is None:
        return {
            "name": "Producto",
            "sku": None,
            "product_code": None,
            "product_scheme": None,
            "unit_code": None,
            "unit_scheme": None,
        }
    product_code = row.tax_product_code or None
    unit_code = row.tax_unit_code or None
    return {
        "name": row.name or "Producto",
        "sku": row.sku or None,
        "product_code": product_code,
        "product_scheme": row.tax_product_scheme or ("UNSPSC" if product_code else None),
        "unit_code": unit_code,
        "unit_scheme": row.tax_unit_scheme or ("SUNAT_03" if unit_code else None),
    }


def map_order_to_adapter_payload(db: Session, *, order: SalesOrder) -> dict:
    """Map a SalesOrder to the adapter emit payload."""
    config = _get_tenant_config(db, tenant_id=order.tenant_id)

    doc_type = "invoice" if order.document_type == "FACTURA" else "boleta"
    cust_doc_type = "6" if order.document_type == "FACTURA" else "1"
    cust_doc_number = order.customer_document_number or ""
    cust_name = order.customer_name or ""

    if order.document_type == "FACTURA" and (not cust_doc_number or len(cust_doc_number) != 11):
        raise ValueError(f"La factura requiere RUC del cliente (11 dígitos). Actual: '{cust_doc_number}'")

    items = []
    total_taxable = 0.0
    total_igv = 0.0
    total_total = 0.0

    for item in order.items:
        unit_price = float(item.unit_price)
        quantity = float(item.quantity)
        tax_rate_value = getattr(item, "tax_rate", None)
        tax_rate = float(18 if tax_rate_value is None else tax_rate_value)
        tax_factor = 1 + (tax_rate / 100)
        unit_value = round(unit_price / tax_factor, 2)
        igv_line = round(float(item.line_total) - (unit_value * quantity), 2)
        total_line = round(unit_value * quantity + igv_line, 2)

        product_details = _get_product_details(db, tenant_id=order.tenant_id, product_id=item.product_id)

        payload_item = {
            "description": product_details["name"],
            "quantity": quantity,
            "unit_value": unit_value,
            "igv": igv_line,
            "tax_rate": tax_rate,
            "total": total_line,
        }
        for payload_key in ("sku", "product_code", "product_scheme", "unit_code", "unit_scheme"):
            value = product_details.get(payload_key)
            if value:
                payload_item[payload_key] = value
        items.append(payload_item)
        total_taxable += unit_value * quantity
        total_igv += igv_line
        total_total += total_line

    total_taxable = round(total_taxable, 2)
    total_igv = round(total_igv, 2)
    total_total = round(total_total, 2)

    order_date: date = order.order_date

    return {
        "tax_authority": {
            "country": "PE",
            "code": "SUNAT",
            "provider": "greenter",
        },
        "document": {
            "type": doc_type,
            "serie": order.document_series or "",
            "number": order.document_number or 0,
            "currency": "PEN",
            "issue_date": order_date.isoformat(),
        },
        "issuer": {
            "ruc": config["ruc"],
            "legal_name": config["legal_name"],
            "address": config["address"],
        },
        "customer": {
            "document_type": cust_doc_type,
            "document_number": cust_doc_number,
            "legal_name": cust_name,
            "address": order.customer_address or "",
        },
        "items": items,
        "totals": {
            "taxable": total_taxable,
            "igv": total_igv,
            "total": total_total,
        },
    }
