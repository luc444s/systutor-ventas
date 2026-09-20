from __future__ import annotations

import os
import unittest
from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

from plugins.ventas.facturacion.backend.services import sales_mapper


class SalesMapperIssuerAddressTest(unittest.TestCase):
    def test_issuer_address_uses_structured_sunat_env(self) -> None:
        env = {
            "LIBREFACT_SUNAT_RUC": "10180103126",
            "LIBREFACT_SUNAT_ISSUER_LEGAL_NAME": "ARMAS QUEZADA TITO MILTON",
            "LIBREFACT_SUNAT_ISSUER_UBIGEO": "130101",
            "LIBREFACT_SUNAT_ISSUER_DIRECCION": "TRUJILLO",
            "LIBREFACT_SUNAT_ISSUER_DEPARTAMENTO": "La Libertad",
            "LIBREFACT_SUNAT_ISSUER_PROVINCIA": "Trujillo",
            "LIBREFACT_SUNAT_ISSUER_DISTRITO": "Trujillo",
            "LIBREFACT_SUNAT_ISSUER_PAIS": "PE",
        }
        order = SimpleNamespace(
            tenant_id="tenant-1",
            document_type="FACTURA",
            customer_document_number="20000000001",
            customer_name="CLIENTE SAC",
            customer_address="AV CLIENTE",
            document_series="F001",
            document_number=3,
            order_date=date(2026, 9, 20),
            items=[SimpleNamespace(product_id="product-1", unit_price=118, quantity=1, line_total=118, tax_rate=18)],
        )

        with patch.dict(os.environ, env, clear=True), patch.object(sales_mapper, "_get_product_name", return_value="Servicio"):
            payload = sales_mapper.map_order_to_adapter_payload(SimpleNamespace(), order=order)

        address = payload["issuer"]["address"]
        self.assertEqual(address["ubigueo"], "130101")
        self.assertEqual(address["cod_local"], "0000")
        self.assertEqual(address["direccion"], "TRUJILLO")
        self.assertEqual(address["departamento"], "La Libertad")
        self.assertEqual(address["provincia"], "Trujillo")
        self.assertEqual(address["distrito"], "Trujillo")
        self.assertEqual(address["codigo_pais"], "PE")
        self.assertNotEqual(address["direccion"], "Sin direccion")


if __name__ == "__main__":
    unittest.main()
