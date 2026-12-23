-- Muejam Studio — Single-Statement Atomic Billing Ledger Functions (T-025)
-- Baseline: MJS-SRS-001 v1.2.2 (REQ-PUB-03, REQ-SEC-07, REQ-DATA-03)
-- Apply strictly AFTER drizzle/0000_init.sql.
--
-- IMPORTANT:
-- - Runs under PostgreSQL default READ COMMITTED + SELECT ... FOR UPDATE.
-- - Never call SET TRANSACTION ISOLATION LEVEL inside PL/pgSQL.
-- - Strict total lock order everywhere: user_wallets -> credit_ledger / subscriptions / ai_jobs.
-- - Zero RAISE NOTICE logging of metadata/PII.

CREATE OR REPLACE FUNCTION reserve_credits(
  p_user_id UUID,
  p_job_id TEXT,
  p_credits BIGINT
)
RETURNS TABLE (
  ok BOOLEAN,
  reason TEXT,
  ledger_id UUID,
  available_after BIGINT,
  reserved_after BIGINT,
  idempotent_replay BOOLEAN
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_max_int53 CONSTANT BIGINT := 9007199254740991;
  v_tx_id TEXT;
  v_avail BIGINT;
  v_res BIGINT;
  v_existing_id UUID;
  v_existing_delta BIGINT;
  v_new_ledger_id UUID;
BEGIN
  IF p_job_id IS NULL OR length(btrim(p_job_id)) = 0 THEN
    RETURN QUERY SELECT false, 'invalid_job_id'::TEXT, NULL::UUID, 0::BIGINT, 0::BIGINT, false;
    RETURN;
  END IF;
  IF p_credits IS NULL OR p_credits <= 0 OR p_credits > c_max_int53 THEN
    RETURN QUERY SELECT false, 'invalid_amount'::TEXT, NULL::UUID, 0::BIGINT, 0::BIGINT, false;
    RETURN;
  END IF;

  INSERT INTO user_wallets (user_id, available, reserved)
  VALUES (p_user_id, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT uw.available, uw.reserved
    INTO v_avail, v_res
    FROM user_wallets uw
   WHERE uw.user_id = p_user_id
   FOR UPDATE;

  v_tx_id := p_job_id || ':reserve';
  SELECT cl.id, cl.delta_credits
    INTO v_existing_id, v_existing_delta
    FROM credit_ledger cl
   WHERE cl.provider = 'internal'
     AND cl.provider_tx_id = v_tx_id
     AND cl.user_id = p_user_id;

  IF FOUND THEN
    IF v_existing_delta <> -p_credits THEN
      RETURN QUERY SELECT false, 'idempotency_mismatch'::TEXT, v_existing_id, v_avail, v_res, false;
      RETURN;
    END IF;
    RETURN QUERY SELECT true, 'already_reserved'::TEXT, v_existing_id, v_avail, v_res, true;
    RETURN;
  END IF;

  -- Reject if another tenant already claimed this internal provider_tx_id.
  IF EXISTS (
    SELECT 1 FROM credit_ledger cl
     WHERE cl.provider = 'internal' AND cl.provider_tx_id = v_tx_id
  ) THEN
    RETURN QUERY SELECT false, 'idempotency_mismatch'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;

  IF v_avail < p_credits THEN
    RETURN QUERY SELECT false, 'insufficient_credits'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;

  IF v_res > c_max_int53 - p_credits THEN
    RETURN QUERY SELECT false, 'int53_overflow'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;

  INSERT INTO credit_ledger (user_id, provider, provider_tx_id, delta_credits, status, metadata_json)
  VALUES (p_user_id, 'internal', v_tx_id, -p_credits, 'reserved', jsonb_build_object('job_id', p_job_id))
  RETURNING id INTO v_new_ledger_id;

  UPDATE user_wallets uw
     SET available = uw.available - p_credits,
         reserved = uw.reserved + p_credits,
         updated_at = now()
   WHERE uw.user_id = p_user_id
   RETURNING uw.available, uw.reserved INTO v_avail, v_res;

  RETURN QUERY SELECT true, 'reserved'::TEXT, v_new_ledger_id, v_avail, v_res, false;
END;
$$;

CREATE OR REPLACE FUNCTION settle_or_release_credits(
  p_user_id UUID,
  p_job_id TEXT,
  p_action TEXT,
  p_actual_credits BIGINT DEFAULT NULL
)
RETURNS TABLE (
  ok BOOLEAN,
  reason TEXT,
  ledger_id UUID,
  available_after BIGINT,
  reserved_after BIGINT,
  idempotent_replay BOOLEAN
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_max_int53 CONSTANT BIGINT := 9007199254740991;
  v_avail BIGINT;
  v_res BIGINT;
  v_reserve_delta BIGINT;
  v_reserved_amount BIGINT;
  v_actual BIGINT;
  v_refund BIGINT;
  v_same_tx_id TEXT;
  v_opp_tx_id TEXT;
  v_existing_id UUID;
  v_existing_delta BIGINT;
  v_new_ledger_id UUID;
BEGIN
  IF p_job_id IS NULL OR length(btrim(p_job_id)) = 0 THEN
    RETURN QUERY SELECT false, 'invalid_job_id'::TEXT, NULL::UUID, 0::BIGINT, 0::BIGINT, false;
    RETURN;
  END IF;
  IF p_action NOT IN ('settle', 'release') THEN
    RETURN QUERY SELECT false, 'invalid_action'::TEXT, NULL::UUID, 0::BIGINT, 0::BIGINT, false;
    RETURN;
  END IF;

  INSERT INTO user_wallets (user_id, available, reserved)
  VALUES (p_user_id, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT uw.available, uw.reserved
    INTO v_avail, v_res
    FROM user_wallets uw
   WHERE uw.user_id = p_user_id
   FOR UPDATE;

  SELECT cl.delta_credits
    INTO v_reserve_delta
    FROM credit_ledger cl
   WHERE cl.provider = 'internal'
     AND cl.provider_tx_id = p_job_id || ':reserve'
     AND cl.user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'reservation_not_found'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;

  v_reserved_amount := -v_reserve_delta;
  v_same_tx_id := p_job_id || ':' || p_action;
  v_opp_tx_id := p_job_id || ':' || CASE WHEN p_action = 'settle' THEN 'release' ELSE 'settle' END;

  SELECT cl.id, cl.delta_credits
    INTO v_existing_id, v_existing_delta
    FROM credit_ledger cl
   WHERE cl.provider = 'internal'
     AND cl.provider_tx_id = v_same_tx_id
     AND cl.user_id = p_user_id;

  IF FOUND THEN
    IF p_action = 'settle' THEN
      v_actual := COALESCE(p_actual_credits, v_reserved_amount);
      v_refund := v_reserved_amount - v_actual;
      IF v_existing_delta <> v_refund THEN
        RETURN QUERY SELECT false, 'idempotency_mismatch'::TEXT, v_existing_id, v_avail, v_res, false;
        RETURN;
      END IF;
    END IF;
    RETURN QUERY SELECT true, ('already_' || p_action)::TEXT, v_existing_id, v_avail, v_res, true;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM credit_ledger cl
     WHERE cl.provider = 'internal'
       AND cl.provider_tx_id = v_opp_tx_id
       AND cl.user_id = p_user_id
  ) THEN
    RETURN QUERY SELECT false, 'already_finalized_opposite'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;

  IF p_action = 'release' THEN
    IF v_res < v_reserved_amount THEN
      RETURN QUERY SELECT false, 'invariant_violation'::TEXT, NULL::UUID, v_avail, v_res, false;
      RETURN;
    END IF;
    IF v_avail > c_max_int53 - v_reserved_amount THEN
      RETURN QUERY SELECT false, 'int53_overflow'::TEXT, NULL::UUID, v_avail, v_res, false;
      RETURN;
    END IF;

    INSERT INTO credit_ledger (user_id, provider, provider_tx_id, delta_credits, status, metadata_json)
    VALUES (
      p_user_id,
      'internal',
      v_same_tx_id,
      v_reserved_amount,
      'released',
      jsonb_build_object('job_id', p_job_id, 'released_credits', v_reserved_amount)
    )
    RETURNING id INTO v_new_ledger_id;

    UPDATE user_wallets uw
       SET available = uw.available + v_reserved_amount,
           reserved = uw.reserved - v_reserved_amount,
           updated_at = now()
     WHERE uw.user_id = p_user_id
     RETURNING uw.available, uw.reserved INTO v_avail, v_res;

    RETURN QUERY SELECT true, 'released'::TEXT, v_new_ledger_id, v_avail, v_res, false;
    RETURN;
  END IF;

  v_actual := COALESCE(p_actual_credits, v_reserved_amount);
  IF v_actual < 0 OR v_actual > v_reserved_amount THEN
    RETURN QUERY SELECT false, 'invalid_actual_credits'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;
  v_refund := v_reserved_amount - v_actual;

  IF v_res < v_reserved_amount THEN
    RETURN QUERY SELECT false, 'invariant_violation'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;
  IF v_avail > c_max_int53 - v_refund THEN
    RETURN QUERY SELECT false, 'int53_overflow'::TEXT, NULL::UUID, v_avail, v_res, false;
    RETURN;
  END IF;

  -- delta_credits = +v_refund preserves exact SUM(delta_credits) == available conservation.
  INSERT INTO credit_ledger (user_id, provider, provider_tx_id, delta_credits, status, metadata_json)
  VALUES (
    p_user_id,
    'internal',
    v_same_tx_id,
    v_refund,
    'settled',
    jsonb_build_object(
      'job_id', p_job_id,
      'reserved_credits', v_reserved_amount,
      'actual_credits', v_actual,
      'refunded_credits', v_refund
    )
  )
  RETURNING id INTO v_new_ledger_id;

  UPDATE user_wallets uw
     SET available = uw.available + v_refund,
         reserved = uw.reserved - v_reserved_amount,
         updated_at = now()
   WHERE uw.user_id = p_user_id
   RETURNING uw.available, uw.reserved INTO v_avail, v_res;

  RETURN QUERY SELECT true, 'settled'::TEXT, v_new_ledger_id, v_avail, v_res, false;
END;
$$;

CREATE OR REPLACE FUNCTION settle_billing_webhook(
  p_user_id UUID,
  p_provider TEXT,
  p_provider_tx_id TEXT,
  p_event_kind TEXT,
  p_expected_amount_cents INT,
  p_actual_amount_cents INT,
  p_expected_currency TEXT,
  p_actual_currency TEXT,
  p_expected_period billing_period,
  p_actual_period billing_period,
  p_credit_grant BIGINT,
  p_metadata_json JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  ok BOOLEAN,
  reason TEXT,
  ledger_id UUID,
  available_after BIGINT,
  credits_applied BIGINT,
  idempotent_replay BOOLEAN
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_max_int53 CONSTANT BIGINT := 9007199254740991;
  v_avail BIGINT;
  v_res BIGINT;
  v_existing_id UUID;
  v_existing_user_id UUID;
  v_sub_cap BIGINT;
  v_has_live_sub BOOLEAN := false;
  v_delta BIGINT := 0;
  v_clawback BIGINT := 0;
  v_status credit_ledger_status;
  v_meta JSONB;
  v_new_ledger_id UUID;
BEGIN
  IF p_provider IS NULL OR length(btrim(p_provider)) = 0
     OR p_provider_tx_id IS NULL OR length(btrim(p_provider_tx_id)) = 0 THEN
    RETURN QUERY SELECT false, 'invalid_provider_key'::TEXT, NULL::UUID, 0::BIGINT, 0::BIGINT, false;
    RETURN;
  END IF;
  IF p_event_kind NOT IN ('subscription_grant', 'topup_pack', 'refund') THEN
    RETURN QUERY SELECT false, 'invalid_event_kind'::TEXT, NULL::UUID, 0::BIGINT, 0::BIGINT, false;
    RETURN;
  END IF;
  IF p_credit_grant IS NULL OR p_credit_grant <= 0 OR p_credit_grant > c_max_int53 THEN
    RETURN QUERY SELECT false, 'invalid_amount'::TEXT, NULL::UUID, 0::BIGINT, 0::BIGINT, false;
    RETURN;
  END IF;

  INSERT INTO user_wallets (user_id, available, reserved)
  VALUES (p_user_id, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT uw.available, uw.reserved
    INTO v_avail, v_res
    FROM user_wallets uw
   WHERE uw.user_id = p_user_id
   FOR UPDATE;

  SELECT cl.id, cl.user_id
    INTO v_existing_id, v_existing_user_id
    FROM credit_ledger cl
   WHERE cl.provider = p_provider
     AND cl.provider_tx_id = p_provider_tx_id;

  IF FOUND THEN
    IF v_existing_user_id <> p_user_id THEN
      RETURN QUERY SELECT false, 'idempotency_mismatch'::TEXT, NULL::UUID, v_avail, 0::BIGINT, false;
      RETURN;
    END IF;
    RETURN QUERY SELECT true, 'already_processed'::TEXT, v_existing_id, v_avail, 0::BIGINT, true;
    RETURN;
  END IF;

  IF p_actual_amount_cents IS NULL OR p_actual_amount_cents < 0
     OR p_actual_currency IS NULL OR p_actual_currency !~ '^[A-Z]{3}$'
     OR p_actual_amount_cents IS DISTINCT FROM p_expected_amount_cents
     OR p_actual_currency IS DISTINCT FROM p_expected_currency
     OR p_actual_period IS DISTINCT FROM p_expected_period THEN
    RETURN QUERY SELECT false, 'payment_terms_mismatch'::TEXT, NULL::UUID, v_avail, 0::BIGINT, false;
    RETURN;
  END IF;

  SELECT s.rollover_cap_credits
    INTO v_sub_cap
    FROM subscriptions s
   WHERE s.user_id = p_user_id
     AND s.status = 'active'
     AND s.plan_tier <> 'free'
     AND s.current_period_end > now()
   FOR SHARE;
  v_has_live_sub := FOUND;

  v_meta := COALESCE(p_metadata_json, '{}'::jsonb) || jsonb_build_object('event_kind', p_event_kind);

  IF p_event_kind = 'topup_pack' THEN
    IF NOT v_has_live_sub THEN
      RETURN QUERY SELECT false, 'paid_subscription_required'::TEXT, NULL::UUID, v_avail, 0::BIGINT, false;
      RETURN;
    END IF;
    v_delta := p_credit_grant;
    v_status := 'settled';
  ELSIF p_event_kind = 'subscription_grant' THEN
    IF v_has_live_sub AND v_sub_cap > 0 THEN
      -- Cap against (available + reserved) so in-flight holds cannot bypass 2x rollover cap.
      v_delta := GREATEST(0::BIGINT, LEAST(p_credit_grant, v_sub_cap - (v_avail + v_res)));
      v_meta := v_meta || jsonb_build_object(
        'requested_credits', p_credit_grant,
        'capped_out_credits', p_credit_grant - v_delta,
        'rollover_cap_credits', v_sub_cap
      );
    ELSE
      v_delta := p_credit_grant;
    END IF;
    v_status := 'settled';
  ELSE
    -- Chargeback/refund webhook represents money already returned upstream: clamp cleanly.
    v_clawback := LEAST(v_avail, p_credit_grant);
    v_delta := -v_clawback;
    v_status := 'refunded';
    v_meta := v_meta || jsonb_build_object(
      'requested_refund_credits', p_credit_grant,
      'unrecovered_credits', p_credit_grant - v_clawback
    );
  END IF;

  IF v_delta > 0 AND v_avail > c_max_int53 - v_delta THEN
    RETURN QUERY SELECT false, 'int53_overflow'::TEXT, NULL::UUID, v_avail, 0::BIGINT, false;
    RETURN;
  END IF;

  INSERT INTO credit_ledger (
    user_id,
    provider,
    provider_tx_id,
    delta_credits,
    status,
    amount_cents,
    currency,
    billing_period,
    metadata_json
  )
  VALUES (
    p_user_id,
    p_provider,
    p_provider_tx_id,
    v_delta,
    v_status,
    p_actual_amount_cents,
    p_actual_currency,
    p_actual_period,
    v_meta
  )
  RETURNING id INTO v_new_ledger_id;

  UPDATE user_wallets uw
     SET available = uw.available + v_delta,
         updated_at = now()
   WHERE uw.user_id = p_user_id
   RETURNING uw.available INTO v_avail;

  RETURN QUERY SELECT true, 'processed'::TEXT, v_new_ledger_id, v_avail, v_delta, false;
END;
$$;

CREATE OR REPLACE FUNCTION release_expired_reservations(
  p_limit INT DEFAULT 100
)
RETURNS INT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_released INT := 0;
  v_cand RECORD;
  v_locked_id UUID;
  v_res RECORD;
BEGIN
  -- Select unlocked candidates, then sort strictly by (owner_id, id) so concurrent
  -- sweepers always acquire user_wallets -> ai_jobs locks in identical total order.
  FOR v_cand IN
    SELECT c.id, c.owner_id
      FROM (
        SELECT aj.id, aj.owner_id
          FROM ai_jobs aj
         WHERE aj.status IN ('queued', 'running')
           AND aj.lease_until IS NOT NULL
           AND aj.lease_until < now()
           AND aj.reservation_id IS NOT NULL
         ORDER BY aj.lease_until ASC
         LIMIT v_limit
      ) c
     ORDER BY c.owner_id ASC, c.id ASC
  LOOP
    INSERT INTO user_wallets (user_id, available, reserved)
    VALUES (v_cand.owner_id, 0, 0)
    ON CONFLICT (user_id) DO NOTHING;

    PERFORM 1
      FROM user_wallets uw
     WHERE uw.user_id = v_cand.owner_id
     FOR UPDATE;

    SELECT aj.id
      INTO v_locked_id
      FROM ai_jobs aj
     WHERE aj.id = v_cand.id
       AND aj.owner_id = v_cand.owner_id
       AND aj.status IN ('queued', 'running')
       AND aj.lease_until IS NOT NULL
       AND aj.lease_until < now()
       AND aj.reservation_id IS NOT NULL
     FOR UPDATE SKIP LOCKED;

    IF FOUND THEN
      SELECT *
        INTO v_res
        FROM settle_or_release_credits(v_cand.owner_id, v_cand.id::TEXT, 'release');

      IF v_res.ok THEN
        UPDATE ai_jobs aj
           SET status = 'released',
               updated_at = now()
         WHERE aj.id = v_cand.id;
        v_released := v_released + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN v_released;
END;
$$;
