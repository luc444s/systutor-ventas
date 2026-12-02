from plugins.ventas.facturacion.backend.credit_notes import service
from plugins.ventas.facturacion.tests.credit_note_helpers import note, accepted_result

def test_accepted_result_keeps_separate_states(tmp_path, monkeypatch):
    monkeypatch.setattr(service, "ROOT", tmp_path)
    value = note(); service._apply_result(value, accepted_result())
    assert value.transport_status == "DELIVERED" and value.tax_status == "ACCEPTED"
    assert (tmp_path / value.pdf_path).read_bytes().startswith(b"%PDF")

def test_reason_catalog_first_cut():
    assert service.RESERVED_TAX_STATUSES == ("PENDING", "UNKNOWN", "ACCEPTED", "ACCEPTED_WITH_OBSERVATIONS")

def test_read_model_exposes_environment_hashes_and_artifact_presence(tmp_path, monkeypatch):
    from datetime import UTC, datetime

    from plugins.ventas.facturacion.backend.credit_notes.schemas import CreditNoteRead
    from plugins.ventas.facturacion.backend.models import FiscalCreditNote

    monkeypatch.setattr(service, "ROOT", tmp_path)
    value = FiscalCreditNote(
        id="note-1", tenant_id="tenant-1", affected_emission_id="emission-1",
        environment="BETA", issuer_ruc="20123456789", document_type="07",
        series="FC01", number=1, currency="PEN", reason_code="01",
        reason="ANULACION DE LA OPERACION", affected_document_type="01",
        affected_series="F001", affected_number=1, total=118.0,
        snapshot_json="{}", payload_hash="a" * 64, idempotency_key="key",
        transport_status="SENDING", attempt_count=0,
    )
    service._apply_result(value, accepted_result())
    value.created_at = datetime.now(UTC)

    read = CreditNoteRead.model_validate(value)

    assert read.environment == "BETA"
    assert read.document_type == "07"
    assert read.xml_hash and read.pdf_hash and read.cdr_hash
    assert read.has_xml and read.has_pdf and read.has_cdr
