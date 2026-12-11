"use client";

import { getErrorMessage as safeErrorMessage } from "@/lib/action-errors";
import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Children, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { MentorDiscoveryGallery } from "@/components/mentorship/MentorDiscoveryGallery";
import { MentorRating, type MentorRatingSummary } from "@/components/mentorship/MentorRating";
import {
  getActionErrorMessage,
  getMessageAlertClass,
} from "@/lib/action-errors";

type Profile = {
  id: string;
  display_name: string;
  username: string | null;
  role_type: string;
  field: string | null;
  bio: string | null;
  mentor_available: boolean;
  avatar_url: string | null;
  profile_visibility?: "public" | "connections" | "private";
};

type Connection = {
  id: string;
  requester_id: string;
  recipient_id: string;
  status: "pending" | "accepted" | "declined" | "cancelled";
  created_at: string;
};

type MentorshipRequest = {
  id: string;
  mentee_id: string;
  mentor_id: string;
  mentorship_field: string;
  objective: string;
  motivation: string;
  requested_duration:
    | "3_months"
    | "6_months"
    | "1_year"
    | "ongoing";
  requested_frequency:
    | "weekly"
    | "fortnightly"
    | "monthly"
    | "flexible";
  proposed_duration:
    | "3_months"
    | "6_months"
    | "1_year"
    | "ongoing"
    | null;
  proposed_frequency:
    | "weekly"
    | "fortnightly"
    | "monthly"
    | "flexible"
    | null;
  proposal_message: string | null;
  status:
    | "pending"
    | "change_proposed"
    | "awaiting_payment"
    | "accepted"
    | "declined"
    | "cancelled"
    | "expired";
  requested_payment_mode: "free" | "paid";
  requested_price_amount_minor: number;
  requested_currency: string;
  proposed_payment_mode: "free" | "paid" | null;
  proposed_price_amount_minor: number | null;
  proposed_currency: string | null;
  payment_due_at: string | null;
  requested_at: string;
  expires_at: string | null;
};

type Mentorship = {
  id: string;
  request_id: string;
  mentor_id: string;
  mentee_id: string;
  mentorship_field: string;
  agreed_duration:
    | "3_months"
    | "6_months"
    | "1_year"
    | "ongoing";
  agreed_frequency:
    | "weekly"
    | "fortnightly"
    | "monthly"
    | "flexible";
  objective: string;
  status:
    | "active"
    | "paused"
    | "completion_requested"
    | "completed"
    | "cancelled"
    | "ended_early";
  start_date: string;
  expected_end_date: string | null;
  created_at: string;
  updated_at: string;
};

type PaymentOrder = {
  id: string;
  request_id: string;
  mentorship_id: string | null;
  mentor_id: string;
  mentee_id: string;
  currency: string;
  gross_amount_minor: number;
  status:
    | "awaiting_payment"
    | "paid"
    | "failed"
    | "expired"
    | "cancelled"
    | "refunded"
    | "review_required";
  payment_expires_at: string;
  paid_at: string | null;
  agreed_duration:
    | "3_months"
    | "6_months"
    | "1_year";
  agreed_frequency:
    | "weekly"
    | "fortnightly"
    | "monthly"
    | "flexible";
  mentorship_field: string;
  payment_review_reason: string | null;
  created_at: string;
};

type PaymentInitializationResponse = {
  ok?: boolean;
  state?: string;
  orderId?: string;
  mentorshipId?: string | null;
  authorizationUrl?: string;
  accessCode?: string;
  paymentExpiresAt?: string | null;
  error?: string;
};

type Skill = {
  profile_id: string;
  name: string;
};

type PeopleSearchCriteria = {
  term: string;
  role: string;
  mentor: string;
};

// Paid checkout is disabled after the Paystack demo, irrespective of env flags.
const LIVE_PILOT_TERMS_VERSION = "2026-11-30-live-pilot-v1";

const PEOPLE_SEARCH_PAGE_SIZE = 20;

// Reuse the previous dashboard while validating it against live data.
// In-memory only, account-scoped, and short-lived; this also makes switching
// between Connect and Mentors instant on repeat visits.
type ConnectionPageSnapshot = {
  userId: string;
  timestamp: number;
  profiles: Profile[];
  connections: Connection[];
  mentorshipRequests: MentorshipRequest[];
  mentorships: Mentorship[];
  paymentOrders: PaymentOrder[];
  skills: Skill[];
};
let cachedConnectionPage: ConnectionPageSnapshot | null = null;
const CONNECTION_CACHE_TTL_MS = 2 * 60 * 1000;

export function ConnectionWorkflow({ view = "connections" }: { view?: "connections" | "mentorship" }) {
  const router = useRouter();
  const [notificationRequestId, setNotificationRequestId] = useState<string | null>(null);
  const notificationScrolledRef = useRef<string | null>(null);
  useEffect(() => {
    if (view === "mentorship") {
      const id = new URLSearchParams(window.location.search).get("request");
      setNotificationRequestId(id && /^[0-9a-f-]{36}$/i.test(id) ? id : null);
    }
  }, [view]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [PUBLIC_PAID_MENTORSHIPS_ENABLED, setPaidPilotEnabled] = useState(false);
  const [paymentTermsAccepted, setPaymentTermsAccepted] = useState<Record<string, boolean>>({});
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [mentorshipRequests, setMentorshipRequests] =
    useState<MentorshipRequest[]>([]);
  const [mentorships, setMentorships] =
    useState<Mentorship[]>([]);
  const [paymentOrders, setPaymentOrders] =
    useState<PaymentOrder[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [peopleSearchResults, setPeopleSearchResults] =
    useState<Profile[]>([]);
  const [mentorRatingsById, setMentorRatingsById] = useState<Record<string, MentorRatingSummary>>({});
  const mentorResultsRef = useRef<HTMLDivElement | null>(null);
  const mentorSearchSectionRef = useRef<HTMLDivElement | null>(null);
  const scrollToMentorResultsRef = useRef(false);
  const [mentorResultsMaxHeight, setMentorResultsMaxHeight] =
    useState<number | null>(null);
  const [peopleSearchCriteria, setPeopleSearchCriteria] =
    useState<PeopleSearchCriteria | null>(null);
  const [peopleSearchOffset, setPeopleSearchOffset] =
    useState(0);
  const [hasMorePeople, setHasMorePeople] =
    useState(false);
  const [hasSearchedPeople, setHasSearchedPeople] =
    useState(false);
  const [isSearchingPeople, setIsSearchingPeople] =
    useState(false);
  const [peopleSearchError, setPeopleSearchError] =
    useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [connectionSearch, setConnectionSearch] = useState("");
  const [connectionSearchOpen, setConnectionSearchOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [counterproposalRequestId, setCounterproposalRequestId] =
    useState<string | null>(null);
  const [counterproposalDuration, setCounterproposalDuration] =
    useState<"3_months" | "6_months" | "1_year" | "ongoing">(
      "6_months"
    );
  const [counterproposalFrequency, setCounterproposalFrequency] =
    useState<"weekly" | "fortnightly" | "monthly" | "flexible">(
      "monthly"
    );
  const [counterproposalMessage, setCounterproposalMessage] =
    useState("");

  const [
    isMentorshipHistoryOpen,
    setIsMentorshipHistoryOpen,
  ] = useState(false);

  // Support previously issued Paystack callback URLs.
  useEffect(() => {
    if (view !== "connections" || typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("payment") === "return") {
      window.location.replace(`/mentorships${window.location.search}`);
    }
  }, [view]);

  const profileById = useMemo(() => {
    return new Map(profiles.map((profile) => [profile.id, profile]));
  }, [profiles]);

  const skillsByProfileId = useMemo(() => {
    const skillMap = new Map<string, string[]>();

    skills.forEach((skill) => {
      const profileSkills = skillMap.get(skill.profile_id) ?? [];
      profileSkills.push(skill.name);
      skillMap.set(skill.profile_id, profileSkills);
    });

    return skillMap;
  }, [skills]);


  // Only display mentor discovery results after the user selects Find mentors.
  // search_people excludes existing connections, so include eligible connected mentors.
  const mentorSearchProfiles = useMemo(() => {
    if (view !== "mentorship" || !hasSearchedPeople || !peopleSearchCriteria) {
      return [];
    }
    const term = peopleSearchCriteria.term.toLocaleLowerCase();
    const relatedMentors = connections
      .filter((connection) => connection.status === "accepted" || connection.status === "pending")
      .map((connection) =>
        profiles.find((profile) =>
          profile.id === (connection.requester_id === currentUserId
            ? connection.recipient_id : connection.requester_id)
        )
      )
      .filter((profile): profile is Profile =>
        Boolean(profile?.mentor_available && profile.id !== currentUserId)
      )
      .filter((profile) =>
        peopleSearchCriteria.role === "all" ||
        profile.role_type === peopleSearchCriteria.role
      )
      .filter((profile) =>
        !term || [
          profile.display_name,
          profile.username ?? "",
          profile.field ?? "",
          ...(skillsByProfileId.get(profile.id) ?? []),
        ].some((value) => value.toLocaleLowerCase().includes(term))
      );

    const unique = new Map<string, Profile>();
    for (const profile of [...relatedMentors, ...peopleSearchResults]) {
      unique.set(profile.id, profile);
    }
    return Array.from(unique.values()).sort((a, b) =>
      a.display_name.localeCompare(b.display_name)
    );
  }, [
    view, hasSearchedPeople, peopleSearchCriteria, connections,
    profiles, currentUserId, peopleSearchResults, skillsByProfileId,
  ]);

  useEffect(() => {
    if (view !== "mentorship" || isSearchingPeople || !scrollToMentorResultsRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const results = mentorSearchSectionRef.current;
      if (!results) return;
      scrollToMentorResultsRef.current = false;
      const header = document.querySelector("header.sticky");
      const headerBottom = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
      const top = results.getBoundingClientRect().top + window.scrollY - headerBottom - 12;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [view, isSearchingPeople]);

  useEffect(() => {
    if (mentorSearchProfiles.length <= 3) {
      setMentorResultsMaxHeight(null);
      return;
    }

    const container = mentorResultsRef.current;
    if (!container) return;

    const firstThree = Array.from(container.children).slice(
      0,
      3
    ) as HTMLElement[];

    function measure() {
      if (!container || firstThree.length !== 3) return;

      const gap =
        Number.parseFloat(getComputedStyle(container).rowGap) || 0;

      const height =
        firstThree.reduce(
          (total, card) => total + card.getBoundingClientRect().height,
          0
        ) + gap * 2;

      setMentorResultsMaxHeight(Math.ceil(height));
    }

    measure();

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;

    firstThree.forEach((card) => observer?.observe(card));
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [mentorSearchProfiles, mentorRatingsById]);

  const participantMentorships = mentorships.filter(
    (mentorship) =>
      mentorship.mentor_id === currentUserId ||
      mentorship.mentee_id === currentUserId
  );

  const activeMentorships = participantMentorships.filter(
    (mentorship) =>
      [
        "active",
        "ending",
        "extension_pending",
        "paused",
        "completion_requested",
      ].includes(mentorship.status)
  );

  const historicalMentorships = participantMentorships.filter(
    (mentorship) =>
      [
        "completed",
        "cancelled",
        "ended_early",
      ].includes(mentorship.status)
  );

  // Paid orders without an existing mentorship cycle still need checkout/review visibility.
  // Once a cycle is created, render it only once using the normal mentorship card.
  const standalonePaidOrders = paymentOrders.filter(
    (order) => !participantMentorships.some(
      (mentorship) =>
        mentorship.id === order.mentorship_id ||
        mentorship.request_id === order.request_id
    )
  );

  const openPaidOrders = standalonePaidOrders.filter(
    (order) => ["awaiting_payment", "review_required", "paid"].includes(order.status)
  );
  const historicalPaidOrders = standalonePaidOrders.filter(
    (order) => !["awaiting_payment", "review_required", "paid"].includes(order.status)
  );

  type CycleListItem =
    | { kind: "mentorship"; mentorship: Mentorship; date: string }
    | { kind: "payment"; order: PaymentOrder; date: string };

  const activeCycleItems: CycleListItem[] = [
    ...activeMentorships.map((mentorship) => ({
      kind: "mentorship" as const, mentorship, date: mentorship.created_at
    })),
    ...openPaidOrders.map((order) => ({
      kind: "payment" as const, order, date: order.created_at
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const historicalCycleItems: CycleListItem[] = [
    ...historicalMentorships.map((mentorship) => ({
      kind: "mentorship" as const, mentorship, date: mentorship.created_at
    })),
    ...historicalPaidOrders.map((order) => ({
      kind: "payment" as const, order, date: order.created_at
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const incomingMentorshipRequests =
    mentorshipRequests.filter(
      (request) =>
        request.mentor_id === currentUserId &&
        request.status === "pending"
    );

  const outgoingMentorshipRequests =
    mentorshipRequests.filter(
      (request) =>
        request.mentee_id === currentUserId &&
        (
          request.status === "pending" ||
          request.status === "change_proposed"
        )
    );

  const focusedCycle = notificationRequestId ? participantMentorships.find((item) => item.request_id === notificationRequestId) : undefined;
  const focusedOrder = notificationRequestId ? standalonePaidOrders.find((item) => item.request_id === notificationRequestId) : undefined;
  const focusedRequest = notificationRequestId ? mentorshipRequests.find((item) => item.id === notificationRequestId && (item.mentor_id === currentUserId || item.mentee_id === currentUserId)) : undefined;
  const focusedRequestVisible = Boolean(focusedRequest && (incomingMentorshipRequests.some((item) => item.id === focusedRequest.id) || outgoingMentorshipRequests.some((item) => item.id === focusedRequest.id)));
  const focusedOrderHistorical = Boolean(focusedOrder && historicalPaidOrders.some((item) => item.id === focusedOrder.id));

  useEffect(() => {
    if (view !== "mentorship" || isLoading || !notificationRequestId) return;
    if (focusedCycle) {
      router.replace(`/mentorships/${encodeURIComponent(focusedCycle.id)}`);
      return;
    }
    if (focusedOrderHistorical && !isMentorshipHistoryOpen) {
      setIsMentorshipHistoryOpen(true);
      return;
    }
    const target = focusedOrder ? `mentorship-order-${focusedOrder.id}` : `mentorship-request-${notificationRequestId}`;
    if (notificationScrolledRef.current === target) return;
    const frame = window.requestAnimationFrame(() => {
      const element = document.getElementById(target);
      if (element) {
        element.scrollIntoView({ block: "center" });
        notificationScrolledRef.current = target;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [view, isLoading, notificationRequestId, focusedCycle, focusedOrder, focusedRequest, focusedOrderHistorical, isMentorshipHistoryOpen, router]);

  const incomingRequests = connections.filter(
    (connection) => connection.recipient_id === currentUserId && connection.status === "pending"
  );

  const outgoingRequests = connections.filter(
    (connection) => connection.requester_id === currentUserId && connection.status === "pending"
  );

  const acceptedConnections = connections.filter(
    (connection) =>
      connection.status === "accepted" &&
      (connection.requester_id === currentUserId ||
        connection.recipient_id === currentUserId)
  );

  // Discovery on Connections only shows people eligible for a new request.
  // Keep Mentorship discovery unchanged: connected mentors remain discoverable there.
  const visiblePeopleSearchResults = useMemo(() => {
    if (view !== "connections") return peopleSearchResults;
    const excludedIds = new Set(
      connections
        .filter((connection) => connection.status === "pending" || connection.status === "accepted")
        .map((connection) => connection.requester_id === currentUserId
          ? connection.recipient_id : connection.requester_id)
    );
    return peopleSearchResults.filter((profile) =>
      profile.id !== currentUserId && !excludedIds.has(profile.id)
    );
  }, [view, peopleSearchResults, connections, currentUserId]);

  const visibleAcceptedConnections = useMemo(() => {
    const normalizedSearch = connectionSearch.trim().toLowerCase();

    return acceptedConnections
      .filter((connection) => {
        const otherProfileId =
          connection.requester_id === currentUserId
            ? connection.recipient_id
            : connection.requester_id;

        const profile = profileById.get(otherProfileId);
        const profileSkills =
          skillsByProfileId.get(otherProfileId) ?? [];

        if (!normalizedSearch) return true;

        return [
          profile?.display_name,
          profile?.username,
          profile?.field,
          ...profileSkills,
        ]
          .filter((value): value is string => Boolean(value))
          .some((value) =>
            value.toLowerCase().includes(normalizedSearch)
          );
      })
      .sort((left, right) => {
        const leftDate = new Date(left.created_at).getTime();
        const rightDate = new Date(right.created_at).getTime();

        return rightDate - leftDate;
      });
  }, [
    acceptedConnections,
    connectionSearch,
    currentUserId,
    profileById,
    skillsByProfileId,
  ]);

  async function loadConnections(userId: string) {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("connections")
      .select("id, requester_id, recipient_id, status, created_at")
      .or(`requester_id.eq.${userId},recipient_id.eq.${userId}`)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Unable to refresh connections:", error);
      return;
    }

    setConnections((data ?? []) as Connection[]);
  }

  async function loadMentorships(userId: string) {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("mentorships")
      .select(
        "id, request_id, mentor_id, mentee_id, mentorship_field, agreed_duration, agreed_frequency, objective, status, start_date, expected_end_date, created_at, updated_at"
      )
      .or(`mentor_id.eq.${userId},mentee_id.eq.${userId}`)
      .order("created_at", { ascending: false });

    if (error) {
      console.error(
        "Unable to refresh mentorships:",
        error
      );
      return;
    }

    setMentorships((data ?? []) as Mentorship[]);
  }

  async function loadMentorshipRequests(userId: string) {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("mentorship_requests")
      .select(
        "id, mentee_id, mentor_id, mentorship_field, objective, motivation, requested_duration, requested_frequency, proposed_duration, proposed_frequency, proposal_message, status, requested_payment_mode, requested_price_amount_minor, requested_currency, proposed_payment_mode, proposed_price_amount_minor, proposed_currency, payment_due_at, requested_at, expires_at"
      )
      .or(`mentee_id.eq.${userId},mentor_id.eq.${userId}`)
      .order("requested_at", { ascending: false });

    if (error) {
      console.error(
        "Unable to refresh mentorship requests:",
        error
      );
      return;
    }

    setMentorshipRequests(
      (data ?? []) as MentorshipRequest[]
    );
  }

  async function loadPaymentOrders(userId: string) {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("mentorship_payment_orders")
      .select(
        "id, request_id, mentorship_id, mentor_id, mentee_id, currency, gross_amount_minor, status, payment_expires_at, paid_at, agreed_duration, agreed_frequency, mentorship_field, payment_review_reason, created_at"
      )
      .or(`mentee_id.eq.${userId},mentor_id.eq.${userId}`)
      .order("created_at", { ascending: false });

    if (error) {
      console.error(
        "Unable to refresh mentorship payment orders:",
        error
      );
      return;
    }

    setPaymentOrders((data ?? []) as PaymentOrder[]);
  }

  async function loadData() {
    setMessage(null);

    if (!isSupabaseConfigured()) {
      setMessage("Supabase is not configured yet. Connection workflow will work once environment variables are set.");
      setIsLoading(false);
      return;
    }

    try {
      const supabase = getSupabaseBrowserClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const userId = sessionData.session?.user.id;

      if (!userId) {
        setMessage("Please log in before managing connections.");
        setIsLoading(false);
        return;
      }

      setCurrentUserId(userId);
      const { data: paidPilot } = await supabase.rpc("can_use_paid_mentorship_pilot");
      setPaidPilotEnabled(paidPilot === true);

      if (
        !(view === "mentorship" && new URLSearchParams(window.location.search).has("request")) &&
        cachedConnectionPage?.userId === userId &&
        Date.now() - cachedConnectionPage.timestamp < CONNECTION_CACHE_TTL_MS
      ) {
        // Show known data immediately while revalidating; no network wait on
        // returning from Messages or switching to Mentors.
        setProfiles(cachedConnectionPage.profiles);
        setConnections(cachedConnectionPage.connections);
        setMentorshipRequests(cachedConnectionPage.mentorshipRequests);
        setMentorships(cachedConnectionPage.mentorships);
        setPaymentOrders(cachedConnectionPage.paymentOrders);
        setSkills(cachedConnectionPage.skills);
        setIsLoading(false);
      }

      const [
        { data: connectionsData, error: connectionsError },
        {
          data: mentorshipRequestData,
          error: mentorshipRequestError,
        },
        {
          data: mentorshipData,
          error: mentorshipError,
        },
        {
          data: paymentOrderData,
          error: paymentOrderError,
        },
      ] = await Promise.all([
        supabase
          .from("connections")
          .select(
            "id, requester_id, recipient_id, status, created_at"
          )
          .or(
            `requester_id.eq.${userId},recipient_id.eq.${userId}`
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("mentorship_requests")
          .select(
            "id, mentee_id, mentor_id, mentorship_field, objective, motivation, requested_duration, requested_frequency, proposed_duration, proposed_frequency, proposal_message, status, requested_payment_mode, requested_price_amount_minor, requested_currency, proposed_payment_mode, proposed_price_amount_minor, proposed_currency, payment_due_at, requested_at, expires_at"
          )
          .or(
            `mentee_id.eq.${userId},mentor_id.eq.${userId}`
          )
          .order("requested_at", {
            ascending: false,
          }),
        supabase
          .from("mentorships")
          .select(
            "id, request_id, mentor_id, mentee_id, mentorship_field, agreed_duration, agreed_frequency, objective, status, start_date, expected_end_date, created_at, updated_at"
          )
          .or(
            `mentor_id.eq.${userId},mentee_id.eq.${userId}`
          )
          .order("created_at", {
            ascending: false,
          }),
        supabase
          .from("mentorship_payment_orders")
          .select(
            "id, request_id, mentorship_id, mentor_id, mentee_id, currency, gross_amount_minor, status, payment_expires_at, paid_at, agreed_duration, agreed_frequency, mentorship_field, payment_review_reason, created_at"
          )
          .or(
            `mentor_id.eq.${userId},mentee_id.eq.${userId}`
          )
          .order("created_at", {
            ascending: false,
          }),
      ]);

      if (connectionsError) throw connectionsError;
      if (mentorshipRequestError) {
        throw mentorshipRequestError;
      }
      if (mentorshipError) {
        throw mentorshipError;
      }
      if (paymentOrderError) {
        throw paymentOrderError;
      }

      const connectionRows =
        (connectionsData ?? []) as Connection[];
      const mentorshipRequestRows =
        (mentorshipRequestData ?? []) as MentorshipRequest[];
      const mentorshipRows =
        (mentorshipData ?? []) as Mentorship[];
      const paymentOrderRows =
        (paymentOrderData ?? []) as PaymentOrder[];

      const relatedProfileIds =
        new Set<string>([userId]);

      connectionRows.forEach((connection) => {
        relatedProfileIds.add(connection.requester_id);
        relatedProfileIds.add(connection.recipient_id);
      });

      mentorshipRequestRows.forEach((request) => {
        relatedProfileIds.add(request.mentee_id);
        relatedProfileIds.add(request.mentor_id);
      });

      mentorshipRows.forEach((mentorship) => {
        relatedProfileIds.add(mentorship.mentor_id);
        relatedProfileIds.add(mentorship.mentee_id);
      });

      paymentOrderRows.forEach((order) => {
        relatedProfileIds.add(order.mentor_id);
        relatedProfileIds.add(order.mentee_id);
      });

      const acceptedProfileIds = Array.from(new Set(
        connectionRows
          .filter((connection) => connection.status === "accepted")
          .map((connection) =>
            connection.requester_id === userId
              ? connection.recipient_id
              : connection.requester_id
          )
      ));

      // Both lists depend on the first batch, but not on each other.
      // Fetch profiles and published connection skills concurrently rather
      // than serialising them over two network round trips.
      const [relatedProfilesResult, relatedSkillsResult] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, display_name, username, role_type, field, bio, mentor_available, avatar_url")
          .in("id", Array.from(relatedProfileIds))
          .is("deleted_at", null)
          .order("display_name", { ascending: true }),
        acceptedProfileIds.length
          ? supabase
            .from("skills")
            .select("profile_id, name")
            .in("profile_id", acceptedProfileIds)
            .eq("is_published", true)
            .is("deleted_at", null)
          : Promise.resolve({ data: [] as Skill[], error: null }),
      ]);

      if (relatedProfilesResult.error) throw relatedProfilesResult.error;
      if (relatedSkillsResult.error) throw relatedSkillsResult.error;

      let profilesData = (relatedProfilesResult.data ?? []) as Profile[];
      const skillsData = (relatedSkillsResult.data ?? []) as Skill[];

      // Preserve the restricted identity fallback for private contacts.
      // The RPC provides only discovery-permitted fields, not private data.
      const visibleIds = new Set(profilesData.map((profile) => profile.id));
      const missingIds = Array.from(relatedProfileIds)
        .filter((id) => !visibleIds.has(id));
      if (missingIds.length > 0) {
        const chunks: string[][] = [];
        for (let i = 0; i < missingIds.length; i += 100) {
          chunks.push(missingIds.slice(i, i + 100));
        }
        const batches = await Promise.all(chunks.map(async (ids) => {
          const { data, error } = await supabase.rpc(
            "get_discoverable_member_cards", { target_ids: ids }
          );
          if (error) throw error;
          return (data ?? []) as Profile[];
        }));
        profilesData = [...profilesData, ...batches.flat()];
      }

      cachedConnectionPage = {
        userId,
        timestamp: Date.now(),
        profiles: profilesData,
        connections: connectionRows,
        mentorshipRequests: mentorshipRequestRows,
        mentorships: mentorshipRows,
        paymentOrders: paymentOrderRows,
        skills: skillsData,
      };

      setProfiles(profilesData);
      setConnections(connectionRows);
      setMentorshipRequests(
        mentorshipRequestRows
      );
      setMentorships(mentorshipRows);
      setPaymentOrders(paymentOrderRows);
      setSkills(skillsData);
    } catch (error) {
      setMessage(safeErrorMessage(error, "Unable to load connection data."));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!currentUserId || !isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const channel = supabase
      .channel(`connections-live:${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "connections",
        },
        () => {
          void loadData();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorship_requests",
        },
        () => {
          void loadData();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorships",
        },
        () => {
          void loadData();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorship_payment_orders",
        },
        () => {
          void loadData();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  useEffect(() => {
    if (
      !currentUserId ||
      !isSupabaseConfigured() ||
      typeof window === "undefined"
    ) {
      return;
    }

    const params = new URLSearchParams(
      window.location.search
    );

    if (params.get("payment") !== "return") {
      return;
    }

    const orderId = params.get("order");

    if (
      !orderId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        orderId
      )
    ) {
      const invalidReferenceTimer =
        window.setTimeout(() => {
          setMessage(
            "Unable to confirm payment because the payment reference is invalid."
          );
        }, 0);

      return () => {
        window.clearTimeout(invalidReferenceTimer);
      };
    }

    let cancelled = false;
    let attempts = 0;
    let timer: number | undefined;

    async function checkPaymentState() {
      attempts += 1;

      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase
        .from("mentorship_payment_orders")
        .select(
          "id, request_id, mentorship_id, mentor_id, mentee_id, currency, gross_amount_minor, status, payment_expires_at, paid_at, agreed_duration, agreed_frequency, mentorship_field, payment_review_reason, created_at"
        )
        .eq("id", orderId)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        setMessage(
          "Payment was submitted, but FieldsConnect could not confirm it yet. Please refresh shortly."
        );
        return;
      }

      if (!data) {
        setMessage(
          "This payment order is not available to your account."
        );
        return;
      }

      const order = data as PaymentOrder;

      setPaymentOrders((current) => [
        order,
        ...current.filter(
          (item) => item.id !== order.id
        ),
      ]);

      if (order.status === "paid") {
        await loadData();

        if (cancelled) return;

        setMessage(
          "Payment confirmed. Your mentorship is now active."
        );
        window.history.replaceState(
          {},
          "",
          "/mentorships"
        );
        return;
      }

      if (order.status === "review_required") {
        setMessage(
          "Payment was received, but this mentorship needs payment review before activation."
        );
        window.history.replaceState(
          {},
          "",
          "/mentorships"
        );
        return;
      }

      if (
        ["expired", "failed", "cancelled", "refunded"].includes(
          order.status
        )
      ) {
        setMessage(
          `Payment status: ${order.status.replaceAll("_", " ")}.`
        );
        window.history.replaceState(
          {},
          "",
          "/mentorships"
        );
        return;
      }

      if (attempts >= 15) {
        setMessage(
          "Payment has been submitted and confirmation is still processing. Refresh this page shortly."
        );
        return;
      }

      timer = window.setTimeout(
        () => void checkPaymentState(),
        2000
      );
    }

    timer = window.setTimeout(() => {
      setMessage("Confirming payment...");
      void checkPaymentState();
    }, 0);

    return () => {
      cancelled = true;

      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [currentUserId]);

  async function respondToMentorshipRequest(
    requestId: string,
    action: "accept" | "decline" | "counterpropose"
  ) {
    if (!isSupabaseConfigured()) return;

    const normalizedCounterproposalMessage =
      counterproposalMessage.trim();

    if (
      action === "counterpropose" &&
      normalizedCounterproposalMessage.length === 0
    ) {
      setMessage("Add a short message explaining the proposed changes.");
      return;
    }

    const targetRequest =
      mentorshipRequests.find(
        (request) => request.id === requestId
      ) ?? null;

    const effectivePaymentMode =
      targetRequest?.status === "change_proposed" &&
      targetRequest.proposed_payment_mode
        ? targetRequest.proposed_payment_mode
        : targetRequest?.requested_payment_mode;

    if (action === "accept" && effectivePaymentMode === "paid" && !PUBLIC_PAID_MENTORSHIPS_ENABLED) {
      setMessage("Paid mentorship is temporarily unavailable. You can decline this request or continue with free mentorship.");
      return;
    }

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "respond_to_mentorship_request",
        {
          target_request_id: requestId,
          response_action: action,
          counterproposal_duration:
            action === "counterpropose"
              ? counterproposalDuration
              : null,
          counterproposal_frequency:
            action === "counterpropose"
              ? counterproposalFrequency
              : null,
          response_message:
            action === "counterpropose"
              ? normalizedCounterproposalMessage
              : null,
        }
      );

      if (error) throw error;

      setMessage(
        action === "accept"
          ? effectivePaymentMode === "paid"
            ? "Mentorship terms accepted. Awaiting mentee payment before activation."
            : "Mentorship request accepted."
          : action === "decline"
            ? "Mentorship request declined."
            : "Mentorship counterproposal sent."
      );

      if (action === "counterpropose") {
        setCounterproposalRequestId(null);
        setCounterproposalDuration("6_months");
        setCounterproposalFrequency("monthly");
        setCounterproposalMessage("");
      }

      if (currentUserId) {
        await Promise.all([
          loadMentorshipRequests(currentUserId),
          loadMentorships(currentUserId),
          loadPaymentOrders(currentUserId),
        ]);
      }
    } catch (error) {
      setMessage(
        getActionErrorMessage(
          error,
          `${action} mentorship request`
        )
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function startMentorshipPayment(
    order: PaymentOrder
  ) {
    if (!PUBLIC_PAID_MENTORSHIPS_ENABLED || !isSupabaseConfigured() || !paymentTermsAccepted[order.id]) return;

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const { data, error } =
        await supabase.functions.invoke(
          "initialize-mentorship-payment",
          {
            body: {
              orderId: order.id,
              termsAccepted: true,
              termsVersion: LIVE_PILOT_TERMS_VERSION,
            },
          }
        );

      if (error) throw error;

      const result =
        (data ?? {}) as PaymentInitializationResponse;

      if (result.state === "paid") {
        await loadData();
        setMessage(
          "Payment is already confirmed. Your mentorship is active."
        );
        return;
      }

      if (
        typeof result.authorizationUrl !== "string" ||
        !result.authorizationUrl.startsWith(
          "https://checkout.paystack.com/"
        )
      ) {
        throw new Error(
          result.error ??
            "FieldsConnect could not open the secure payment checkout."
        );
      }

      window.location.assign(
        result.authorizationUrl
      );
    } catch (error) {
      setMessage(
        getActionErrorMessage(
          error,
          "start mentorship payment"
        )
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function sendRequest(profileId: string) {
    if (!currentUserId || !isSupabaseConfigured()) return;

    // Avoid duplicate invitations when an existing relationship is still active.
    if (connections.some(
      (connection) =>
        (connection.status === "pending" || connection.status === "accepted") &&
        ((connection.requester_id === currentUserId && connection.recipient_id === profileId) ||
          (connection.recipient_id === currentUserId && connection.requester_id === profileId))
    )) {
      return;
    }

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const existingConnection = connections.find(
        (connection) =>
          (connection.requester_id === currentUserId && connection.recipient_id === profileId) ||
          (connection.requester_id === profileId && connection.recipient_id === currentUserId)
      );

      let connectionId: string;

      if (
        existingConnection &&
        (existingConnection.status === "cancelled" || existingConnection.status === "declined")
      ) {
        const { data: connection, error } = await supabase
          .from("connections")
          .update({
            requester_id: currentUserId,
            recipient_id: profileId,
            status: "pending",
            responded_at: null,
            created_at: new Date().toISOString(),
          })
          .eq("id", existingConnection.id)
          .select("id")
          .single();

        if (error) throw error;
        connectionId = connection.id;
      } else {
        const { data: connection, error } = await supabase
          .from("connections")
          .insert({
            requester_id: currentUserId,
            recipient_id: profileId,
            status: "pending",
          })
          .select("id")
          .single();

        if (error) throw error;
        connectionId = connection.id;
      }

      const actor = profileById.get(currentUserId);

      const { error: notificationError } = await supabase.from("notifications").insert({
        recipient_id: profileId,
        actor_id: currentUserId,
        notification_type: "connection_request",
        entity_type: "connection",
        entity_id: connectionId,
        title: "New connection request",
        body: `${actor?.display_name ?? "Someone"} sent you a connection request.`,
      });

      if (notificationError) {
        console.error("Unable to create connection request notification:", notificationError);
      }

      setMessage("Connection request sent.");
      // Keep the searched profile visible: its action changes to "Request pending".
      setConnections((currentConnections) => {
        const nextConnection: Connection = {
          id: connectionId,
          requester_id: currentUserId,
          recipient_id: profileId,
          status: "pending",
          created_at: new Date().toISOString(),
        };
        return [
          nextConnection,
          ...currentConnections.filter((connection) => connection.id !== connectionId),
        ];
      });
      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "send connection request"));
    } finally {
      setIsWorking(false);
    }
  }

  async function updateRequest(connectionId: string, status: "accepted" | "declined") {
    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();
      const connection = connections.find((item) => item.id === connectionId);

      const { error } = await supabase
        .from("connections")
        .update({
          status,
          responded_at: new Date().toISOString(),
        })
        .eq("id", connectionId);

      if (error) throw error;

      if (status === "accepted" && connection && currentUserId) {
        const actor = profileById.get(currentUserId);

        const { error: notificationError } = await supabase.from("notifications").insert({
          recipient_id: connection.requester_id,
          actor_id: currentUserId,
          notification_type: "connection_accepted",
          entity_type: "connection",
          entity_id: connection.id,
          title: "Connection request accepted",
          body: `${actor?.display_name ?? "Someone"} accepted your connection request.`,
        });

        if (notificationError) {
          console.error("Unable to create connection accepted notification:", notificationError);
        }
      }

      setMessage(status === "accepted" ? "Connection accepted." : "Connection declined.");
      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "update connection request"));
    } finally {
      setIsWorking(false);
    }
  }

  async function disconnectConnection(connectionId: string) {
    const confirmed = window.confirm(
      "Disconnect from this person? Your previous conversation history will be preserved."
    );

    if (!confirmed || !isSupabaseConfigured()) return;

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const { error } = await supabase
        .from("connections")
        .update({
          status: "cancelled",
          responded_at: new Date().toISOString(),
        })
        .eq("id", connectionId);

      if (error) throw error;

      setMessage("Connection removed.");
      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "remove connection"));
    } finally {
      setIsWorking(false);
    }
  }

  function getOtherProfile(connection: Connection) {
    const otherId = connection.requester_id === currentUserId ? connection.recipient_id : connection.requester_id;
    return profileById.get(otherId);
  }

  function renderMentorshipCard(
    mentorship: Mentorship
  ) {
    const isMentor =
      mentorship.mentor_id === currentUserId;

    const otherProfileId = isMentor
      ? mentorship.mentee_id
      : mentorship.mentor_id;

    const otherProfile =
      profileById.get(otherProfileId);

    const isHistorical =
      mentorship.status === "completed" ||
      mentorship.status === "cancelled" ||
      mentorship.status === "ended_early";

    const mentorshipRequest = mentorshipRequests.find(
      (request) => request.id === mentorship.request_id
    );
    const isPaidMentorship =
      paymentOrders.some(
        (order) => order.mentorship_id === mentorship.id ||
          order.request_id === mentorship.request_id
      ) ||
      (mentorshipRequest?.proposed_payment_mode ??
        mentorshipRequest?.requested_payment_mode) === "paid";

    return (
      <article
        key={mentorship.id}
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:gap-4 sm:p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <ProfileAvatar
              avatarPath={otherProfile?.avatar_url}
              displayName={otherProfile?.display_name}
              size={40}
            />

            <div className="min-w-0">
              <Link
                className="font-semibold hover:underline"
                href={`/profile/${otherProfileId}`}
              >
                {otherProfile?.display_name ??
                  "Unknown profile"}
              </Link>

              <p className="mt-1 text-sm text-gray-600">
                {mentorship.mentorship_field}
              </p>

              {!isHistorical && (
                <p className="mt-1 text-xs font-medium text-gray-500">
                  You are the{" "}
                  {isMentor ? "mentor" : "mentee"}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {isPaidMentorship && (
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 sm:text-xs">
                Paid mentorship
              </span>
            )}
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium capitalize sm:px-3 sm:text-xs ${mentorshipStatusTone(mentorship.status)}`}>
              {mentorship.status.replaceAll("_", " ")}
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 px-3 py-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 sm:text-sm sm:normal-case sm:tracking-normal sm:text-gray-950">
            Objective
          </h3>

          <p className="mt-1 whitespace-pre-wrap text-sm leading-snug text-gray-700">
            {mentorship.objective}
          </p>
        </div>

        {!isHistorical && (
          <div className="grid grid-cols-2 gap-2 text-xs sm:flex sm:flex-wrap">
            <span className="min-w-0 rounded-lg bg-slate-100 px-2.5 py-2 text-center text-slate-700 sm:rounded-full sm:px-3 sm:py-1">
              {formatMentorshipDuration(
                mentorship.agreed_duration
              )}
            </span>

            <span className="min-w-0 rounded-lg bg-slate-100 px-2.5 py-2 text-center text-slate-700 sm:rounded-full sm:px-3 sm:py-1">
              {formatMentorshipFrequency(
                mentorship.agreed_frequency
              )}
            </span>

            <span className="min-w-0 rounded-lg bg-slate-100 px-2.5 py-2 text-center text-slate-700 sm:rounded-full sm:px-3 sm:py-1">
              Started{" "}
              {formatMentorshipDate(
                mentorship.start_date
              )}
            </span>

            <span className="min-w-0 rounded-lg bg-slate-100 px-2.5 py-2 text-center text-slate-700 sm:rounded-full sm:px-3 sm:py-1">
              {mentorship.expected_end_date
                ? `Expected end ${formatMentorshipDate(
                    mentorship.expected_end_date
                  )}`
                : "Ongoing"}
            </span>
          </div>
        )}

        <Link
          className="inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 sm:w-fit"
          href={`/mentorships/${mentorship.id}`}
        >
          {isHistorical
            ? "View mentorship"
            : "Open mentorship"}
        </Link>
      </article>
    );
  }

  function renderPaidOrderCard(order: PaymentOrder) {
                const isMentee =
                  order.mentee_id === currentUserId;
                const otherProfileId = isMentee
                  ? order.mentor_id
                  : order.mentee_id;
                const otherProfile =
                  profileById.get(otherProfileId);

                return (
                  <article
                    key={`payment-${order.id}`}
                    id={`mentorship-order-${order.id}`}
                    className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <ProfileAvatar
                          avatarPath={otherProfile?.avatar_url}
                          displayName={otherProfile?.display_name}
                          size={40}
                        />

                        <div className="min-w-0">
                          <Link
                            className="font-semibold hover:underline"
                            href={`/profile/${otherProfileId}`}
                          >
                            {otherProfile?.display_name ??
                              "Unknown profile"}
                          </Link>

                          <p className="mt-1 text-sm text-gray-600">
                            {order.mentorship_field}
                          </p>

                          <p className="mt-1 text-xs text-gray-500">
                            {isMentee
                              ? "You are the mentee"
                              : "You are the mentor"}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 sm:text-xs">
                          Paid mentorship
                        </span>
                      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium capitalize ${mentorshipStatusTone(order.status)}`}>
                        {order.status.replaceAll(
                          "_",
                          " "
                        )}
                      </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700 font-semibold">
                        {formatPaymentAmount(
                          order.gross_amount_minor,
                          order.currency
                        )}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                        {formatMentorshipDuration(
                          order.agreed_duration
                        )}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                        {formatMentorshipFrequency(
                          order.agreed_frequency
                        )}
                      </span>
                    </div>

                    {order.status ===
                      "awaiting_payment" && (
                      <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm text-gray-700">
                        <p>
                          Payment is required before this mentorship becomes active.
                        </p>
                        <p className="mt-1 text-xs text-gray-500">
                          Payment window ends{" "}
                          {new Intl.DateTimeFormat(
                            undefined,
                            {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }
                          ).format(
                            new Date(
                              order.payment_expires_at
                            )
                          )}
                          .
                        </p>
                      </div>
                    )}

                    {order.status ===
                      "review_required" && (
                      <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                        Payment was received but requires
                        review before mentorship activation.
                      </p>
                    )}

                    {order.status === "paid" &&
                      order.mentorship_id && (
                        <Link
                          className="w-fit rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800"
                          href={`/mentorships/${order.mentorship_id}`}
                        >
                          Open mentorship
                        </Link>
                      )}

                    {PUBLIC_PAID_MENTORSHIPS_ENABLED &&
                      order.status ===
                      "awaiting_payment" &&
                      isMentee && (
                        <div className="flex flex-col gap-3">
                          <label className="flex items-start gap-2 text-sm">
                            <input className="mt-1 shrink-0" type="checkbox" checked={paymentTermsAccepted[order.id] === true} onChange={(event) => setPaymentTermsAccepted((previous) => ({...previous, [order.id]: event.target.checked}))} />
                            <span>I agree to the <Link className="underline" href="/payment-terms" target="_blank" rel="noopener noreferrer">FieldsConnect Payment Terms and Conditions</Link> and the agreed mentorship terms.</span>
                          </label>
                        <button
                          className="w-fit rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
                          disabled={isWorking || !paymentTermsAccepted[order.id]}
                          onClick={() =>
                            void startMentorshipPayment(
                              order
                            )
                          }
                          type="button"
                        >
                          {isWorking
                            ? "Opening secure checkout..."
                            : `Pay ${formatPaymentAmount(
                                order.gross_amount_minor,
                                order.currency
                              )}`}
                        </button>
                        </div>
                      )}

                    {PUBLIC_PAID_MENTORSHIPS_ENABLED &&
                      order.status ===
                      "awaiting_payment" &&
                      !isMentee && (
                        <p className="text-sm text-gray-600">
                          Waiting for the mentee to complete
                          payment. The mentorship will only
                          activate after verification.
                        </p>
                      )}
                  </article>
                );
  }

  async function searchPeople(
    append: boolean
  ) {
    if (
      !currentUserId ||
      !isSupabaseConfigured() ||
      isSearchingPeople
    ) {
      return;
    }

    const criteria: PeopleSearchCriteria =
      append && peopleSearchCriteria
        ? peopleSearchCriteria
        : {
            term: searchTerm.trim(),
            role: roleFilter,
            mentor: view === "mentorship" ? "mentors" : "all",
          };

    const offset =
      append ? peopleSearchOffset : 0;

    setIsSearchingPeople(true);
    setPeopleSearchError(null);

    if (!append) {
      scrollToMentorResultsRef.current = false;
      setPeopleSearchCriteria(criteria);
      setPeopleSearchResults([]);
      setMentorRatingsById({});
      setPeopleSearchOffset(0);
      setHasMorePeople(false);
      setHasSearchedPeople(true);
    }

    try {
      const supabase =
        getSupabaseBrowserClient();

      const {
        data,
        error,
      } = await supabase.rpc(
        "search_people_discoverable",
        {
          search_term: criteria.term,
          role_filter: criteria.role,
          mentor_filter: criteria.mentor,
          result_limit:
            PEOPLE_SEARCH_PAGE_SIZE + 1,
          result_offset: offset,
        }
      );

      if (error) {
        throw error;
      }

      const returnedProfiles =
        (data ?? []) as Profile[];

      const page =
        returnedProfiles.slice(
          0,
          PEOPLE_SEARCH_PAGE_SIZE
        );

      setHasMorePeople(
        returnedProfiles.length >
          PEOPLE_SEARCH_PAGE_SIZE
      );

      setPeopleSearchOffset(
        offset + page.length
      );

      // Include mentors already connected to the current user.
      // The backend rating RPC still enforces profile visibility.
      const relatedMentorIds = view === "mentorship"
        ? connections
            .filter((connection) =>
              connection.status === "accepted" ||
              connection.status === "pending"
            )
            .map((connection) =>
              connection.requester_id === currentUserId
                ? connection.recipient_id
                : connection.requester_id
            )
            .map((id) => profileById.get(id))
            .filter((profile): profile is Profile =>
              Boolean(profile?.mentor_available && profile.id !== currentUserId)
            )
            .filter((profile) =>
              criteria.role === "all" || profile.role_type === criteria.role
            )
            .filter((profile) => {
              const term = criteria.term.toLocaleLowerCase();
              return !term || [
                profile.display_name,
                profile.username ?? "",
                profile.field ?? "",
                ...(skillsByProfileId.get(profile.id) ?? []),
              ].some((value) => value.toLocaleLowerCase().includes(term));
            })
            .map((profile) => profile.id)
        : [];

      const mentorIds = Array.from(new Set([
        ...page
          .filter((profile) => profile.mentor_available)
          .map((profile) => profile.id),
        ...relatedMentorIds,
      ]));
      if (mentorIds.length > 0) {
        const ratingRows: MentorRatingSummary[] = [];
        let ratingsFailed = false;

        for (let index = 0; index < mentorIds.length; index += 100) {
          const { data, error: ratingError } = await supabase.rpc(
            "get_mentor_rating_summaries",
            { target_mentor_ids: mentorIds.slice(index, index + 100) }
          );

          if (ratingError) {
            console.warn("Unable to load mentor ratings:", ratingError);
            ratingsFailed = true;
            break;
          }

          ratingRows.push(...((data ?? []) as MentorRatingSummary[]));
        }

        if (!ratingsFailed) {
          const nextRatings = Object.fromEntries(
            ratingRows.map((item) => [item.mentor_id, item])
          );
          setMentorRatingsById((current) =>
            append ? { ...current, ...nextRatings } : nextRatings
          );
        }
      }

      setPeopleSearchResults(
        (currentResults) => {
          const combined =
            append
              ? [...currentResults, ...page]
              : page;

          return Array.from(
            new Map(
              combined.map((profile) => [
                profile.id,
                profile,
              ])
            ).values()
          );
        }
      );
      if (!append && view === "mentorship") scrollToMentorResultsRef.current = true;
    } catch (error) {
      setPeopleSearchError(
        getActionErrorMessage(
          error,
          "search people"
        )
      );
    } finally {
      setIsSearchingPeople(false);
    }
  }

  return (
    <section className={`mx-auto flex w-full max-w-5xl flex-col px-4 py-6 sm:px-6 sm:py-8 gap-4 sm:gap-5`}>
      {message && <p className={getMessageAlertClass(message)}>{message}</p>}

      {isLoading ? (
        <p className="text-sm text-gray-600">Loading {view === "mentorship" ? "mentorships" : "connections"}...</p>
      ) : (
        <>
          {view === "mentorship" && (
            <>
              {focusedRequest && !focusedRequestVisible && !focusedCycle && !focusedOrder && (
                <article id={`mentorship-request-${focusedRequest.id}`} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h2 className="font-semibold">{focusedRequest.mentorship_field}</h2>
                  <p className="mt-1 text-sm text-gray-600">Mentorship request · {focusedRequest.status.replace(/_/g, " ")}</p>
                </article>
              )}
              <ConnectionSection title="Find a mentor" mentorshipStyle discovery>
                <form
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  onSubmit={(event) => {
                    event.preventDefault();
                    event.currentTarget.querySelector("input")?.blur();
                    void searchPeople(false);
                  }}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <label className="flex min-w-0 flex-1 flex-col gap-2 text-sm font-medium">
                      <input
                        aria-label="Search available mentors"
                        className="min-h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-normal placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                        onChange={(event) => setSearchTerm(event.target.value)}
                        placeholder="Search by name, field or skill"
                        type="search"
                        value={searchTerm}
                      />
                    </label>
                    <button
                      className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"
                      disabled={isSearchingPeople}
                      type="submit"
                      aria-controls="mentor-search-results"
                      aria-expanded={hasSearchedPeople}
                    >
                      <MentorshipIcon kind="search" />
                      {isSearchingPeople ? "Searching..." : "Find mentors"}
                    </button>
                  </div>
                  {peopleSearchError && (
                    <p className="mt-2 text-sm text-red-700">{peopleSearchError}</p>
                  )}
                </form>

                {currentUserId && (
                  <MentorDiscoveryGallery
                    key={currentUserId}
                    viewerId={currentUserId}
                    connectedIdsKey={connections
                      .filter((connection) => connection.status === "accepted" || connection.status === "pending")
                      .map((connection) => connection.requester_id === currentUserId ? connection.recipient_id : connection.requester_id)
                      .sort().join(",")}
                    paidEnabled={PUBLIC_PAID_MENTORSHIPS_ENABLED}
                    searchActive={hasSearchedPeople}
                  />
                )}

                <div id="mentor-search-results" ref={mentorSearchSectionRef} className="grid gap-3" aria-live="polite" aria-busy={isSearchingPeople}>
                  {!hasSearchedPeople ? null : isSearchingPeople && mentorSearchProfiles.length === 0 ? (
                    <p className="text-sm text-gray-600">Searching mentors...</p>
                  ) : peopleSearchError && mentorSearchProfiles.length === 0 ? null
                  : mentorSearchProfiles.length === 0 ? (
                    <EmptyState text="No mentors match your search." icon="search" />
                  ) : (
                    <>
                      <p className="text-sm text-gray-600">
                        {mentorSearchProfiles.length} {mentorSearchProfiles.length === 1 ? "mentor" : "mentors"} found
                      </p>
                      <div
                        ref={mentorResultsRef}
                        aria-label="Mentor search results list"
                        className={
                          mentorSearchProfiles.length > 3
                            ? "grid gap-3 overflow-y-auto overscroll-auto pr-2"
                            : "grid gap-3"
                        }
                        style={
                          mentorSearchProfiles.length > 3
                            ? { maxHeight: mentorResultsMaxHeight ?? "36rem" }
                            : undefined
                        }
                        tabIndex={mentorSearchProfiles.length > 3 ? 0 : undefined}
                      >
                        {mentorSearchProfiles.map((profile) => (
                        <ConnectionCard
                          key={profile.id}
                          profile={profile}
                          showMentorRating
                          mentorshipStyle
                          mentorRating={mentorRatingsById[profile.id] ?? null}
                        >
                          <Link
                            className="inline-flex min-h-10 items-center rounded-xl bg-black px-3 py-2 text-sm font-medium text-white"
                            href={`/profile/${profile.id}?from=mentorships#mentorship-request`}
                          >
                            Request mentorship
                          </Link>
                        </ConnectionCard>
                        ))}
                      </div>
                      {hasMorePeople && (
                        <button
                          className="min-h-10 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                          disabled={isSearchingPeople}
                          onClick={() => void searchPeople(true)}
                          type="button"
                        >
                          {isSearchingPeople ? "Loading..." : "Load more"}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </ConnectionSection>

          <ConnectionSection title="Incoming mentorship requests" count={incomingMentorshipRequests.length} mentorshipStyle>
            {incomingMentorshipRequests.length === 0 ? (
              <EmptyState text="No incoming mentorship requests yet." icon="inbox" />
            ) : (
              incomingMentorshipRequests.map((request) => {
                const mentee =
                  profileById.get(request.mentee_id);

                return (
                  <article
                    key={request.id}
                    id={`mentorship-request-${request.id}`}
                    className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start gap-3">
                      <ProfileAvatar
                        avatarPath={mentee?.avatar_url}
                        displayName={mentee?.display_name}
                        size={40}
                      />

                      <div className="min-w-0">
                        <Link
                          className="font-semibold hover:underline"
                          href={`/profile/${request.mentee_id}`}
                        >
                          {mentee?.display_name ??
                            "Unknown profile"}
                        </Link>

                        <p className="mt-1 text-sm text-gray-600">
                          {request.mentorship_field}
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-3 text-sm sm:grid-cols-2">
                      <div>
                        <h3 className="font-semibold">
                          Objective
                        </h3>
                        <p className="mt-1 whitespace-pre-wrap text-gray-700">
                          {request.objective}
                        </p>
                      </div>

                      <div>
                        <h3 className="font-semibold">
                          Motivation
                        </h3>
                        <p className="mt-1 whitespace-pre-wrap text-gray-700">
                          {request.motivation}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                        {formatMentorshipDuration(
                          request.requested_duration
                        )}
                      </span>

                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                        {formatMentorshipFrequency(
                          request.requested_frequency
                        )}
                      </span>

                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700 font-semibold">
                        {formatRequestPayment(request)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        className="min-h-10 rounded-xl bg-black px-3 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
                        disabled={isWorking}
                        onClick={() =>
                          respondToMentorshipRequest(
                            request.id,
                            "accept"
                          )
                        }
                        type="button"
                      >
                        Accept
                      </button>

                      <button
                        className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                        disabled={isWorking}
                        onClick={() =>
                          respondToMentorshipRequest(
                            request.id,
                            "decline"
                          )
                        }
                        type="button"
                      >
                        Decline
                      </button>

                      <button
                        className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                        disabled={isWorking}
                        onClick={() => {
                          setCounterproposalRequestId(
                            counterproposalRequestId === request.id
                              ? null
                              : request.id
                          );
                          setCounterproposalDuration(
                            request.requested_duration
                          );
                          setCounterproposalFrequency(
                            request.requested_frequency
                          );
                          setCounterproposalMessage("");
                          setMessage(null);
                        }}
                        type="button"
                      >
                        {counterproposalRequestId === request.id
                          ? "Cancel changes"
                          : "Propose changes"}
                      </button>
                    </div>

                    {counterproposalRequestId === request.id && (
                      <div className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4">
                        <h3 className="font-semibold">
                          Counterproposal
                        </h3>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="flex flex-col gap-2 text-sm font-medium">
                            Duration
                            <select
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                              disabled={isWorking}
                              onChange={(event) =>
                                setCounterproposalDuration(
                                  event.target.value as
                                    | "3_months"
                                    | "6_months"
                                    | "1_year"
                                    | "ongoing"
                                )
                              }
                              value={counterproposalDuration}
                            >
                              <option value="3_months">
                                3 months
                              </option>
                              <option value="6_months">
                                6 months
                              </option>
                              <option value="1_year">
                                1 year
                              </option>
                              <option value="ongoing">
                                Ongoing
                              </option>
                            </select>
                          </label>

                          <label className="flex flex-col gap-2 text-sm font-medium">
                            Frequency
                            <select
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                              disabled={isWorking}
                              onChange={(event) =>
                                setCounterproposalFrequency(
                                  event.target.value as
                                    | "weekly"
                                    | "fortnightly"
                                    | "monthly"
                                    | "flexible"
                                )
                              }
                              value={counterproposalFrequency}
                            >
                              <option value="weekly">
                                Weekly
                              </option>
                              <option value="fortnightly">
                                Fortnightly
                              </option>
                              <option value="monthly">
                                Monthly
                              </option>
                              <option value="flexible">
                                Flexible
                              </option>
                            </select>
                          </label>
                        </div>

                        <label className="flex flex-col gap-2 text-sm font-medium">
                          Message
                          <AutoResizeTextarea
                            className="min-h-24 rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                            disabled={isWorking}
                            maxLength={1000}
                            onChange={(event) =>
                              setCounterproposalMessage(
                                event.target.value
                              )
                            }
                            placeholder="Explain the proposed duration or meeting frequency."
                            value={counterproposalMessage}
                          />
                        </label>

                        <div>
                          <button
                            className="min-h-10 rounded-xl bg-black px-3 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
                            disabled={
                              isWorking ||
                              counterproposalMessage.trim().length === 0
                            }
                            onClick={() =>
                              respondToMentorshipRequest(
                                request.id,
                                "counterpropose"
                              )
                            }
                            type="button"
                          >
                            Send counterproposal
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </ConnectionSection>

          <ConnectionSection title="Outgoing mentorship requests" count={outgoingMentorshipRequests.length} mentorshipStyle>
            {outgoingMentorshipRequests.length === 0 ? (
              <EmptyState text="No outgoing mentorship requests pending." icon="send" />
            ) : (
              outgoingMentorshipRequests.map((request) => {
                const mentor =
                  profileById.get(request.mentor_id);

                return (
                  <article
                    key={request.id}
                    id={`mentorship-request-${request.id}`}
                    className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start gap-3">
                      <ProfileAvatar
                        avatarPath={mentor?.avatar_url}
                        displayName={mentor?.display_name}
                        size={40}
                      />

                      <div>
                        <Link
                          className="font-semibold hover:underline"
                          href={`/profile/${request.mentor_id}`}
                        >
                          {mentor?.display_name ??
                            "Unknown profile"}
                        </Link>

                        <p className="mt-1 text-sm text-gray-600">
                          {request.mentorship_field}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                        {formatMentorshipDuration(
                          request.proposed_duration ??
                            request.requested_duration
                        )}
                      </span>

                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                        {formatMentorshipFrequency(
                          request.proposed_frequency ??
                            request.requested_frequency
                        )}
                      </span>

                      <span className={`rounded-full px-3 py-1 capitalize ${mentorshipStatusTone(request.status)}`}>
                        {request.status.replace("_", " ")}
                      </span>

                      <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700 font-semibold">
                        {formatRequestPayment(request)}
                      </span>
                    </div>

                    {request.proposal_message && (
                      <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Mentor proposal
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">
                          {request.proposal_message}
                        </p>
                      </div>
                    )}

                    {request.status === "change_proposed" && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          className="min-h-10 rounded-xl bg-black px-3 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
                          disabled={isWorking}
                          onClick={() =>
                            respondToMentorshipRequest(
                              request.id,
                              "accept"
                            )
                          }
                          type="button"
                        >
                          Accept proposal
                        </button>

                        <button
                          className="rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                          disabled={isWorking}
                          onClick={() =>
                            respondToMentorshipRequest(
                              request.id,
                              "decline"
                            )
                          }
                          type="button"
                        >
                          Decline proposal
                        </button>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </ConnectionSection>

          <ConnectionSection
            key={focusedOrder && !focusedOrderHistorical ? `notification-${focusedOrder.id}` : "active-cycles"}
            title="Active Mentorship Cycles"
            count={activeCycleItems.length}
            mentorshipStyle
            collapsible
            defaultExpanded={Boolean(focusedOrder && !focusedOrderHistorical)}
          >
            {activeCycleItems.length === 0 ? (
              <EmptyState text="No active or pending mentorship cycles yet." icon="cycle" />
            ) : (
              activeCycleItems.map((item) =>
                item.kind === "mentorship"
                  ? renderMentorshipCard(item.mentorship)
                  : renderPaidOrderCard(item.order)
              )
            )}
          </ConnectionSection>

          <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <button
              aria-expanded={isMentorshipHistoryOpen}
              aria-controls="mentorship-history-list"
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-1 py-1 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              onClick={() =>
                setIsMentorshipHistoryOpen(
                  (current) => !current
                )
              }
              type="button"
            >
              <MentorshipHeading title="Mentorship history" count={historicalCycleItems.length} />

              <svg
                aria-hidden="true"
                className={`h-9 w-9 shrink-0 rounded-full bg-blue-50 p-2 text-blue-700 transition-transform ${
                  isMentorshipHistoryOpen
                    ? "rotate-180"
                    : ""
                }`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path
                  d="m6 9 6 6 6-6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {isMentorshipHistoryOpen && (
              <div id="mentorship-history-list" className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                {historicalCycleItems.length === 0 ? (
                  <EmptyState text="No completed or closed mentorships yet." icon="history" />
                ) : (
                  historicalCycleItems.map((item) =>
                    item.kind === "mentorship"
                      ? renderMentorshipCard(item.mentorship)
                      : renderPaidOrderCard(item.order)
                  )
                )}
              </div>
            )}
          </section>

            </>
          )}
          {view === "connections" && (
            <>
          <ConnectionSection title="Find people" mentorshipStyle discovery>
            <form
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              onSubmit={(event) => {
                event.preventDefault();
                void searchPeople(false);
              }}
            >
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px_auto] md:items-end">
                <label className="flex flex-col gap-2 text-sm font-medium">
                  <input
                    aria-label="Search people"
                    className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    onChange={(event) =>
                      setSearchTerm(
                        event.target.value
                      )
                    }
                    placeholder="Search by name, field, or skill..."
                    type="search"
                    value={searchTerm}
                  />
                </label>

                <label className="flex flex-col gap-2 text-sm font-medium">
                  Role type
                  <select
                    className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    onChange={(event) =>
                      setRoleFilter(
                        event.target.value
                      )
                    }
                    value={roleFilter}
                  >
                    <option value="all">
                      All role types
                    </option>
                    <option value="student">
                      Student
                    </option>
                    <option value="professional">
                      Professional
                    </option>
                    <option value="institution">
                      Institution
                    </option>
                  </select>
                </label>

                <button
                  className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"
                  disabled={isSearchingPeople}
                  type="submit"
                >
                  <MentorshipIcon kind="search" />
                  {isSearchingPeople
                    ? "Searching..."
                    : "Search"}
                </button>
              </div>

              {peopleSearchError && (
                <p className="mt-2 text-sm text-red-700">
                  {peopleSearchError}
                </p>
              )}
            </form>

            {!hasSearchedPeople ? null : visiblePeopleSearchResults.length === 0 ? (
              <EmptyState text="No matching people found." icon="search" />
            ) : (
              <>
                {visiblePeopleSearchResults.map((profile) => {
                  const activeConnection = connections.find(
                    (connection) =>
                      connection.status === "accepted" &&
                      ((connection.requester_id === currentUserId && connection.recipient_id === profile.id) ||
                        (connection.recipient_id === currentUserId && connection.requester_id === profile.id))
                  ) ?? connections.find(
                    (connection) =>
                      connection.status === "pending" &&
                      ((connection.requester_id === currentUserId && connection.recipient_id === profile.id) ||
                        (connection.recipient_id === currentUserId && connection.requester_id === profile.id))
                  );

                  return (
                    <ConnectionCard
                      mentorshipStyle
                      key={profile.id}
                      profile={profile}
                      showMentorRating
                      mentorRating={mentorRatingsById[profile.id] ?? null}
                    >
                      {activeConnection?.status === "accepted" ? (
                        <span className="inline-flex min-h-10 items-center rounded-full bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700">
                          Connected
                        </span>
                      ) : activeConnection?.status === "pending" ? (
                        activeConnection.requester_id === currentUserId ? (
                          <button
                            className="min-h-10 rounded-full bg-blue-100 px-3 py-2 text-sm font-medium text-blue-700"
                            disabled
                            type="button"
                          >
                            Request pending
                          </button>
                        ) : (
                          <a
                            className="inline-flex min-h-10 items-center rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
                            href="#incoming-connection-requests"
                          >
                            Respond to request
                          </a>
                        )
                      ) : (
                        <button
                          className="min-h-10 rounded-xl bg-black px-3 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50"
                          disabled={isWorking}
                          onClick={() => sendRequest(profile.id)}
                          type="button"
                        >
                          Connect
                        </button>
                      )}
                    </ConnectionCard>
                  );
                })}

                {hasMorePeople && (
                  <button
                    className="min-h-10 w-full rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50 disabled:opacity-50 sm:w-fit"
                    disabled={isSearchingPeople}
                    onClick={() =>
                      void searchPeople(true)
                    }
                    type="button"
                  >
                    {isSearchingPeople
                      ? "Loading..."
                      : "Load more"}
                  </button>
                )}
              </>
            )}
          </ConnectionSection>

          <div id="incoming-connection-requests" className="scroll-mt-32">
            <ConnectionSection title="Incoming requests" count={incomingRequests.length} mentorshipStyle>
            {incomingRequests.length === 0 ? (
              <EmptyState text="No incoming requests yet." icon="inbox" />
            ) : (
              incomingRequests.map((connection) => {
                const profile = profileById.get(connection.requester_id);
                return (
                  <ConnectionCard key={connection.id} profile={profile} mentorshipStyle>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="min-h-10 rounded-xl bg-black px-3 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50"
                        disabled={isWorking}
                        onClick={() => updateRequest(connection.id, "accepted")}
                      >
                        Accept
                      </button>
                      <button
                        className="min-h-10 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                        disabled={isWorking}
                        onClick={() => updateRequest(connection.id, "declined")}
                      >
                        Decline
                      </button>
                    </div>
                  </ConnectionCard>
                );
              })
            )}
          </ConnectionSection>
          </div>

          <ConnectionSection title="Outgoing requests" count={outgoingRequests.length} mentorshipStyle>
            {outgoingRequests.length === 0 ? (
              <EmptyState text="No outgoing requests pending." icon="send" />
            ) : (
              <MeasuredCardScroller
                ariaLabel="Outgoing connection requests"
                visibleCards={1.5}
                measureKey={outgoingRequests.map((connection) => connection.id).join("|")}
              >
                {outgoingRequests.map((connection) => (
                  <ConnectionCard
                      mentorshipStyle
                    key={connection.id}
                    profile={profileById.get(connection.recipient_id)}
                    showBio={false}
                    showMentorAvailability={false}
                  >
                    <span className="inline-flex rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-700">Pending</span>
                  </ConnectionCard>
                ))}
              </MeasuredCardScroller>
            )}
          </ConnectionSection>

          <ConnectionSection
            title="Your connections" count={acceptedConnections.length} mentorshipStyle
            headerAction={
              <button
                aria-label={connectionSearchOpen ? "Close connection search" : "Search connections"}
                aria-expanded={connectionSearchOpen}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                onClick={() => {
                  setConnectionSearchOpen((open) => !open);
                  setConnectionSearch("");
                }}
                title="Search connections by name, field or skill"
                type="button"
              >
                <svg aria-hidden="true" fill="none" viewBox="0 0 24 24" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="10.8" cy="10.8" r="6.5" />
                  <path strokeLinecap="round" d="m16 16 5 5" />
                </svg>
              </button>
            }
          >
            {connectionSearchOpen && (
              <div className="mb-3">
                <input
                  aria-label="Search connections by name, field or skill"
                  autoFocus
                  className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  onChange={(event) => setConnectionSearch(event.target.value)}
                  placeholder="Search by name, field or skill..."
                  type="search"
                  value={connectionSearch}
                />
              </div>
            )}
            {acceptedConnections.length === 0 ? (
              <EmptyState text="No connections yet." icon="inbox" />
            ) : (
              <>
                <p className="text-xs text-gray-500">
                  {visibleAcceptedConnections.length}{" "}
                  {visibleAcceptedConnections.length === 1
                    ? "connection"
                    : "connections"}{" "}
                  shown
                </p>

                {visibleAcceptedConnections.length === 0 ? (
                  <EmptyState text="No connections match your search." icon="search" />
                ) : (
                  <MeasuredCardScroller
                    ariaLabel="Your connections"
                    visibleCards={3}
                    measureKey={visibleAcceptedConnections.map((connection) => connection.id).join("|")}
                  >
                    {visibleAcceptedConnections.map((connection) => {
                      const profile = getOtherProfile(connection);
                      const profileSkills = profile
                        ? skillsByProfileId.get(profile.id) ?? []
                        : [];

                      return (
                        <ConnectionCard
                      mentorshipStyle
                          key={connection.id}
                          profile={profile}
                          skills={profileSkills}
                          showBio={false}
                          showMentorAvailability={false}
                        >
                          <div className="flex items-center gap-2">
                            <Link
                              aria-label={`Message ${profile?.display_name ?? "connection"}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-blue-200 text-blue-600 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                              href={`/messages?connection=${encodeURIComponent(connection.id)}`}
                              title="Message"
                            >
                              <svg
                                aria-hidden="true"
                                className="h-5 w-5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth="2"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M8 10h8M8 14h5m-7 6 3.5-3H18a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h.5L6 20Z"
                                />
                              </svg>
                            </Link>

                            <button
                              aria-label={`Disconnect from ${profile?.display_name ?? "connection"}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-red-200 text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 disabled:opacity-50"
                              disabled={isWorking}
                              onClick={() =>
                                disconnectConnection(connection.id)
                              }
                              title="Disconnect"
                              type="button"
                            >
                              <img
                                alt=""
                                aria-hidden="true"
                                className="h-5 w-5 object-contain"
                                src="/icons/disconnect-icon.png"
                              />
                            </button>
                          </div>
                        </ConnectionCard>
                      );
                    })}
                  </MeasuredCardScroller>
                )}
              </>
            )}
          </ConnectionSection>


            </>
          )}
        </>
      )}
    </section>
  );
}

function MeasuredCardScroller({
  ariaLabel,
  visibleCards,
  measureKey,
  children,
}: {
  ariaLabel: string;
  visibleCards: 1.5 | 3;
  measureKey: string;
  children: React.ReactNode;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [visibleHeight, setVisibleHeight] = useState<number | null>(null);
  const canScroll = Children.count(children) > visibleCards;

  useEffect(() => {
    const list = listRef.current;
    if (!list || !canScroll) return;

    function measure() {
      if (!list) return;
      const cards = Array.from(list.children) as HTMLElement[];
      const first = cards[0];
      const last = cards[Math.ceil(visibleCards) - 1];
      if (!first || !last) return;

      // Account for card heights and gaps, including half of the second
      // card for outgoing requests. Preserve natural card heights on mobile.
      const fraction = visibleCards % 1 || 1;
      const nextHeight = Math.ceil(
        last.offsetTop - first.offsetTop + last.offsetHeight * fraction
      );
      setVisibleHeight((previous) => previous === nextHeight ? previous : nextHeight);
    }

    measure();
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(measure)
      : null;
    Array.from(list.children).forEach((card) => observer?.observe(card));
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [canScroll, visibleCards, measureKey]);

  return (
    <div
      ref={listRef}
      aria-label={ariaLabel}
      className={`relative flex min-w-0 flex-col gap-3 ${canScroll
        ? "overflow-y-auto overscroll-y-auto pr-2"
        : ""}`}
      role="region"
      style={canScroll && visibleHeight !== null ? { maxHeight: visibleHeight } : undefined}
      tabIndex={canScroll ? 0 : undefined}
    >
      {children}
    </div>
  );
}

function ConnectionSection({
  title,
  children,
  headerAction,
  collapsible = false,
  defaultExpanded = false,
  mentorshipStyle = false,
  discovery = false,
  count,
}: {
  title: string;
  children: React.ReactNode;
  headerAction?: React.ReactNode;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  mentorshipStyle?: boolean;
  discovery?: boolean;
  count?: number;
}) {
  const [isCollapsed, setIsCollapsed] = useState(collapsible && !defaultExpanded);

  return (
    <section className={mentorshipStyle && !discovery ? "flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4" : "flex flex-col gap-3"}>
      {collapsible ? (
        <h2>
          <button
            type="button"
            className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${mentorshipStyle ? "px-1 py-1 hover:bg-slate-50" : "border bg-white px-4 py-3 hover:bg-gray-50"}`}
            aria-expanded={!isCollapsed}
            aria-controls="active-mentorship-cycles-list"
            onClick={() => setIsCollapsed((current) => !current)}
          >
            {mentorshipStyle ? <MentorshipHeading title={title} count={count} /> : <span className="text-lg font-semibold sm:text-xl">{title}</span>}
            <svg
              aria-hidden="true"
              className={`${mentorshipStyle ? "h-9 w-9 rounded-full bg-blue-50 p-2 text-blue-700" : "h-5 w-5"} shrink-0 transition-transform ${isCollapsed ? "" : "rotate-180"}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </h2>
      ) : mentorshipStyle ? (
        <div className="flex items-center justify-between gap-2"><h2 className={discovery ? "flex min-w-0 flex-col items-start gap-1" : "min-w-0"}><MentorshipHeading title={title} count={count} />{discovery && <span className="h-1 w-9 rounded-full bg-blue-600" aria-hidden="true" />}</h2>{headerAction}</div>
      ) : headerAction ? (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold sm:text-xl">{title}</h2>
          {headerAction}
        </div>
      ) : (
        <h2 className="text-lg font-semibold sm:text-xl">{title}</h2>
      )}
      <div
        id={collapsible ? "active-mentorship-cycles-list" : undefined}
        aria-label={collapsible ? "Active mentorship cycles list" : undefined}
        className={
          collapsible
            ? isCollapsed
              ? "hidden"
              : "max-h-[28rem] space-y-3 overflow-y-auto overscroll-auto pr-1"
            : "grid gap-3"
        }
        tabIndex={collapsible && !isCollapsed ? 0 : undefined}
      >
        {children}
      </div>
    </section>
  );
}

function ConnectionCard({
  profile,
  skills = [],
  showBio = true,
  showMentorAvailability = true,
  showMentorRating = false,
  mentorshipStyle = false,
  mentorRating,
  children,
}: {
  profile?: Profile;
  skills?: string[];
  showBio?: boolean;
  showMentorAvailability?: boolean;
  showMentorRating?: boolean;
  mentorshipStyle?: boolean;
  mentorRating?: MentorRatingSummary | null;
  children: React.ReactNode;
}) {
  const identity = (
    <>
      <ProfileAvatar avatarPath={profile?.avatar_url} displayName={profile?.display_name} size={40} />
      <div>
        <h3 className="text-sm font-semibold leading-snug sm:text-base">
          {profile?.display_name ?? "Unknown profile"}
        </h3>
        <p className="text-xs leading-snug text-gray-600 sm:text-sm">
          {profile?.profile_visibility === "private"
            ? "Private profile"
            : [profile?.role_type, profile?.field].filter(Boolean).join(" - ") || "No field added yet"}
        </p>
        {showBio && profile?.profile_visibility !== "private" && profile?.bio && (
          <p className="mt-2 line-clamp-3 max-w-2xl text-sm leading-snug text-gray-700">
            {profile.bio}
          </p>
        )}

        {profile?.profile_visibility !== "private" && skills.length > 0 && (
          <p className="mt-2 text-xs text-gray-500">
            {skills.slice(0, 4).join(" · ")}
          </p>
        )}

        {showMentorAvailability && profile?.profile_visibility !== "private" && profile?.mentor_available && (
          <p className="mt-2 text-xs font-medium sm:text-sm">
            Available as mentor
          </p>
        )}
      </div>
    </>
  );

  return (
    <article className={`flex min-w-0 flex-col justify-between gap-4 border bg-white p-4 md:flex-row md:items-center ${mentorshipStyle ? "rounded-2xl border-slate-200 shadow-sm" : "rounded-xl"}`}>
      <div className="min-w-0 flex-1">
        {profile && profile.profile_visibility !== "private" ? (
          <Link className="flex min-w-0 gap-3 rounded-lg hover:bg-gray-50" href={`/profile/${profile.id}`}>
            {identity}
          </Link>
        ) : (
          <div className="flex min-w-0 items-start gap-3">{identity}</div>
        )}
        {showMentorRating && profile?.profile_visibility !== "private" && profile?.mentor_available && (
          <div className="ml-[52px] mt-1 text-xs sm:text-sm">
            <MentorRating
              summary={mentorRating}
              mentorId={profile.id}
              mentorName={profile.display_name}
            />
          </div>
        )}
      </div>
      <div>{children}</div>
    </article>
  );
}

function formatPaymentAmount(
  amountMinor: number,
  currency: string
) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}

function formatRequestPayment(
  request: MentorshipRequest
) {
  const useProposed =
    request.status === "change_proposed" &&
    request.proposed_payment_mode !== null;

  const paymentMode = useProposed
    ? request.proposed_payment_mode
    : request.requested_payment_mode;
  const amountMinor = useProposed
    ? request.proposed_price_amount_minor
    : request.requested_price_amount_minor;
  const currency = useProposed
    ? request.proposed_currency
    : request.requested_currency;

  if (
    paymentMode !== "paid" ||
    amountMinor === null ||
    currency === null
  ) {
    return "Free";
  }

  return formatPaymentAmount(
    amountMinor,
    currency
  );
}

function formatMentorshipDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(new Date(`${value}T00:00:00`));
}

function formatMentorshipDuration(
  duration:
    | "3_months"
    | "6_months"
    | "1_year"
    | "ongoing"
) {
  const labels = {
    "3_months": "3 months",
    "6_months": "6 months",
    "1_year": "1 year",
    ongoing: "Full-time / ongoing",
  };

  return labels[duration];
}

function formatMentorshipFrequency(
  frequency:
    | "weekly"
    | "fortnightly"
    | "monthly"
    | "flexible"
) {
  const labels = {
    weekly: "Weekly",
    fortnightly: "Every two weeks",
    monthly: "Monthly",
    flexible: "Flexible",
  };

  return labels[frequency];
}

function MentorshipHeading({ title, count }: { title: string; count?: number }) {
  return <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="text-base font-semibold leading-tight text-slate-900 sm:text-lg">{title}</span>{count !== undefined && <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-blue-700">{count}</span>}</span>;
}

type MentorshipIconKind = "search" | "inbox" | "send" | "cycle" | "history";

function MentorshipIcon({ kind }: { kind: MentorshipIconKind }) {
  return <svg aria-hidden="true" className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {kind === "search" ? <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>
      : kind === "inbox" ? <><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3 7 9 6 9-6"/></>
      : kind === "send" ? <><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></>
      : kind === "cycle" ? <><path d="M20 7a9 9 0 0 0-15-2L2 8m0-5v5h5M4 17a9 9 0 0 0 15 2l3-3m0 5v-5h-5"/></>
      : <><path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7"/><path d="M12 7v5l3 2"/></>}
  </svg>;
}

function mentorshipStatusTone(status: string) {
  if (["active", "paid", "completed", "accepted"].includes(status)) return "bg-emerald-50 text-emerald-700";
  if (status === "pending") return "bg-blue-100 text-blue-700";
  if (["paused", "awaiting_payment", "completion_requested", "review_required", "change_proposed"].includes(status)) return "bg-amber-50 text-amber-800";
  if (["failed", "declined"].includes(status)) return "bg-red-50 text-red-700";
  return "bg-slate-100 text-slate-700";
}

function EmptyState({ text, icon }: { text: string; icon?: MentorshipIconKind }) {
  if (!icon) return <p className="rounded-xl border border-dashed p-4 text-sm text-gray-600">{text}</p>;
  return <div className="flex items-center gap-3 rounded-xl bg-gradient-to-r from-sky-50 via-blue-50 to-slate-50 px-3 py-3 text-sm text-slate-600 sm:px-4"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700"><MentorshipIcon kind={icon}/></span><p className="min-w-0 leading-snug">{text}</p></div>;
}
