import { useMemo } from "react";

import { useQuery } from "../../../../apps/web/src/lib/react-query";
import { listOrders } from "../api";
import {
  listCreditNotes,
  listDebitNotes,
  listEmissions,
} from "../../facturacion/frontend/api";
import { listDespatches } from "../../../gre/frontend/api";
import { normalizeUnifiedFeed, type UnifiedDoc } from "./feed";

const FEED_LIMIT = 200;

type UseUnifiedFeedInput = {
  includeGre: boolean;
};

type UseUnifiedFeedResult = {
  docs: UnifiedDoc[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
};

export function useUnifiedFeed({ includeGre }: UseUnifiedFeedInput): UseUnifiedFeedResult {
  const ordersQuery = useQuery({
    queryKey: ["ventas", "orders", { center: true }],
    queryFn: () => listOrders({ limit: FEED_LIMIT, offset: 0 }),
  });

  const emissionsQuery = useQuery({
    queryKey: ["ventas", "emissions", "list", { center: true }],
    queryFn: () => listEmissions({ limit: FEED_LIMIT, offset: 0 }),
  });

  const creditNotesQuery = useQuery({
    queryKey: ["ventas", "credit-notes", { center: true }],
    queryFn: () => listCreditNotes({ limit: FEED_LIMIT }),
  });

  const debitNotesQuery = useQuery({
    queryKey: ["ventas", "debit-notes", { center: true }],
    queryFn: () => listDebitNotes(),
  });

  const despatchesQuery = useQuery({
    queryKey: ["gre", "despatches", { center: true }],
    queryFn: () => listDespatches({ limit: FEED_LIMIT, offset: 0 }),
    enabled: includeGre,
  });

  const docs = useMemo(
    () =>
      normalizeUnifiedFeed({
        orders: ordersQuery.data?.items ?? [],
        emissions: emissionsQuery.data?.items ?? [],
        despatches: includeGre ? despatchesQuery.data ?? [] : [],
        creditNotes: creditNotesQuery.data ?? [],
        debitNotes: debitNotesQuery.data ?? [],
      }),
    [
      ordersQuery.data,
      emissionsQuery.data,
      despatchesQuery.data,
      creditNotesQuery.data,
      debitNotesQuery.data,
      includeGre,
    ],
  );

  const queries = [
    ordersQuery,
    emissionsQuery,
    creditNotesQuery,
    debitNotesQuery,
    ...(includeGre ? [despatchesQuery] : []),
  ];
  const failed = queries.find((query) => query.error);

  return {
    docs,
    isLoading: queries.some((query) => query.isLoading),
    error: failed?.error instanceof Error ? failed.error.message : null,
    refetch: () => {
      for (const query of queries) {
        void query.refetch();
      }
    },
  };
}
