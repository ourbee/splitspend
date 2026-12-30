-- Copyright © 2026 Ritwik Balo. All rights reserved.
-- https://github.com/ourbee

-- ============================================================
-- SplitSpend v10 -> v11 Migration (ADDITIVE, SAFE)
-- Run this in Supabase SQL Editor (Dashboard > SQL Editor > New Query)
-- BEFORE deploying the matching frontend: it saves through the two new
-- functions below, and adding an expense fails until they exist.
--
-- Nothing is dropped or renamed. The v7 expense RPCs stay in place, so
-- the currently deployed bundle carries on working, and an edit made
-- through it leaves the new column alone.
--
-- What changes:
--   * expenses gains one nullable column, details: who was there, how it
--     was paid, and the taxes, fees, discounts, tip and booking charge
--     around the bill.
--   * add_expense_v11 / update_expense_v11: v7's signatures plus that.
--   * get_trip_data is replaced only to add the one new key.
--
-- Safe to run more than once.
-- ============================================================

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS details JSONB;

-- ------------------------------------------------------------
-- 1. Sanitiser
-- ------------------------------------------------------------
-- Like line items, details are a RECORD ONLY: no balance reads them, and
-- expenses.amount stays the single authority for what was paid. Only the
-- keys the app renders survive, trimmed and capped.
CREATE OR REPLACE FUNCTION sanitize_money(p_value TEXT)
RETURNS NUMERIC
LANGUAGE sql IMMUTABLE
AS $$
  -- CASE, not AND: it guarantees the cast is never tried on a non-number.
  SELECT CASE WHEN p_value ~ '^[0-9]{1,10}(\.[0-9]+)?$'
    THEN NULLIF(round(p_value::NUMERIC, 2), 0) END;
$$;

REVOKE EXECUTE ON FUNCTION sanitize_money(TEXT) FROM anon, authenticated, public;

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
    'subtotal', sanitize_money(p_details->>'subtotal'),
    'booking', sanitize_money(p_details->>'booking'),
    'tip', sanitize_money(p_details->>'tip'),
    'charges', v_charges
  ));

  RETURN NULLIF(v_out, '{}'::jsonb);
END;
$$;

REVOKE EXECUTE ON FUNCTION sanitize_expense_details(JSONB) FROM anon, authenticated, public;

-- ------------------------------------------------------------
-- 2. Expense RPCs: v7 plus details
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION add_expense_v11(
  p_trip_id UUID,
  p_description TEXT,
  p_amount NUMERIC,
  p_paid_by UUID,
  p_splits JSONB,
  p_created_by UUID DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_emoji TEXT DEFAULT NULL,
  p_line_items JSONB DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_subcategory TEXT DEFAULT NULL,
  p_details JSONB DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_expense_id UUID;
  v_date DATE;
BEGIN
  PERFORM validate_expense_input(p_trip_id, p_amount, p_paid_by, p_splits);

  v_date := COALESCE(p_expense_date, CURRENT_DATE);

  INSERT INTO expenses (trip_id, description, amount, paid_by, created_by,
                        expense_date, note, emoji, sort_order,
                        line_items, category, subcategory, details)
  VALUES (
    p_trip_id, p_description, p_amount, p_paid_by,
    p_created_by, v_date,
    NULLIF(btrim(COALESCE(p_note, '')), ''),
    NULLIF(btrim(COALESCE(p_emoji, '')), ''),
    next_sort_order(p_trip_id, v_date),
    sanitize_line_items(p_line_items),
    sanitize_label(p_category),
    sanitize_label(p_subcategory),
    sanitize_expense_details(p_details)
  )
  RETURNING id INTO v_expense_id;

  INSERT INTO expense_splits (expense_id, participant_id, share_amount)
  SELECT v_expense_id, (s->>'participant_id')::UUID, (s->>'share_amount')::NUMERIC
  FROM jsonb_array_elements(p_splits) AS s;

  RETURN v_expense_id;
END;
$$;

CREATE OR REPLACE FUNCTION update_expense_v11(
  p_trip_id UUID,
  p_expense_id UUID,
  p_description TEXT,
  p_amount NUMERIC,
  p_paid_by UUID,
  p_splits JSONB,
  p_expense_date DATE DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_emoji TEXT DEFAULT NULL,
  p_line_items JSONB DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_subcategory TEXT DEFAULT NULL,
  p_details JSONB DEFAULT NULL
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_old_date DATE;
  v_new_date DATE;
BEGIN
  SELECT expense_date INTO v_old_date
  FROM expenses WHERE id = p_expense_id AND trip_id = p_trip_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found in this group';
  END IF;

  PERFORM validate_expense_input(p_trip_id, p_amount, p_paid_by, p_splits);

  v_new_date := COALESCE(p_expense_date, v_old_date);

  UPDATE expenses
  SET description = p_description,
      amount = p_amount,
      paid_by = p_paid_by,
      expense_date = v_new_date,
      note = NULLIF(btrim(COALESCE(p_note, '')), ''),
      emoji = NULLIF(btrim(COALESCE(p_emoji, '')), ''),
      line_items = sanitize_line_items(p_line_items),
      category = sanitize_label(p_category),
      subcategory = sanitize_label(p_subcategory),
      details = sanitize_expense_details(p_details),
      -- Moved to another day? Take a slot at the top of the new one,
      -- otherwise keep the hand-arranged position.
      sort_order = CASE
        WHEN v_new_date IS DISTINCT FROM v_old_date
          THEN next_sort_order(p_trip_id, v_new_date)
        ELSE sort_order
      END
  WHERE id = p_expense_id;

  DELETE FROM expense_splits WHERE expense_id = p_expense_id;

  INSERT INTO expense_splits (expense_id, participant_id, share_amount)
  SELECT p_expense_id, (s->>'participant_id')::UUID, (s->>'share_amount')::NUMERIC
  FROM jsonb_array_elements(p_splits) AS s;
END;
$$;

GRANT EXECUTE ON FUNCTION add_expense_v11(UUID, TEXT, NUMERIC, UUID, JSONB, UUID, DATE, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION update_expense_v11(UUID, UUID, TEXT, NUMERIC, UUID, JSONB, DATE, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB) TO anon, authenticated;

-- ------------------------------------------------------------
-- 3. get_trip_data: same shape plus details
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_trip_data(p_trip_id UUID, p_device_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_trip JSONB;
  v_participants JSONB;
  v_expenses JSONB;
  v_events JSONB;
  v_settlements JSONB;
BEGIN
  SELECT to_jsonb(t) INTO v_trip FROM trips t WHERE t.id = p_trip_id;
  IF v_trip IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'emoji', p.emoji,
    'color', p.color,
    'created_at', p.created_at,
    'claimed', EXISTS (SELECT 1 FROM participant_devices d WHERE d.participant_id = p.id),
    'is_me', EXISTS (SELECT 1 FROM participant_devices d WHERE d.participant_id = p.id AND d.device_id = p_device_id)
  -- create_trip_v4 inserts a group's participants in one transaction, so they
  -- all share a created_at. Ordering by it alone is a total tie and the plan
  -- is free to return them in any order — which reshuffles every automatic
  -- colour. p.id pins it.
  ) ORDER BY p.created_at, p.id), '[]'::jsonb)
  INTO v_participants
  FROM participants p WHERE p.trip_id = p_trip_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'description', e.description,
    'amount', e.amount,
    'paid_by', e.paid_by,
    'created_by', e.created_by,
    'expense_date', e.expense_date,
    'created_at', e.created_at,
    'note', e.note,
    'emoji', e.emoji,
    'sort_order', e.sort_order,
    'line_items', e.line_items,
    'category', e.category,
    'subcategory', e.subcategory,
    'details', e.details,
    'splits', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'participant_id', s.participant_id,
        'share_amount', s.share_amount)), '[]'::jsonb)
      FROM expense_splits s WHERE s.expense_id = e.id
    )
  ) ORDER BY e.expense_date DESC, e.sort_order ASC NULLS LAST, e.created_at DESC), '[]'::jsonb)
  INTO v_expenses
  FROM expenses e WHERE e.trip_id = p_trip_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ev.id,
    'title', ev.title,
    'note', ev.note,
    'emoji', ev.emoji,
    'event_date', ev.event_date,
    'created_by', ev.created_by,
    'created_at', ev.created_at,
    'sort_order', ev.sort_order
  ) ORDER BY ev.event_date DESC, ev.sort_order ASC NULLS LAST, ev.created_at DESC), '[]'::jsonb)
  INTO v_events
  FROM trip_events ev WHERE ev.trip_id = p_trip_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.settled_at DESC), '[]'::jsonb)
  INTO v_settlements
  FROM settlement_records r WHERE r.trip_id = p_trip_id;

  RETURN jsonb_build_object(
    'trip', v_trip,
    'participants', v_participants,
    'expenses', v_expenses,
    'events', v_events,
    'settlement_records', v_settlements
  );
END;
$$;
