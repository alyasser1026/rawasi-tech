-- =========================================================================
-- Update public.job_order_performance so boq_total_budget comes from the
-- linked boq_budget item's estimated budget total
-- (estimated_labor_cost + estimated_material_cost + estimated_subcontractor_cost + estimated_expenses_cost)
-- instead of jo.assigned_qty * jo.unit_price (which reflected contract price).
-- Falls back to jo.assigned_qty * jo.unit_price only when no boq_budget row is linked.
-- =========================================================================

CREATE OR REPLACE VIEW public.job_order_performance WITH (security_invoker = true) AS
 SELECT jo.id AS job_order_id,
    CASE
      WHEN b.id IS NOT NULL THEN
        COALESCE(b.estimated_labor_cost, 0::numeric)
        + COALESCE(b.estimated_material_cost, 0::numeric)
        + COALESCE(b.estimated_subcontractor_cost, 0::numeric)
        + COALESCE(b.estimated_expenses_cost, 0::numeric)
      ELSE COALESCE(jo.assigned_qty * jo.unit_price, 0::numeric)
    END AS boq_total_budget,
    COALESCE(c.cost, 0::numeric) AS effective_cost,
    (
      CASE
        WHEN b.id IS NOT NULL THEN
          COALESCE(b.estimated_labor_cost, 0::numeric)
          + COALESCE(b.estimated_material_cost, 0::numeric)
          + COALESCE(b.estimated_subcontractor_cost, 0::numeric)
          + COALESCE(b.estimated_expenses_cost, 0::numeric)
        ELSE COALESCE(jo.assigned_qty * jo.unit_price, 0::numeric)
      END
    ) - COALESCE(c.cost, 0::numeric) AS total_profit_or_loss
   FROM public.job_orders jo
     LEFT JOIN public.boq_budget b ON b.id = jo.boq_budget_id
     LEFT JOIN LATERAL (
       SELECT sum(CASE WHEN l.trans_type = 'جزاءات' THEN -l.amount ELSE l.amount END) AS cost
       FROM public.job_order_ledger_view l
       WHERE l.job_order_id = jo.id
         AND l.trans_type IN ('يوميات عمالة', 'خامات مصروفة', 'مصروفات نثرية', 'جزاءات')
     ) c ON true;
