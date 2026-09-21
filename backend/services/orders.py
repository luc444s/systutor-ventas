from __future__ import annotations

from datetime import date

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from plugins.stock.backend.common import StockActionContext
from plugins.stock.backend.services.movements import sale_out_stock
from plugins.ventas.backend.models import SalesOrder, SalesOrderEvent, SalesOrderItem

VALID_STATUSES = ("DRAFT", "CONFIRMED", "PARTIAL", "DISPATCHED", "CLOSED", "CANCELLED")
DOCUMENT_TYPES = ("FACTURA", "BOLETA", "NOTA_VENTA")
TRANSITIONS: dict[str, set[str]] = {
    "DRAFT": {"CONFIRMED", "CANCELLED"},
    "CONFIRMED": {"PARTIAL", "DISPATCHED", "CANCELLED", "CLOSED"},
    "PARTIAL": {"DISPATCHED", "CANCELLED", "CLOSED"},
    "DISPATCHED": {"CLOSED"},
    "CLOSED": set(),
    "CANCELLED": set(),
}


def _validate_status_transition(current: str, target: str) -> None:
    if target not in VALID_STATUSES:
        raise ValueError(f"Estado desconocido: {target}")
    if target not in TRANSITIONS.get(current, set()):
        raise ValueError(f"No se puede pasar de {current} a {target}")


def transition(
    db: Session,
    *,
    order: SalesOrder,
    target: str,
    user_id: str | None = None,
    reason: str | None = None,
) -> SalesOrder:
    _validate_status_transition(order.status, target)

    if target == "CONFIRMED" and not order.items:
        raise ValueError("No se puede confirmar un pedido sin items")
    if target == "DISPATCHED" and not order.items:
        raise ValueError("No se puede despachar un pedido sin items")
    if target == "CANCELLED":
        dispatched = any(float(item.dispatched_qty) > 0 for item in order.items)
        if dispatched:
            raise ValueError("No se puede cancelar un pedido con cantidades ya despachadas")
    if target == "CLOSED" and not (reason and reason.strip()):
        raise ValueError("El cierre administrativo requiere un motivo")

    event = SalesOrderEvent(
        order_id=order.id,
        from_status=order.status,
        to_status=target,
        reason=reason,
        user_id=user_id,
    )
    db.add(event)
    order.status = target
    db.add(order)
    db.flush()
    return order


def _base_query(tenant_id: str, status: str | None = None, customer_id: str | None = None):
    stmt = select(SalesOrder).where(SalesOrder.tenant_id == tenant_id)
    if status:
        stmt = stmt.where(SalesOrder.status == status)
    if customer_id:
        stmt = stmt.where(SalesOrder.customer_id == customer_id)
    return stmt


def _normalize_optional(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


def _get_customer_document(db: Session, *, tenant_id: str, customer_id: str) -> tuple[str | None, str | None, str | None]:
    row = db.execute(
        text(
            """
            SELECT
                c.document_type_code,
                c.document_number,
                COALESCE(
                    NULLIF(fiscal.formatted_address, ''),
                    NULLIF(fiscal.line1, ''),
                    NULLIF(commercial.formatted_address, ''),
                    NULLIF(commercial.line1, '')
                ) AS fiscal_address
            FROM crm_customers c
            LEFT JOIN crm_customer_addresses fiscal
                ON fiscal.id = c.fiscal_address_id
                AND fiscal.tenant_id = c.tenant_id
                AND fiscal.is_active = TRUE
            LEFT JOIN LATERAL (
                SELECT formatted_address, line1
                FROM crm_customer_addresses
                WHERE customer_id = c.id
                  AND tenant_id = c.tenant_id
                  AND is_active = TRUE
                  AND address_type = 'COMERCIAL'
                ORDER BY created_at ASC
                LIMIT 1
            ) commercial ON TRUE
            WHERE c.id = :customer_id AND c.tenant_id = :tenant_id
            """
        ),
        {"customer_id": customer_id, "tenant_id": tenant_id},
    ).first()
    if row is None:
        raise ValueError("Cliente no encontrado")
    return row.document_type_code, row.document_number, row.fiscal_address


def _get_product_unit_price(db: Session, *, tenant_id: str, product_id: str) -> float:
    row = db.execute(
        text(
            """
            SELECT amount
            FROM prod_prices
            WHERE tenant_id = :tenant_id
              AND product_id = :product_id
              AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
            ORDER BY CASE WHEN price_list = 'UNITARIO' THEN 0 ELSE 1 END,
                     valid_from DESC,
                     created_at DESC
            LIMIT 1
            """
        ),
        {"tenant_id": tenant_id, "product_id": product_id},
    ).first()
    if row is None:
        raise ValueError("El producto no tiene precio vigente")
    return float(row.amount)


def _validate_order_customer(
    db: Session,
    *,
    tenant_id: str,
    document_type: str,
    customer_id: str | None,
    customer_name: str | None,
    customer_document_number: str | None,
) -> None:
    if document_type not in DOCUMENT_TYPES:
        raise ValueError("Tipo de documento de venta inválido")
    if document_type in ("BOLETA", "NOTA_VENTA"):
        return
    document_number = _normalize_optional(customer_document_number)
    if customer_id and not document_number:
        _customer_document_type, document_number, _customer_address = _get_customer_document(
            db, tenant_id=tenant_id, customer_id=customer_id
        )
    if not document_number or len(document_number) != 11 or not document_number.isdigit():
        raise ValueError("La factura requiere RUC de 11 dígitos")
    if not _normalize_optional(customer_name):
        raise ValueError("La factura requiere razón social del cliente")


def list_orders(
    db: Session,
    *,
    tenant_id: str,
    status: str | None = None,
    customer_id: str | None = None,
    limit: int = 10,
    offset: int = 0,
) -> tuple[list[SalesOrder], int]:
    stmt = _base_query(tenant_id, status, customer_id)

    count_stmt = select(func.count()).select_from(SalesOrder).where(SalesOrder.tenant_id == tenant_id)
    if status:
        count_stmt = count_stmt.where(SalesOrder.status == status)
    if customer_id:
        count_stmt = count_stmt.where(SalesOrder.customer_id == customer_id)
    total = db.scalar(count_stmt) or 0

    stmt = stmt.order_by(SalesOrder.created_at.desc()).limit(limit).offset(offset)
    return list(db.scalars(stmt).all()), total


def get_order(db: Session, *, tenant_id: str, order_id: str) -> SalesOrder | None:
    return db.scalar(
        select(SalesOrder).where(SalesOrder.id == order_id, SalesOrder.tenant_id == tenant_id)
    )


def create_order(
    db: Session,
    *,
    tenant_id: str,
    document_type: str,
    customer_id: str | None,
    customer_name: str | None,
    customer_document_type: str | None,
    customer_document_number: str | None,
    customer_address: str | None,
    items_payload: list[dict],
    expected_date: date | None,
    notes: str | None,
    created_by: str,
) -> SalesOrder:
    document_type = document_type.strip().upper()
    customer_id = _normalize_optional(customer_id)
    if customer_id:
        doc_type_from_crm, doc_num_from_crm, address_from_crm = _get_customer_document(
            db, tenant_id=tenant_id, customer_id=customer_id
        )
        customer_document_type = customer_document_type or doc_type_from_crm
        customer_document_number = customer_document_number or doc_num_from_crm
        customer_address = customer_address or address_from_crm
    if document_type == "FACTURA":
        customer_document_type = customer_document_type or "RUC"

    _validate_order_customer(
        db,
        tenant_id=tenant_id,
        document_type=document_type,
        customer_id=customer_id,
        customer_name=customer_name,
        customer_document_number=customer_document_number,
    )

    order = SalesOrder(
        tenant_id=tenant_id,
        document_type=document_type,
        customer_id=customer_id,
        customer_name=_normalize_optional(customer_name),
        customer_document_type=_normalize_optional(customer_document_type),
        customer_document_number=_normalize_optional(customer_document_number),
        customer_address=_normalize_optional(customer_address),
        status="DRAFT",
        order_date=date.today(),
        expected_date=expected_date,
        notes=notes,
        created_by=created_by,
    )
    db.add(order)
    db.flush()

    for item in items_payload:
        quantity = float(item["quantity"])
        unit_price = float(item.get("unit_price") or _get_product_unit_price(db, tenant_id=tenant_id, product_id=item["product_id"]))
        line_total = round(float(item.get("line_total") or quantity * unit_price), 2)
        tax_rate = float(item.get("tax_rate", 18))
        db.add(
            SalesOrderItem(
                order_id=order.id,
                product_id=item["product_id"],
                quantity=quantity,
                unit_price=unit_price,
                line_total=line_total,
                tax_rate=tax_rate,
                dispatched_qty=0,
            )
        )
    db.flush()
    return order


def update_order(
    db: Session,
    *,
    order: SalesOrder,
    tenant_id: str,
    payload: dict,
) -> SalesOrder:
    if order.status != "DRAFT":
        raise ValueError("Solo se puede editar un pedido en estado DRAFT")

    document_type = payload.get("document_type", order.document_type)
    if isinstance(document_type, str):
        document_type = document_type.strip().upper()
    customer_id = payload.get("customer_id", order.customer_id)
    customer_id = _normalize_optional(customer_id)
    customer_name = payload.get("customer_name", order.customer_name)
    customer_document_number = payload.get("customer_document_number", order.customer_document_number)
    if customer_id and not customer_document_number:
        _doc_type_from_crm, customer_document_number, _address_from_crm = _get_customer_document(
            db, tenant_id=tenant_id, customer_id=customer_id
        )
    _validate_order_customer(
        db,
        tenant_id=tenant_id,
        document_type=document_type,
        customer_id=customer_id,
        customer_name=customer_name,
        customer_document_number=customer_document_number,
    )

    if "document_type" in payload:
        order.document_type = document_type
    if "customer_id" in payload:
        order.customer_id = customer_id
    if "customer_name" in payload:
        order.customer_name = _normalize_optional(payload["customer_name"])
    if "customer_document_type" in payload:
        order.customer_document_type = _normalize_optional(payload["customer_document_type"])
    if "customer_document_number" in payload:
        order.customer_document_number = _normalize_optional(payload["customer_document_number"])
    if "customer_address" in payload:
        order.customer_address = _normalize_optional(payload["customer_address"])
    for field in ("expected_date", "notes"):
        if field in payload:
            setattr(order, field, payload[field])

    if "items" in payload and payload["items"] is not None:
        for item in list(order.items):
            db.delete(item)
        db.flush()
        for item in payload["items"]:
            quantity = float(item["quantity"])
            unit_price = float(item.get("unit_price") or _get_product_unit_price(db, tenant_id=tenant_id, product_id=item["product_id"]))
            line_total = round(float(item.get("line_total") or quantity * unit_price), 2)
            tax_rate = float(item.get("tax_rate", 18))
            db.add(
                SalesOrderItem(
                    order_id=order.id,
                    product_id=item["product_id"],
                    quantity=quantity,
                    unit_price=unit_price,
                    line_total=line_total,
                    tax_rate=tax_rate,
                    dispatched_qty=0,
                )
            )

    db.add(order)
    db.flush()
    return order


def _assign_document_series(db: Session, *, order: SalesOrder) -> None:
    row = db.execute(
        text(
            """
            SELECT id, series, next_number
            FROM cfg_document_series
            WHERE tenant_id = :tenant_id
              AND document_type = :document_type
              AND is_default = TRUE
              AND is_active = TRUE
            LIMIT 1
            """
        ),
        {"tenant_id": order.tenant_id, "document_type": order.document_type},
    ).first()
    if row is None:
        raise ValueError(f"No hay serie configurada para {order.document_type}")

    series_id: str = row.id
    series_code: str = row.series
    current_number: int = row.next_number

    db.execute(
        text(
            "UPDATE cfg_document_series SET next_number = next_number + 1 WHERE id = :series_id"
        ),
        {"series_id": series_id},
    )

    padded = str(current_number).zfill(8)
    full_number = f"{series_code}-{padded}"

    order.document_series_id = series_id
    order.document_series = series_code
    order.document_number = current_number
    order.document_full_number = full_number
    db.add(order)


def confirm_order(db: Session, *, order: SalesOrder, user_id: str | None = None) -> SalesOrder:
    _assign_document_series(db, order=order)
    return transition(db, order=order, target="CONFIRMED", user_id=user_id)


def dispatch_order(
    db: Session,
    *,
    order: SalesOrder,
    warehouse_id: str | None = None,
    action_context: StockActionContext | None = None,
    user_id: str | None = None,
    reason: str | None = None,
) -> SalesOrder:
    if warehouse_id is None or action_context is None:
        raise ValueError("No hay almacén/sucursal para despachar")

    for item in order.items:
        remaining = float(item.quantity) - float(item.dispatched_qty)
        if remaining <= 0:
            continue
        sale_out_stock(
            db,
            tenant_id=order.tenant_id,
            product_id=item.product_id,
            warehouse_id=warehouse_id,
            quantity=remaining,
            source="direct",
            allocation_id=None,
            reference_type="ventas_order_item",
            reference_id=item.id,
            idempotency_key=f"ventas-order-item:{item.id}:dispatch",
            action_context=action_context,
        )
        item.dispatched_qty = float(item.dispatched_qty) + remaining
        db.add(item)

    return transition(db, order=order, target="DISPATCHED", user_id=user_id, reason=reason)


def cancel_order(
    db: Session,
    *,
    order: SalesOrder,
    user_id: str | None = None,
    reason: str | None = None,
) -> SalesOrder:
    return transition(db, order=order, target="CANCELLED", user_id=user_id, reason=reason)


def close_order(
    db: Session,
    *,
    order: SalesOrder,
    user_id: str | None = None,
    reason: str,
) -> SalesOrder:
    return transition(db, order=order, target="CLOSED", user_id=user_id, reason=reason)
