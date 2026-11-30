// Live mentorship is restricted by the authenticated, server-enforced pilot gate.

import { createClient } from "@supabase/supabase-js";

type RequestPayload = {
  action?: unknown;
  bankCode?: unknown;
  accountName?: unknown;
  accountNumber?: unknown;
};

type PaystackBank = {
  name?: string;
  code?: string;
  active?: boolean;
  currency?: string;
};

type PaystackListBanksResponse = {
  status?: boolean;
  message?: string;
  data?: PaystackBank[];
};

type PaystackSubaccountResponse = {
  status?: boolean;
  message?: string;
  data?: {
    subaccount_code?: string;
    active?: boolean;
    domain?: string;
    currency?: string;
    is_verified?: boolean;
    percentage_charge?: number;
  };
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function isBankCode(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{2,20}$/.test(value)
  );
}

function isAccountName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= 2 &&
    value.trim().length <= 120
  );
}

function isAccountNumber(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{6,20}$/.test(value)
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders,
    });
  }

  if (req.method !== "POST") {
    return jsonResponse(
      {
        ok: false,
        error: "method_not_allowed",
      },
      405,
    );
  }


  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey =
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackSecretKey =
    Deno.env.get("FC_PAYSTACK_LIVE_SECRET_KEY");

  if (
    !supabaseUrl ||
    !anonKey ||
    !serviceRoleKey ||
    !paystackSecretKey || !/^sk_live_[A-Za-z0-9]+$/.test(paystackSecretKey)
  ) {
    console.error(
      "mentor-payment-settings is missing required environment variables.",
    );

    return jsonResponse(
      {
        ok: false,
        error: "server_not_configured",
      },
      500,
    );
  }

  const authHeader =
    req.headers.get("authorization") ?? "";

  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse(
      {
        ok: false,
        error: "unauthorized",
      },
      401,
    );
  }

  const accessToken = authHeader.slice(7).trim();

  const userClient = createClient(
    supabaseUrl,
    anonKey,
    {
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );

  const {
    data: userData,
    error: userError,
  } = await userClient.auth.getUser(accessToken);

  if (userError || !userData.user) {
    return jsonResponse(
      {
        ok: false,
        error: "unauthorized",
      },
      401,
    );
  }

  const { data: pilotAllowed, error: pilotError } = await userClient.rpc("can_use_paid_mentorship_pilot");
  if (pilotError || pilotAllowed !== true) return jsonResponse({ok:false,error:"payment_launch_deferred"},403);

  let payload: RequestPayload;

  try {
    payload = (await req.json()) as RequestPayload;
  } catch {
    return jsonResponse(
      {
        ok: false,
        error: "invalid_json",
      },
      400,
    );
  }

  const adminClient = createClient(
    supabaseUrl,
    serviceRoleKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );

  if (payload.action === "list_banks") {
    let paystackResponse: Response;

    try {
      paystackResponse = await fetch(
        "https://api.paystack.co/bank?country=south%20africa&currency=ZAR&perPage=100",
        {
          headers: {
            Authorization:
              `Bearer ${paystackSecretKey}`,
          },
        },
      );
    } catch {
      return jsonResponse(
        {
          ok: false,
          error: "paystack_unreachable",
        },
        502,
      );
    }

    let paystackPayload: PaystackListBanksResponse;

    try {
      paystackPayload =
        (await paystackResponse.json()) as PaystackListBanksResponse;
    } catch {
      return jsonResponse(
        {
          ok: false,
          error: "invalid_paystack_response",
        },
        502,
      );
    }

    if (
      !paystackResponse.ok ||
      paystackPayload.status !== true ||
      !Array.isArray(paystackPayload.data)
    ) {
      return jsonResponse(
        {
          ok: false,
          error: "bank_list_failed",
        },
        502,
      );
    }

    const banks = paystackPayload.data
      .filter(
        (bank) =>
          typeof bank.name === "string" &&
          typeof bank.code === "string" &&
          bank.active !== false,
      )
      .map((bank) => ({
        name: bank.name as string,
        code: bank.code as string,
      }))
      .sort((left, right) =>
        left.name.localeCompare(right.name)
      );

    // Provider verification can change after an account is submitted.
    const { data: liveAccount, error: lookupError } = await adminClient
      .from("mentor_payment_accounts").select("provider_account_code")
      .eq("mentor_id",userData.user.id).eq("provider_mode","live").maybeSingle();
    if (lookupError) return jsonResponse({ok:false,error:"payment_account_lookup_failed"},500);
    let payoutAccount: {status: string; can_receive_payments: boolean} | null = null;
    if (liveAccount) {
      let verified = false;
      try {
        const response = await fetch("https://api.paystack.co/subaccount/" + encodeURIComponent(liveAccount.provider_account_code), {headers:{Authorization:"Bearer " + paystackSecretKey}});
        const result = await response.json() as PaystackSubaccountResponse;
        const account = result.data;
        verified = response.ok && result.status === true && account?.subaccount_code === liveAccount.provider_account_code &&
          account?.domain === "live" && account.currency === "ZAR" && account.active === true &&
          account.is_verified === true && Number(account.percentage_charge) === 15;
      } catch { /* Fail closed; do not treat an unreachable account as verified. */ }
      payoutAccount = {status:verified?"active":"pending_verification",can_receive_payments:verified};
      const {error: statusError} = await adminClient.from("mentor_payment_accounts").update(payoutAccount)
        .eq("mentor_id",userData.user.id).eq("provider_mode","live").eq("provider_account_code",liveAccount.provider_account_code);
      if (statusError) return jsonResponse({ok:false,error:"payment_account_save_failed"},500);
    }
    return jsonResponse({ok:true,state:"banks_ready",banks,payout_account:payoutAccount});
  }

  if (payload.action !== "configure_account") {
    return jsonResponse(
      {
        ok: false,
        error: "unsupported_action",
      },
      400,
    );
  }

  if (
    !isBankCode(payload.bankCode) ||
    !isAccountName(payload.accountName) ||
    !isAccountNumber(payload.accountNumber)
  ) {
    return jsonResponse(
      {
        ok: false,
        error: "invalid_bank_details",
      },
      400,
    );
  }

  const {
    data: mentorProfile,
    error: mentorProfileError,
  } = await userClient
    .from("mentor_profiles")
    .select("mentor_id")
    .eq("mentor_id", userData.user.id)
    .maybeSingle();

  if (mentorProfileError) {
    console.error(
      "Unable to check mentor profile for payout configuration.",
      {
        userId: userData.user.id,
        code: mentorProfileError.code ?? null,
        message: mentorProfileError.message ?? null,
        details: mentorProfileError.details ?? null,
        hint: mentorProfileError.hint ?? null,
      },
    );

    return jsonResponse(
      {
        ok: false,
        error: "mentor_profile_lookup_failed",
      },
      500,
    );
  }

  if (!mentorProfile) {
    return jsonResponse(
      {
        ok: false,
        error: "mentor_profile_required",
      },
      409,
    );
  }

  const {
    data: paymentPolicy,
    error: policyError,
  } = await userClient
    .from("mentorship_payment_policies")
    .select("platform_fee_bps")
    .eq("is_active", true)
    .order("effective_from", {
      ascending: false,
    })
    .limit(1)
    .maybeSingle();

  if (
    policyError ||
    !paymentPolicy ||
    typeof paymentPolicy.platform_fee_bps !== "number"
  ) {
    console.error(
      "Unable to resolve active mentorship payment policy.",
    );

    return jsonResponse(
      {
        ok: false,
        error: "payment_policy_unavailable",
      },
      500,
    );
  }

  const {
    data: existingAccount,
    error: accountLookupError,
  } = await userClient
    .from("mentor_payment_accounts")
    .select("provider_account_code")
    .eq("mentor_id", userData.user.id)
    .eq("provider_mode", "live")
    .maybeSingle();

  if (accountLookupError) {
    console.error(
      "Unable to resolve mentor payment account.",
      {
        userId: userData.user.id,
        code: accountLookupError.code ?? null,
        message: accountLookupError.message ?? null,
        details: accountLookupError.details ?? null,
        hint: accountLookupError.hint ?? null,
      },
    );

    return jsonResponse(
      {
        ok: false,
        error: "payment_account_lookup_failed",
      },
      500,
    );
  }

  const percentageCharge = paymentPolicy.platform_fee_bps / 100;
  if (percentageCharge !== 15) return jsonResponse({ok:false,error:"payment_policy_unavailable"},409);
  // Do not modify payout routing while a live payment is awaiting settlement/activation.
  const {count: outstanding, error: outstandingError} = await adminClient.from("mentorship_payment_orders")
    .select("id",{count:"exact",head:true}).eq("mentor_id",userData.user.id)
    .eq("provider_mode","live").in("status",["awaiting_payment","review_required"]);
  if (outstandingError || (outstanding ?? 0) > 0) return jsonResponse({ok:false,error:"payout_change_blocked_by_payment"},409);
  if (existingAccount) {
    const {error: pauseError} = await adminClient.from("mentor_payment_accounts")
      .update({status:"pending_verification",can_receive_payments:false})
      .eq("mentor_id",userData.user.id).eq("provider_mode","live").eq("provider_account_code",existingAccount.provider_account_code);
    if (pauseError) return jsonResponse({ok:false,error:"payment_account_save_failed"},500);
  }

  const accountName = payload.accountName.trim();
  const bankCode = payload.bankCode.trim();
  const accountNumber = payload.accountNumber.trim();

  const endpoint = existingAccount
    ? `https://api.paystack.co/subaccount/${encodeURIComponent(
        existingAccount.provider_account_code,
      )}`
    : "https://api.paystack.co/subaccount";

  const providerBody = existingAccount
    ? {
        business_name: accountName,
        bank_code: bankCode,
        account_number: accountNumber,
        percentage_charge: percentageCharge,
        active: true,
      }
    : {
        business_name: accountName,
        settlement_bank: bankCode,
        account_number: accountNumber,
        percentage_charge: percentageCharge,
      };

  let providerResponse: Response;

  try {
    providerResponse = await fetch(endpoint, {
      method: existingAccount ? "PUT" : "POST",
      headers: {
        Authorization:
          `Bearer ${paystackSecretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(providerBody),
    });
  } catch {
    return jsonResponse(
      {
        ok: false,
        error: "paystack_unreachable",
      },
      502,
    );
  }

  let providerPayload: PaystackSubaccountResponse;

  try {
    providerPayload =
      (await providerResponse.json()) as PaystackSubaccountResponse;
  } catch {
    return jsonResponse(
      {
        ok: false,
        error: "invalid_paystack_response",
      },
      502,
    );
  }

  const providerAccountCode =
    providerPayload.data?.subaccount_code;

  if (
    !providerResponse.ok ||
    providerPayload.status !== true ||
    typeof providerAccountCode !== "string" ||
    !providerAccountCode.startsWith("ACCT_") || providerPayload.data?.domain !== "live" || providerPayload.data?.currency !== "ZAR"
  ) {
    console.error(
      "Paystack rejected mentor payout account configuration.",
      {
        status: providerResponse.status,
        userId: userData.user.id,
        providerMessage:
          providerPayload.message ?? null,
      },
    );

    return jsonResponse(
      {
        ok: false,
        error: "payout_account_configuration_failed",
      },
      502,
    );
  }

  const ready = providerPayload.data?.is_verified === true && providerPayload.data?.active === true && Number(providerPayload.data?.percentage_charge) === 15;
  const {
    error: saveError,
  } = await adminClient
    .from("mentor_payment_accounts")
    .upsert(
      {
        mentor_id: userData.user.id,
        provider: "paystack",
        provider_mode: "live",
        provider_account_code: providerAccountCode,
        status: ready ? "active" : "pending_verification",
        display_name: null,
        settlement_bank_name: null,
        account_last4: null,
        can_receive_payments: ready,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "mentor_id",
      },
    );

  if (saveError) {
    console.error(
      "Unable to save mentor payout provider reference.",
      {
        userId: userData.user.id,
      },
    );

    return jsonResponse(
      {
        ok: false,
        error: "payment_account_save_failed",
      },
      500,
    );
  }

  return jsonResponse({
    ok: true,
    state: ready ? "ready" : "pending_verification",
  });
});
