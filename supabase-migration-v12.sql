-- Copyright © 2026 Ritwik Balo. All rights reserved.
-- https://github.com/ourbee

-- ============================================================
-- SplitSpend v11 -> v12 Migration (ADDITIVE, SAFE)
-- Run this in Supabase SQL Editor (Dashboard > SQL Editor > New Query)
-- BEFORE deploying the matching frontend: until it has run, expenses
-- still save, but the payment particulars are silently left out.
--
-- What changes:
--   * sanitize_expense_details keeps one more key, payment_detail: which
--     app, card or account paid ("PhonePe", "ICICI card"). It is kept
--     only beside a payment method. Everything else is as in v11.
--
-- No table, column or RPC signature changes. Safe to run more than once.
-- ============================================================

CREATE OR REPLACE FUNCTION sanitize_expense_details(p_details JSONB)
RETURNS JSONB
LANGUAGE plpgsql IMMUTABLE SET search_path = public
AS $$
DECLARE
  v_people JSONB;
  v_charges JSONB;
  v_out JSONB;
BEGIN
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object' THEN
    RETURN NULL;
  END IF;

  IF jsonb_typeof(p_details->'people') = 'array' THEN
    SELECT jsonb_agg(left(btrim(n), 60)) INTO v_people
    FROM (
      SELECT n FROM jsonb_array_elements_text(p_details->'people') AS n
      WHERE btrim(COALESCE(n, '')) <> '' LIMIT 50
    ) x;
  END IF;

  IF jsonb_typeof(p_details->'charges') = 'array' THEN
    SELECT jsonb_agg(jsonb_build_object(
      'type', c->>'type',
      'label', left(btrim(COALESCE(c->>'label', '')), 60),
      'amount', sanitize_money(c->>'amount')
    )) INTO v_charges
    FROM (
      SELECT c FROM jsonb_array_elements(p_details->'charges') AS c
      WHERE c->>'type' IN ('tax', 'fee', 'discount')
        AND sanitize_money(c->>'amount') IS NOT NULL
      LIMIT 20
    ) y;
  END IF;

  v_out := jsonb_strip_nulls(jsonb_build_object(
    'people', v_people,
    'treat', CASE WHEN p_details->>'treat' = 'true' AND v_people IS NOT NULL THEN true END,
    'payment', NULLIF(left(btrim(COALESCE(p_details->>'payment', '')), 40), ''),
    'payment_detail', CASE WHEN btrim(COALESCE(p_details->>'payment', '')) <> ''
      THEN NULLIF(left(btrim(COALESCE(p_details->>'payment_detail', '')), 40), '') END,
    'subtotal', sanitize_money(p_details->>'subtotal'),
    'booking', sanitize_money(p_details->>'booking'),
    'tip', sanitize_money(p_details->>'tip'),
    'charges', v_charges
  ));

  RETURN NULLIF(v_out, '{}'::jsonb);
END;
$$;

REVOKE EXECUTE ON FUNCTION sanitize_expense_details(JSONB) FROM anon, authenticated, public;
