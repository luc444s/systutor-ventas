from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from systutor.core.database import Base


def _new_uuid() -> str:
    return str(uuid4())


def _utc_now() -> datetime:
    return datetime.now(UTC)


class FiscalEmission(Base):
    __tablename__ = "fiscal_emissions"
    __table_args__ = (
        UniqueConstraint("tenant_id", "document_series", "document_number", name="uq_fiscal_emissions_series_number"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("ventas_orders.id"), nullable=False, index=True)
    document_type: Mapped[str] = mapped_column(String(20), nullable=False)
    document_series: Mapped[str] = mapped_column(String(4), nullable=False)
    document_number: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="PENDING", index=True)

    sunat_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    sunat_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    sunat_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    sunat_error_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    sunat_error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    xml_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    xml_signed_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    cdr_zip_base64: Mapped[str | None] = mapped_column(Text, nullable=True)
    cdr_zip_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    cdr_zip_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    cdr_zip_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cdr_response_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    cdr_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    cdr_observations_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    cdr_saved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    request_payload: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now, onupdate=_utc_now)
