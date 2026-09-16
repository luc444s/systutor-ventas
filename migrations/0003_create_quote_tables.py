from __future__ import annotations

from plugins.ventas.cotizacion.backend.models import QuoteDraft, QuoteItem

revision = "0003"


def upgrade(db) -> None:
    bind = db.connection()
    QuoteDraft.__table__.create(bind=bind, checkfirst=True)
    QuoteItem.__table__.create(bind=bind, checkfirst=True)


def downgrade(db) -> None:
    bind = db.connection()
    QuoteItem.__table__.drop(bind=bind, checkfirst=True)
    QuoteDraft.__table__.drop(bind=bind, checkfirst=True)
