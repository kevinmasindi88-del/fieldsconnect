"use client";
import {VideoUsage} from "@/components/mentorship/CycleVideo";

import { getErrorMessage as safeErrorMessage } from "@/lib/action-errors";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";
import { useOnlinePresence } from "@/components/navigation/AppShell";
import { UserActivityPanel, type DadActivityDay } from "@/components/dad/UserActivityPanel";

type MetricRow = {
  metric_date: string;
  metric_key: string;
  metric_value: number | string;
  calculated_at: string;
};

type MetricGovernanceRow = {
  metric_key: string;
  display_name: string;
  domain: string;
  definition: string;
  calculation_definition: string;
  source_relations: string[];
  source_type: "durable_record" | "behavioral_event" | "mixed";
  measurement_type: "snapshot" | "daily_flow";
  time_basis: string;
  time_rule: string;
  unit: string;
  calculation_cadence: string;
  review_cadence: string;
  privacy_class: string;
  owner_role: string;
  baseline_status: string;
  benchmark_status: string;
  threshold_status: string;
  governance_version: number;
};

type SignupTrendRow = {
  month_start: string;
  signup_count: number | string;
  is_current_month: boolean;
};

type TrendReadinessRow = {
  metric_key: string;
  display_name: string;
  domain: string;
  benchmark_basis:
    | "direct_trend"
    | "derived_kpi_required"
    | "instrumentation_dependency";
  primary_grain: string;
  observation_start: string;
  first_observed_date: string | null;
  last_observed_date: string | null;
  complete_days: number;
  complete_weeks: number;
  complete_months: number;
  min_complete_days: number;
  min_complete_weeks: number;
  min_complete_months: number;
  min_denominator_events: number | null;
  readiness_state:
    | "blocked"
    | "insufficient"
    | "collecting"
    | "eligible_for_review";
  readiness_reason: string;
};

type DerivedKpiReadinessRow = {
  kpi_key: string;
  display_name: string;
  domain: string;
  reference_value: number | string | null;
  latest_value: number | string | null;
  evidence_numerator: number | string;
  evidence_denominator: number | string;
  observation_start: string;
  first_observed_date: string | null;
  last_observed_date: string | null;
  complete_days: number;
  complete_weeks: number;
  min_complete_days: number;
  min_complete_weeks: number;
  min_denominator_events: number;
  readiness_state:
    | "insufficient"
    | "collecting"
    | "eligible_for_review";
  readiness_reason: string;
};

const fallbackMetricLabels: Record<string, string> = {
  users_total: "Total users",
  users_new: "New users",
  connections_total: "Connection requests",
  connections_accepted: "Accepted connections",
  mentorship_requests_total: "Mentorship requests",
  mentorship_requests_accepted: "Accepted mentorship requests",
  mentorships_active: "Active mentorships",
  mentorships_completed: "Completed mentorships",
  mentorship_milestones_completed: "Milestones completed",
  mentorship_action_items_completed: "Action items completed",
  library_documents_total: "Library resources",
  library_documents_published: "Published Library resources",
  posts_total: "Posts",
  comments_total: "Comments",
  post_reactions_total: "Post reactions",
  messages_total: "Messages",
  analytics_events_today: "Tracked events",
};

const overviewKeys = [
  "users_total",
  "connections_accepted",
  "mentorships_active",
  "library_documents_published",
];

const growthActivationKeys = ["users_total", "users_new"];

const mentorshipKeys = [
  "mentorship_requests_total",
  "mentorship_requests_accepted",
  "mentorships_active",
  "mentorships_completed",
  "mentorship_milestones_completed",
  "mentorship_action_items_completed",
];

const engagementKeys = [
  "posts_total",
  "comments_total",
  "post_reactions_total",
  "messages_total",
  "analytics_events_today",
];

const libraryKeys = ["library_documents_total", "library_documents_published"];

function MetricCard({ label, value, online = false, primary = false }: { label: string; value: number; online?: boolean; primary?: boolean }) {
  return (
    <div className={`relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border p-4 shadow-sm sm:p-5 ${primary ? "border-blue-200 bg-gradient-to-br from-blue-50 to-white" : "border-slate-200 bg-white"} ${online ? "col-span-2 lg:col-span-1" : ""}`}>
      <p className="flex items-center gap-2 break-words text-xs font-medium leading-5 text-slate-600 sm:text-sm">
        {online && <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />}
        {label}
      </p>
      <p className="mt-2 break-words text-3xl font-bold tabular-nums tracking-tight text-slate-950">{value.toLocaleString()}</p>
    </div>
  );
}

function MetricBarsContent({
  keys,
  metrics,
  labels,
  compact = false,
}: {
  keys: string[];
  metrics: Map<string, number>;
  labels: Map<string, string>;
  compact?: boolean;
}) {
  const max = Math.max(
    1,
    ...keys.map((key) => metrics.get(key) ?? 0)
  );

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      {keys.map((key) => {
        const value = metrics.get(key) ?? 0;
        const width = Math.max(
          value === 0 ? 0 : 4,
          (value / max) * 100
        );

        return (
          <div key={key}>
            <div
              className={`mb-1 flex items-center justify-between gap-3 ${
                compact ? "text-xs" : "text-sm"
              }`}
            >
              <span className="min-w-0 break-words text-gray-700">
                {labels.get(key) ?? fallbackMetricLabels[key] ?? key}
              </span>
              <span className="shrink-0 font-semibold">
                {value.toLocaleString()}
              </span>
            </div>

            <div
              className={`overflow-hidden rounded-full bg-slate-100 ${
                compact ? "h-1.5" : "h-2"
              }`}
            >
              <div
                className="h-full rounded-full bg-blue-700 transition-all"
                style={{ width: `${width}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MetricBars({
  title,
  keys,
  metrics,
  labels,
}: {
  title: string;
  keys: string[];
  metrics: Map<string, number>;
  labels: Map<string, string>;
}) {
  return (
    <>
      <details className="group min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm sm:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-950">{title}</h2>
            <p className="mt-0.5 text-[11px] text-gray-500">
              {keys.length} metrics
            </p>
          </div>

          <svg
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-gray-500 transition-transform group-open:rotate-180"
            viewBox="0 0 20 20"
            fill="none"
          >
            <path
              d="m5 7.5 5 5 5-5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
            />
          </svg>
        </summary>

        <div className="border-t px-4 py-4">
          <MetricBarsContent
            keys={keys}
            metrics={metrics}
            labels={labels}
            compact
          />
        </div>
      </details>

      <section className="hidden min-w-0 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:block">
        <h2 className="text-lg font-bold tracking-tight text-slate-950">{title}</h2>
        <div className="mt-5">
          <MetricBarsContent
            keys={keys}
            metrics={metrics}
            labels={labels}
          />
        </div>
      </section>
    </>
  );
}
function SignupTrend({
  rows,
  error,
}: {
  rows: SignupTrendRow[];
  error: string | null;
}) {
  const monthLabels = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  const normalizedRows = rows.map((row, index) => ({
    ...row,
    signup_count: Number(row.signup_count),
    index,
  }));

  const max = Math.max(
    1,
    ...normalizedRows.map((row) => row.signup_count)
  );

  const yearGroups: Array<{
    year: string;
    rows: (typeof normalizedRows)[number][];
  }> = [];

  for (const row of normalizedRows) {
    const year = row.month_start.slice(0, 4);
    const currentGroup = yearGroups.at(-1);

    if (currentGroup?.year === year) {
      currentGroup.rows.push(row);
    } else {
      yearGroups.push({
        year,
        rows: [row],
      });
    }
  }

  return (
    <div className="mt-5 min-w-0 border-t pt-5 sm:mt-6 sm:pt-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="font-semibold tracking-tight text-slate-950">12-month signup trend</h3>
          <p className="mt-1 text-sm text-gray-500">
            Gross profile signups by UTC calendar month.
          </p>
        </div>
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
          Rolling 12 months
        </p>
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          {error}
        </div>
      ) : normalizedRows.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          No signup trend data is available.
        </div>
      ) : (
        <div className="mt-4 min-w-0 overflow-x-auto overscroll-x-contain rounded-xl pb-2">
          <div className="flex min-w-[900px] gap-3">
            {yearGroups.map((group) => (
              <div
                key={group.year}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                style={{ flex: `${group.rows.length} 1 0%` }}
              >
                <div className="border-b pb-2 text-center text-xs font-semibold uppercase tracking-[0.16em] text-gray-600">
                  {group.year}
                </div>

                <div
                  className="mt-3 grid gap-2"
                  style={{
                    gridTemplateColumns: `repeat(${group.rows.length}, minmax(0, 1fr))`,
                  }}
                >
                  {group.rows.map((row) => {
                    const previous =
                      row.index > 0
                        ? normalizedRows[row.index - 1].signup_count
                        : null;

                    const delta =
                      previous === null
                        ? null
                        : row.signup_count - previous;

                    const percentChange =
                      previous !== null && previous > 0 && delta !== null
                        ? Math.round((delta / previous) * 100)
                        : null;

                    const monthNumber = Number(
                      row.month_start.slice(5, 7)
                    );

                    const monthLabel =
                      monthLabels[monthNumber - 1] ??
                      row.month_start.slice(5, 7);

                    const barHeight =
                      row.signup_count === 0
                        ? 0
                        : Math.max(
                            10,
                            (row.signup_count / max) * 100
                          );

                    const movementLabel =
                      delta === null
                        ? "12m start"
                        : `${delta > 0 ? "+" : ""}${delta.toLocaleString()} MoM${
                            percentChange !== null
                              ? ` (${percentChange > 0 ? "+" : ""}${percentChange}%)`
                              : ""
                          }`;

                    return (
                      <div
                        key={row.month_start}
                        className={`rounded-lg border border-slate-200 bg-white p-2 ${
                          row.is_current_month
                            ? "border-blue-300 ring-1 ring-blue-600"
                            : ""
                        }`}
                      >
                        <p className="text-center text-xs font-semibold text-gray-700">
                          {monthLabel}
                        </p>

                        <p className="mt-1 text-center text-xl font-semibold tabular-nums">
                          {row.signup_count.toLocaleString()}
                        </p>

                        <div className="mt-2 flex h-28 items-end justify-center rounded-md bg-slate-100 px-2">
                          {row.signup_count > 0 && (
                            <div
                              className="w-full max-w-8 rounded-t-md bg-blue-700 transition-all"
                              style={{
                                height: `${barHeight}%`,
                              }}
                            />
                          )}
                        </div>

                        <p className="mt-2 text-center text-[10px] font-medium text-gray-500">
                          {movementLabel}
                        </p>


                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function formatGovernanceLabel(value: string) {
  return value
    .split("_")
    .map((part) =>
      part.length > 0
        ? `${part[0].toUpperCase()}${part.slice(1)}`
        : part
    )
    .join(" ");
}

function BenchmarkReadinessPanel({
  rows,
  error,
}: {
  rows: TrendReadinessRow[];
  error: string | null;
}) {
  const stateOrder: TrendReadinessRow["readiness_state"][] = [
    "eligible_for_review",
    "collecting",
    "insufficient",
    "blocked",
  ];

  const stateLabels: Record<
    TrendReadinessRow["readiness_state"],
    string
  > = {
    eligible_for_review: "Eligible for review",
    collecting: "Collecting",
    insufficient: "Insufficient",
    blocked: "Blocked",
  };

  const stateCounts = new Map<
    TrendReadinessRow["readiness_state"],
    number
  >();

  for (const state of stateOrder) {
    stateCounts.set(
      state,
      rows.filter((row) => row.readiness_state === state).length
    );
  }

  const basisRank: Record<
    TrendReadinessRow["benchmark_basis"],
    number
  > = {
    direct_trend: 0,
    derived_kpi_required: 1,
    instrumentation_dependency: 2,
  };

  const orderedRows = [...rows].sort((a, b) => {
    const basisDifference =
      basisRank[a.benchmark_basis] -
      basisRank[b.benchmark_basis];

    if (basisDifference !== 0) {
      return basisDifference;
    }

    return a.display_name.localeCompare(b.display_name);
  });

  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 lg:col-span-2">
      <div>
        <h2 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg">
          Trend &amp; benchmark readiness
        </h2>
        <p className="mt-1 max-w-3xl text-xs text-gray-500 sm:text-sm">
          Evidence maturity from the structured post-baseline observation
          window. Eligibility permits review; it does not activate a benchmark.
        </p>
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          {error}
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          No trend-readiness data is available.
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {stateOrder.map((state) => (
              <div
                key={state}
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <p className="text-[11px] font-medium text-gray-500 sm:text-xs">
                  {stateLabels[state]}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {stateCounts.get(state) ?? 0}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {orderedRows.map((row) => {
              const requirements: string[] = [];

              if (row.min_complete_days > 0) {
                requirements.push(
                  `${row.min_complete_days} complete days`
                );
              }

              if (row.min_complete_weeks > 0) {
                requirements.push(
                  `${row.min_complete_weeks} complete weeks`
                );
              }

              if (row.min_complete_months > 0) {
                requirements.push(
                  `${row.min_complete_months} complete months`
                );
              }

              if (row.min_denominator_events !== null) {
                requirements.push(
                  `${row.min_denominator_events} denominator events`
                );
              }

              return (
                <details
                  key={row.metric_key}
                  className="group min-w-0 rounded-xl border border-slate-200 bg-slate-50/70"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">
                        {row.display_name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-gray-500">
                        {formatGovernanceLabel(row.domain)}
                        {" · "}
                        {formatGovernanceLabel(row.benchmark_basis)}
                      </p>
                    </div>

                    <div className="flex max-w-[48%] shrink-0 items-center gap-2">
                      <span className="max-w-[9rem] whitespace-normal break-words rounded-full bg-slate-200/70 px-2 py-1 text-[10px] font-medium text-slate-700 sm:max-w-none sm:text-[11px]">
                        {stateLabels[row.readiness_state]}
                      </span>

                      <svg
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180"
                        viewBox="0 0 20 20"
                        fill="none"
                      >
                        <path
                          d="m5 7.5 5 5 5-5"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.5"
                        />
                      </svg>
                    </div>
                  </summary>

                  <div className="space-y-4 border-t px-4 py-4 text-xs sm:text-sm">
                    <div>
                      <p className="font-semibold text-gray-800">
                        Readiness
                      </p>
                      <p className="mt-1 text-gray-600">
                        {row.readiness_reason}
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="font-semibold text-gray-800">
                          Complete evidence
                        </p>
                        <p className="mt-1 text-gray-600">
                          {row.complete_days} days
                          {" · "}
                          {row.complete_weeks} weeks
                          {" · "}
                          {row.complete_months} months
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Review requirement
                        </p>
                        <p className="mt-1 text-gray-600">
                          {requirements.length > 0
                            ? requirements.join(" · ")
                            : "Dependency-specific gate"}
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Observation window
                        </p>
                        <p className="mt-1 text-gray-600">
                          Starts {row.observation_start}
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Primary grain
                        </p>
                        <p className="mt-1 text-gray-600">
                          {formatGovernanceLabel(row.primary_grain)}
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="font-semibold text-gray-800">
                        Observed range
                      </p>
                      <p className="mt-1 text-gray-600">
                        {row.first_observed_date &&
                        row.last_observed_date
                          ? `${row.first_observed_date} → ${row.last_observed_date}`
                          : "No post-baseline observations yet."}
                      </p>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function formatPercentValue(
  value: number | string | null
) {
  if (value === null) {
    return "—";
  }

  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return "—";
  }

  return `${numericValue.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}%`;
}

function NormalizedKpiReadinessPanel({
  rows,
  error,
}: {
  rows: DerivedKpiReadinessRow[];
  error: string | null;
}) {
  const stateOrder: DerivedKpiReadinessRow["readiness_state"][] = [
    "eligible_for_review",
    "collecting",
    "insufficient",
  ];

  const stateLabels: Record<
    DerivedKpiReadinessRow["readiness_state"],
    string
  > = {
    eligible_for_review: "Eligible for review",
    collecting: "Collecting",
    insufficient: "Insufficient",
  };

  const stateRank: Record<
    DerivedKpiReadinessRow["readiness_state"],
    number
  > = {
    eligible_for_review: 0,
    collecting: 1,
    insufficient: 2,
  };

  const orderedRows = [...rows].sort((a, b) => {
    const stateDifference =
      stateRank[a.readiness_state] -
      stateRank[b.readiness_state];

    if (stateDifference !== 0) {
      return stateDifference;
    }

    return a.display_name.localeCompare(b.display_name);
  });

  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 lg:col-span-2">
      <div>
        <h2 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg">
          Normalized KPI readiness
        </h2>
        <p className="mt-1 max-w-3xl text-xs text-gray-500 sm:text-sm">
          Conversion, activation and outcome rates that provide normalized
          analytical companions to scale-dependent cumulative metrics.
          Pre-pilot references are descriptive only; eligibility permits
          benchmark review and never activates a benchmark automatically.
        </p>
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          {error}
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          No normalized KPI readiness data is available.
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {stateOrder.map((state) => (
              <div
                key={state}
                className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <p className="text-[11px] font-medium text-gray-500 sm:text-xs">
                  {stateLabels[state]}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {
                    rows.filter(
                      (row) => row.readiness_state === state
                    ).length
                  }
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid items-start gap-3 lg:grid-cols-2">
            {orderedRows.map((row) => {
              const evidenceNumerator =
                Number(row.evidence_numerator);

              const evidenceDenominator =
                Number(row.evidence_denominator);

              return (
                <details
                  key={row.kpi_key}
                  className="group min-w-0 rounded-xl border border-slate-200 bg-slate-50/70"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">
                        {row.display_name}
                      </p>

                      <p className="mt-0.5 text-[11px] text-gray-500">
                        {formatGovernanceLabel(row.domain)}
                        {" · "}
                        Normalized rate
                      </p>
                    </div>

                    <div className="flex max-w-[48%] shrink-0 items-center gap-2">
                      <span className="max-w-[9rem] whitespace-normal break-words rounded-full bg-slate-200/70 px-2 py-1 text-[10px] font-medium text-slate-700 sm:max-w-none sm:text-[11px]">
                        {stateLabels[row.readiness_state]}
                      </span>

                      <svg
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180"
                        viewBox="0 0 20 20"
                        fill="none"
                      >
                        <path
                          d="m5 7.5 5 5 5-5"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.5"
                        />
                      </svg>
                    </div>
                  </summary>

                  <div className="space-y-4 border-t px-4 py-4 text-xs sm:text-sm">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div>
                        <p className="font-semibold text-gray-800">
                          Pre-pilot reference
                        </p>
                        <p className="mt-1 text-gray-600">
                          {formatPercentValue(row.reference_value)}
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Latest complete
                        </p>
                        <p className="mt-1 text-gray-600">
                          {formatPercentValue(row.latest_value)}
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Evidence
                        </p>
                        <p className="mt-1 text-gray-600">
                          {evidenceNumerator.toLocaleString()}
                          {" / "}
                          {evidenceDenominator.toLocaleString()}
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Observation start
                        </p>
                        <p className="mt-1 text-gray-600">
                          {row.observation_start}
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="font-semibold text-gray-800">
                          Complete evidence
                        </p>
                        <p className="mt-1 text-gray-600">
                          {row.complete_days} days
                          {" · "}
                          {row.complete_weeks} weeks
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Review gate
                        </p>
                        <p className="mt-1 text-gray-600">
                          {row.min_complete_days} days
                          {" · "}
                          {row.min_complete_weeks} weeks
                          {" · "}
                          {row.min_denominator_events} denominator events
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="font-semibold text-gray-800">
                        Readiness
                      </p>
                      <p className="mt-1 text-gray-600">
                        {row.readiness_reason}
                      </p>
                    </div>

                    <div>
                      <p className="font-semibold text-gray-800">
                        Observed range
                      </p>
                      <p className="mt-1 text-gray-600">
                        {row.first_observed_date &&
                        row.last_observed_date
                          ? `${row.first_observed_date} → ${row.last_observed_date}`
                          : "No complete post-baseline observations yet."}
                      </p>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function MetricGovernancePanel({
  governance,
}: {
  governance: MetricGovernanceRow[];
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 lg:col-span-2">
      <div>
        <h2 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg">
          Metric governance
        </h2>
        <p className="mt-1 max-w-3xl text-xs text-gray-500 sm:text-sm">
          Read-only definitions, sources, time semantics and readiness states for active DAD metrics.
        </p>
      </div>

      {governance.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          Governance metadata is unavailable.
        </div>
      ) : (
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {governance.map((metric) => (
            <details
              key={metric.metric_key}
              className="group min-w-0 rounded-xl border border-slate-200 bg-slate-50/70"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">
                    {metric.display_name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-gray-500">
                    {formatGovernanceLabel(metric.domain)}
                    {" · "}
                    {metric.measurement_type === "daily_flow"
                      ? "Daily flow"
                      : "Snapshot"}
                    {" · "}
                    {metric.time_basis}
                  </p>
                </div>

                <svg
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-gray-500 transition-transform group-open:rotate-180"
                  viewBox="0 0 20 20"
                  fill="none"
                >
                  <path
                    d="m5 7.5 5 5 5-5"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.5"
                  />
                </svg>
              </summary>

              <div className="space-y-4 border-t px-4 py-4 text-xs sm:text-sm">
                <div>
                  <p className="font-semibold text-gray-800">
                    Definition
                  </p>
                  <p className="mt-1 text-gray-600">
                    {metric.definition}
                  </p>
                </div>

                <div>
                  <p className="font-semibold text-gray-800">
                    Calculation
                  </p>
                  <p className="mt-1 text-gray-600">
                    {metric.calculation_definition}
                  </p>
                </div>

                <div>
                  <p className="font-semibold text-gray-800">
                    Time rule
                  </p>
                  <p className="mt-1 text-gray-600">
                    {metric.time_rule}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-gray-800">
                      Source
                    </p>
                    <p className="mt-1 break-words text-gray-600">
                      {metric.source_relations.join(", ") ||
                        "Not specified"}
                    </p>
                  </div>

                  <div>
                    <p className="font-semibold text-gray-800">
                      Source type
                    </p>
                    <p className="mt-1 text-gray-600">
                      {formatGovernanceLabel(metric.source_type)}
                    </p>
                  </div>

                  <div>
                    <p className="font-semibold text-gray-800">
                      Unit
                    </p>
                    <p className="mt-1 text-gray-600">
                      {formatGovernanceLabel(metric.unit)}
                    </p>
                  </div>

                  <div>
                    <p className="font-semibold text-gray-800">
                      Owner role
                    </p>
                    <p className="mt-1 text-gray-600">
                      {formatGovernanceLabel(metric.owner_role)}
                    </p>
                  </div>

                  <div>
                    <p className="font-semibold text-gray-800">
                      Calculation cadence
                    </p>
                    <p className="mt-1 text-gray-600">
                      {formatGovernanceLabel(
                        metric.calculation_cadence
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="font-semibold text-gray-800">
                      Review cadence
                    </p>
                    <p className="mt-1 text-gray-600">
                      {formatGovernanceLabel(
                        metric.review_cadence
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="font-semibold text-gray-800">
                      Privacy class
                    </p>
                    <p className="mt-1 text-gray-600">
                      {formatGovernanceLabel(
                        metric.privacy_class
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="font-semibold text-gray-800">
                      Governance version
                    </p>
                    <p className="mt-1 text-gray-600">
                      v{metric.governance_version}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <span className="rounded-full border bg-white px-2.5 py-1 text-[11px] font-medium text-gray-600">
                    Baseline:{" "}
                    {formatGovernanceLabel(
                      metric.baseline_status
                    )}
                  </span>

                  <span className="rounded-full border bg-white px-2.5 py-1 text-[11px] font-medium text-gray-600">
                    Benchmark:{" "}
                    {formatGovernanceLabel(
                      metric.benchmark_status
                    )}
                  </span>

                  <span className="rounded-full border bg-white px-2.5 py-1 text-[11px] font-medium text-gray-600">
                    Threshold:{" "}
                    {formatGovernanceLabel(
                      metric.threshold_status
                    )}
                  </span>
                </div>
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}

function AnalystWorkflow() {
  return (
    <>
      <details className="group min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm sm:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Analyst workflow</h2>
            <p className="mt-0.5 text-[11px] text-gray-500">
              Review workspace
            </p>
          </div>

          <svg
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-gray-500 transition-transform group-open:rotate-180"
            viewBox="0 0 20 20"
            fill="none"
          >
            <path
              d="m5 7.5 5 5 5-5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
            />
          </svg>
        </summary>

        <div className="border-t px-4 py-4">
          <p className="text-xs text-gray-600">
            Observation → evidence → interpretation → recommendation → action → outcome.
          </p>

          <div className="mt-4 rounded-xl border border-dashed p-3 text-xs text-gray-500">
            Analyst review workspace is connected at database level and will be surfaced here next.
          </div>
        </div>
      </details>

      <section className="hidden min-w-0 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:block">
        <h2 className="text-lg font-semibold">Analyst workflow</h2>
        <p className="mt-2 text-sm text-gray-600">
          Observation → evidence → interpretation → recommendation → action → outcome.
        </p>
        <div className="mt-5 rounded-xl border border-dashed p-4 text-sm text-gray-500">
          Analyst review workspace is connected at database level and will be surfaced here next.
        </div>
      </section>
    </>
  );
}
export function DadDashboard() {
  const onlineUserIds = useOnlinePresence();
  const [metrics, setMetrics] = useState<MetricRow[]>([]);
  const [dailyActivity, setDailyActivity] = useState<DadActivityDay[]>([]);
  const [dailyActivityError, setDailyActivityError] = useState<string | null>(null);
  const [governance, setGovernance] = useState<MetricGovernanceRow[]>([]);
  const [signupTrend, setSignupTrend] = useState<SignupTrendRow[]>([]);
  const [signupTrendError, setSignupTrendError] = useState<string | null>(null);
  const [trendReadiness, setTrendReadiness] = useState<TrendReadinessRow[]>([]);
  const [trendReadinessError, setTrendReadinessError] = useState<string | null>(null);
  const [derivedKpiReadiness, setDerivedKpiReadiness] = useState<DerivedKpiReadinessRow[]>([]);
  const [derivedKpiReadinessError, setDerivedKpiReadinessError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setMessage("Supabase is not configured.");
      setIsLoading(false);
      return;
    }

    const supabase = getSupabaseBrowserClient();
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user;

    if (!user) {
      setHasAccess(false);
      setIsLoading(false);
      return;
    }

    const { data: access, error: accessError } = await supabase.rpc("has_dad_access");

    if (accessError || !access) {
      setHasAccess(false);
      setIsLoading(false);
      return;
    }

    setHasAccess(true);

    const [
      metricsResult,
      governanceResult,
      signupTrendResult,
      trendReadinessResult,
      derivedKpiReadinessResult,
      dailyActivityResult,
    ] = await Promise.all([
      supabase
        .from("dad_daily_metrics")
        .select("metric_date, metric_key, metric_value, calculated_at")
        .eq("dimension_type", "global")
        .eq("dimension_value", "all")
        .order("metric_date", { ascending: false })
        .limit(100),
      supabase
        .from("dad_metric_governance")
        .select(
          "metric_key, display_name, domain, definition, calculation_definition, source_relations, source_type, measurement_type, time_basis, time_rule, unit, calculation_cadence, review_cadence, privacy_class, owner_role, baseline_status, benchmark_status, threshold_status, governance_version"
        )
        .eq("is_active", true)
        .order("metric_key", { ascending: true }),
      supabase.rpc("get_dad_signup_monthly_12m", {
        p_as_of: new Date().toISOString().slice(0, 10),
      }),
      supabase.rpc("get_dad_trend_readiness", {
        p_as_of: new Date().toISOString().slice(0, 10),
      }),
      supabase.rpc("get_dad_derived_kpi_readiness", {
        p_as_of: new Date().toISOString().slice(0, 10),
      }),
      supabase.rpc("get_dad_activity_30d", { p_days: 30 }),
    ]);

    if (metricsResult.error) {
      setMessage(safeErrorMessage(metricsResult.error, "Unable to load dashboard metrics."));
      setIsLoading(false);
      return;
    }

    if (governanceResult.error) {
      setGovernance([]);
      setMessage("Metrics loaded, but governance metadata is unavailable.");
    } else {
      setGovernance((governanceResult.data ?? []) as MetricGovernanceRow[]);
    }

    if (signupTrendResult.error) {
      setSignupTrend([]);
      setSignupTrendError("The 12-month signup trend is unavailable.");
    } else {
      setSignupTrend(
        (signupTrendResult.data ?? []) as SignupTrendRow[]
      );
      setSignupTrendError(null);
    }

    if (trendReadinessResult.error) {
      setTrendReadiness([]);
      setTrendReadinessError(
        "Trend and benchmark readiness is unavailable."
      );
    } else {
      setTrendReadiness(
        (trendReadinessResult.data ?? []) as TrendReadinessRow[]
      );
      setTrendReadinessError(null);
    }

    if (derivedKpiReadinessResult.error) {
      setDerivedKpiReadiness([]);
      setDerivedKpiReadinessError(
        "Normalized KPI readiness is unavailable."
      );
    } else {
      setDerivedKpiReadiness(
        (derivedKpiReadinessResult.data ?? []) as DerivedKpiReadinessRow[]
      );
      setDerivedKpiReadinessError(null);
    }

    if (dailyActivityResult.error) {
      setDailyActivity([]);
      setDailyActivityError("Daily login and active-user data is unavailable.");
    } else {
      setDailyActivity((dailyActivityResult.data ?? []) as DadActivityDay[]);
      setDailyActivityError(null);
    }

    const newestDate = metricsResult.data?.[0]?.metric_date;
    setMetrics(
      (metricsResult.data ?? []).filter((row) => row.metric_date === newestDate)
    );
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const metricMap = useMemo(() => {
    return new Map(metrics.map((row) => [row.metric_key, Number(row.metric_value)]));
  }, [metrics]);

  const metricLabelMap = useMemo(() => {
    return new Map(governance.map((row) => [row.metric_key, row.display_name]));
  }, [governance]);

  const metricGovernanceMap = useMemo(() => {
    return new Map(governance.map((row) => [row.metric_key, row]));
  }, [governance]);

  const lastCalculatedAt = metrics
    .map((row) => row.calculated_at)
    .sort()
    .at(-1);

  async function refreshLatest() {
    if (!isSupabaseConfigured()) return;

    setIsRefreshing(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.rpc("refresh_dad_metrics", {
        p_date: new Date().toISOString().slice(0, 10),
      });

      if (error) throw error;

      await loadMetrics();
      setMessage("Latest metrics refreshed.");
    } catch (error) {
      setMessage(safeErrorMessage(error, "Unable to refresh DAD."));
    } finally {
      setIsRefreshing(false);
    }
  }

  if (isLoading || hasAccess === null) {
    return (
      <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <p className="text-sm text-gray-500">Loading DAD…</p>
      </main>
    );
  }

  if (!hasAccess) {
    return (
      <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="rounded-2xl border p-6">
          <h1 className="text-2xl font-semibold">Data Analytics Dashboard</h1>
          <p className="mt-2 text-gray-600">You do not currently have access to DAD.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <VideoUsage />
      <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-3xl">Data Analytics Dashboard</h1>
          <div className="mt-2 h-1 w-10 rounded-full bg-blue-600" aria-hidden="true" />
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-col md:items-end">
          <button
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-black px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"
            disabled={isRefreshing}
            onClick={refreshLatest}
            type="button"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${isRefreshing ? "motion-safe:animate-spin" : ""}`}><path d="M20 11a8 8 0 1 0-2.3 6"/><path d="M20 4v7h-7"/></svg>
            {isRefreshing ? "Refreshing…" : "Refresh latest"}
          </button>
          {lastCalculatedAt && (
            <p className="text-xs text-gray-500">
              Last calculated {new Date(lastCalculatedAt).toLocaleString()}
            </p>
          )}
        </div>
      </div>

      {message && (
        <div className="mt-5 rounded-xl border bg-gray-50 px-4 py-3 text-sm text-gray-700">
          {message}
        </div>
      )}

      <section className="mt-6 grid grid-cols-2 gap-3 sm:mt-8 sm:gap-4 lg:grid-cols-5">
        {overviewKeys.map((key) => (
          <MetricCard
            key={key}
            label={metricLabelMap.get(key) ?? fallbackMetricLabels[key] ?? key}
            value={metricMap.get(key) ?? 0}
            primary={key === "users_total"}
          />
        ))}
        <MetricCard label="Online now" value={onlineUserIds.size} online />
      </section>

      <div className="mt-5 grid min-w-0 items-start gap-4 sm:mt-7 sm:gap-5 lg:grid-cols-2">
        <UserActivityPanel
          rows={dailyActivity}
          error={dailyActivityError}
          loading={isLoading}
        />

        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 lg:col-span-2">
          <h2 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg">Growth &amp; Activation</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:mt-5 sm:gap-4">
            {growthActivationKeys.map((key) => {
              const governanceRow = metricGovernanceMap.get(key);

              return (
                <div key={key} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                  <p className="text-xs font-medium text-gray-500 sm:text-sm">
                    {metricLabelMap.get(key) ?? fallbackMetricLabels[key] ?? key}
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-slate-950 sm:text-3xl">
                    {(metricMap.get(key) ?? 0).toLocaleString()}
                  </p>
                  {governanceRow && (
                    <p className="mt-2 text-[11px] text-gray-500 sm:text-xs">
                      {governanceRow.measurement_type === "daily_flow"
                        ? "Daily flow"
                        : "Snapshot"}
                      {" · "}
                      {governanceRow.time_basis}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <SignupTrend
            rows={signupTrend}
            error={signupTrendError}
          />
        </section>

        <MetricBars
          title="Mentorship"
          keys={mentorshipKeys}
          metrics={metricMap}
          labels={metricLabelMap}
        />
        <MetricBars
          title="Engagement"
          keys={engagementKeys}
          metrics={metricMap}
          labels={metricLabelMap}
        />
        <MetricBars
          title="Library"
          keys={libraryKeys}
          metrics={metricMap}
          labels={metricLabelMap}
        />

        <BenchmarkReadinessPanel
          rows={trendReadiness}
          error={trendReadinessError}
        />

        <NormalizedKpiReadinessPanel
          rows={derivedKpiReadiness}
          error={derivedKpiReadinessError}
        />

        <AnalystWorkflow />

        <MetricGovernancePanel governance={governance} />
      </div>
    </main>
  );
}
