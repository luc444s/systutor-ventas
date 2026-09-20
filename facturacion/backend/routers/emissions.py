from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from systutor.api.deps import get_db_session
from systutor.kernel.auth.dependencies import get_current_tenant_context, require_permission

from plugins.ventas.facturacion.backend.schemas import (
    FiscalEmissionPageRead,
    FiscalEmissionRead,
    RetryEmissionRequest,
)
from plugins.ventas.facturacion.backend.services import emissions

router = APIRouter(prefix="/emissions", tags=["ventas-emisiones"])

DB_SESSION = Depends(get_db_session)
TENANT_CONTEXT = Depends(get_current_tenant_context)
REQUIRE_EMISSION_READ = Depends(require_permission("ventas.order.read"))
REQUIRE_EMISSION_MANAGE = Depends(require_permission("ventas.order.manage"))


@router.get("", response_model=FiscalEmissionPageRead, dependencies=[REQUIRE_EMISSION_READ])
def list_emissions_endpoint(
    db: Session = DB_SESSION,
    tenant_context=Depends(get_current_tenant_context),
    emit_status: str | None = None,
    document_type: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> dict:
    items, total = emissions.list_emissions(
        db,
        tenant_id=tenant_context.current_tenant_id,
        status=emit_status,
        document_type=document_type,
        limit=limit,
        offset=offset,
    )
    return {
        "items": [FiscalEmissionRead.model_validate(e) for e in items],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/{emission_id}", response_model=FiscalEmissionRead, dependencies=[REQUIRE_EMISSION_READ])
def get_emission_endpoint(
    emission_id: str,
    db: Session = DB_SESSION,
    tenant_context=Depends(get_current_tenant_context),
) -> FiscalEmissionRead:
    emission = emissions.get_emission(
        db, tenant_id=tenant_context.current_tenant_id, emission_id=emission_id
    )
    if emission is None:
        raise HTTPException(status_code=404, detail="Emisión no encontrada")
    return FiscalEmissionRead.model_validate(emission)


@router.post("/{emission_id}/retry", response_model=FiscalEmissionRead, dependencies=[REQUIRE_EMISSION_MANAGE])
def retry_emission_endpoint(
    emission_id: str,
    payload: RetryEmissionRequest | None = None,
    db: Session = DB_SESSION,
    tenant_context=Depends(get_current_tenant_context),
) -> FiscalEmissionRead:
    try:
        emission = emissions.retry_emission(
            db, tenant_id=tenant_context.current_tenant_id, emission_id=emission_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    db.commit()
    return FiscalEmissionRead.model_validate(emission)
