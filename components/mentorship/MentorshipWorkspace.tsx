"use client";
import {CycleVideo} from "./CycleVideo";

import { getErrorMessage as safeErrorMessage } from "@/lib/action-errors";
import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import Link from "next/link";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { ReportMenu } from "@/components/moderation/ReportMenu";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/browser";

type Profile = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  field: string | null;
  role_type: string;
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
    | "ending"
    | "extension_pending"
    | "paused"
    | "completion_requested"
    | "completed"
    | "cancelled"
    | "ended_early";
  start_date: string;
  expected_end_date: string | null;
  paused_at: string | null;
  paused_by: string | null;
  pause_reason: string | null;
  resumed_at: string | null;
  completion_requested_by: string | null;
  completion_requested_at: string | null;
  completion_request_note: string | null;
  completion_responded_by: string | null;
  completion_responded_at: string | null;
  completion_response_note: string | null;
  completed_at: string | null;
  ended_early_at: string | null;
  ended_early_by: string | null;
  end_reason: string | null;
};

type MentorshipPaymentSummary = {
  id: string;
  mentorship_id: string;
  currency: string;
  gross_amount_minor: number;
  status: "paid";
  paid_at: string | null;
};

type ReviewPublicationMode = "private" | "anonymous" | "named";

type MentorshipCompletionFeedback = {
  id: string;
  mentorship_id: string;
  author_id: string;
  author_role: "mentor" | "mentee";
  feedback: string;
  mentor_rating: number | null;
  is_public_review: boolean;
  is_public_named_review: boolean;
  submitted_at: string;
};

type MentorshipExtensionRequest = {
  id: string;
  mentorship_id: string;
  requested_by: string;
  requested_duration:
    | "3_months"
    | "6_months"
    | "1_year"
    | "ongoing";
  reason: string;
  status:
    | "pending"
    | "accepted"
    | "declined"
    | "cancelled"
    | "expired";
  responded_by: string | null;
  previous_duration:
    | "3_months"
    | "6_months"
    | "1_year"
    | "ongoing";
  previous_end_date: string | null;
  proposed_end_date: string | null;
  requested_at: string;
  responded_at: string | null;
  expires_at: string;
};

type MentorshipUpdate = {
  id: string;
  mentorship_id: string;
  author_id: string;
  update_type:
    | "progress"
    | "discussion"
    | "reflection"
    | "decision";
  body: string;
  created_at: string;
  updated_at: string;
  edited_at: string | null;
  attachment_path?: string | null;
  attachment_name?: string | null;
};

type MentorshipMilestone = {
  id: string;
  mentorship_id: string;
  created_by: string;
  title: string;
  description: string | null;
  target_date: string | null;
  status:
    | "planned"
    | "in_progress"
    | "completed"
    | "cancelled";
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

type MentorshipActionItem = {
  id: string;
  mentorship_id: string;
  created_by: string;
  assigned_to: string;
  milestone_id: string | null;
  title: string;
  description: string | null;
  due_date: string | null;
  status:
    | "open"
    | "in_progress"
    | "awaiting_review"
    | "revision_requested"
    | "completed"
    | "cancelled";
  completion_summary: string | null;
  completion_submitted_at: string | null;
  completion_rating: number | null;
  completion_review: string | null;
  completion_reviewed_at: string | null;
  completion_reviewed_by: string | null;
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

const PAGE_SIZE = 10;
type MilestoneOption = Pick<MentorshipMilestone, "id" | "title" | "target_date">;
type LinkedCounts = Record<string, { total: number; finished: number }>;
const EMPTY_COUNTS = { milestones: 0, actions: 0, openMilestones: 0, openActions: 0, awaitingReview: 0, updates: 0 };
async function exactCount(query: PromiseLike<{count: number | null; error: unknown}>) {
  const {count, error} = await query;
  if (error) throw error;
  if (count === null) throw new Error("Could not load workboard totals.");
  return count;
}

type MentorshipWorkspaceProps = {
  mentorshipId: string;
  view?: "overview" | "milestones" | "action-points";
  actionFilter?: "all" | "awaiting-review" | "finished";
};

export function MentorshipWorkspace({
  mentorshipId,
  view = "overview",
  actionFilter = "all",
}: MentorshipWorkspaceProps) {
  const [currentUserId, setCurrentUserId] =
    useState<string | null>(null);

  const [mentorship, setMentorship] =
    useState<Mentorship | null>(null);

  const [profiles, setProfiles] =
    useState<Profile[]>([]);

  const [
    paymentSummary,
    setPaymentSummary,
  ] = useState<MentorshipPaymentSummary | null>(
    null
  );

  const [updates, setUpdates] =
    useState<MentorshipUpdate[]>([]);

  const [milestones, setMilestones] =
    useState<MentorshipMilestone[]>([]);

  const [actionItems, setActionItems] =
    useState<MentorshipActionItem[]>([]);
  const [milestoneOptions, setMilestoneOptions] = useState<MilestoneOption[]>([]);
  const [linkedCounts, setLinkedCounts] = useState<LinkedCounts>({});
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [requestedPage, setRequestedPage] = useState(1);
  const [displayPage, setDisplayPage] = useState(1);
  const loadSequence = useRef(0);

  const [
    extensionRequest,
    setExtensionRequest,
  ] = useState<MentorshipExtensionRequest | null>(
    null
  );

  const [
    acceptedExtension,
    setAcceptedExtension,
  ] = useState<MentorshipExtensionRequest | null>(
    null
  );

  const [
    completionFeedback,
    setCompletionFeedback,
  ] = useState<MentorshipCompletionFeedback[]>([]);

  const [
    completionFeedbackText,
    setCompletionFeedbackText,
  ] = useState("");

  const [completionMentorRating, setCompletionMentorRating] = useState<number | null>(null);

  const [
    submittingCompletionFeedback,
    setSubmittingCompletionFeedback,
  ] = useState(false);

  const [isUpdatingReviewPublication, setIsUpdatingReviewPublication] = useState(false);

  const [
    extensionDuration,
    setExtensionDuration,
  ] = useState<
    MentorshipExtensionRequest["requested_duration"]
  >("3_months");

  const [
    extensionReason,
    setExtensionReason,
  ] = useState("");

  const [
    extensionResponseNote,
    setExtensionResponseNote,
  ] = useState("");

  const [
    extensionAction,
    setExtensionAction,
  ] = useState<string | null>(null);

  const [updateType, setUpdateType] =
    useState<MentorshipUpdate["update_type"]>(
      "progress"
    );

  const [updateBody, setUpdateBody] =
    useState("");
  const [updateAttachment, setUpdateAttachment] = useState<File | null>(null);

  const [milestoneTitle, setMilestoneTitle] =
    useState("");

  const [
    milestoneDescription,
    setMilestoneDescription,
  ] = useState("");

  const [
    milestoneTargetDate,
    setMilestoneTargetDate,
  ] = useState("");

  const [actionItemTitle, setActionItemTitle] =
    useState("");

  const [
    actionItemDescription,
    setActionItemDescription,
  ] = useState("");

  const [
    actionItemDueDate,
    setActionItemDueDate,
  ] = useState("");

  const [
    actionItemAssignee,
    setActionItemAssignee,
  ] = useState("");

  const [
    actionItemMilestoneId,
    setActionItemMilestoneId,
  ] = useState("");

  const [message, setMessage] =
    useState<string | null>(null);

  const [pauseReason, setPauseReason] =
    useState("");

  const [
    completionRequestNote,
    setCompletionRequestNote,
  ] = useState("");

  const [
    completionResponseNote,
    setCompletionResponseNote,
  ] = useState("");

  const [earlyEndingReason, setEarlyEndingReason] =
    useState("");

  const [
    lifecycleAction,
    setLifecycleAction,
  ] = useState<string | null>(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [isSubmittingUpdate, setIsSubmittingUpdate] =
    useState(false);

  const [
    isSubmittingMilestone,
    setIsSubmittingMilestone,
  ] = useState(false);

  const [
    updatingMilestoneId,
    setUpdatingMilestoneId,
  ] = useState<string | null>(null);

  const [
    isSubmittingActionItem,
    setIsSubmittingActionItem,
  ] = useState(false);

  const [
    selectedActionItemId,
    setSelectedActionItemId,
  ] = useState<string | null>(null);

  const [
    updatingActionItemId,
    setUpdatingActionItemId,
  ] = useState<string | null>(null);

  const [isPeopleOpen, setIsPeopleOpen] =
    useState(true);

  const [isAgreementOpen, setIsAgreementOpen] =
    useState(false);

  const [isCycleOpen, setIsCycleOpen] =
    useState(false);

  const [isWorkboardOpen, setIsWorkboardOpen] =
    useState(true);

  const [
    isAddActionItemOpen,
    setIsAddActionItemOpen,
  ] = useState(false);

  const profileById = useMemo(
    () =>
      new Map(
        profiles.map((profile) => [
          profile.id,
          profile,
        ])
      ),
    [profiles]
  );

  const mentor = mentorship
    ? profileById.get(mentorship.mentor_id)
    : undefined;

  const mentee = mentorship
    ? profileById.get(mentorship.mentee_id)
    : undefined;

  const participantProfiles = useMemo(
    () => {
      if (!mentorship) {
        return [];
      }

      return [
        profileById.get(mentorship.mentor_id),
        profileById.get(mentorship.mentee_id),
      ].filter(
        (profile): profile is Profile =>
          Boolean(profile)
      );
    },
    [mentorship, profileById]
  );

  const currentUserRole =
    mentorship && currentUserId
      ? mentorship.mentor_id === currentUserId
        ? "mentor"
        : mentorship.mentee_id === currentUserId
          ? "mentee"
          : null
      : null;

  const selectedActionItem =
    selectedActionItemId
      ? actionItems.find(
          (item) =>
            item.id === selectedActionItemId
        ) ?? null
      : null;

  const loadWorkspace = useCallback(
    async (showLoader = false) => {
      const request = ++loadSequence.current;
      if (!isSupabaseConfigured()) {
        setMessage("Supabase is not configured yet.");
        setIsLoading(false);
        return;
      }

      if (showLoader) {
        setIsLoading(true);
      }

      try {
        const supabase =
          getSupabaseBrowserClient();

        const {
          data: sessionData,
          error: sessionError,
        } = await supabase.auth.getSession();

        if (request !== loadSequence.current) return;
        if (sessionError) {
          throw sessionError;
        }

        const userId =
          sessionData.session?.user.id;

        if (!userId) {
          setCurrentUserId(null);
          setMentorship(null);
          setMessage(
            "Please log in before viewing this mentorship."
          );
          return;
        }

        setCurrentUserId(userId);

        const {
          data: mentorshipData,
          error: mentorshipError,
        } = await supabase
          .from("mentorships")
          .select(
            "id, request_id, mentor_id, mentee_id, mentorship_field, agreed_duration, agreed_frequency, objective, status, start_date, expected_end_date, paused_at, paused_by, pause_reason, resumed_at, completion_requested_by, completion_requested_at, completion_request_note, completion_responded_by, completion_responded_at, completion_response_note, completed_at, ended_early_at, ended_early_by, end_reason"
          )
          .eq("id", mentorshipId)
          .maybeSingle();

        if (request !== loadSequence.current) return;
        if (mentorshipError) {
          throw mentorshipError;
        }

        if (!mentorshipData) {
          setMentorship(null);
          setProfiles([]);
          setPaymentSummary(null);
          setUpdates([]);
          setMilestones([]);
          setActionItems([]);
          setMilestoneOptions([]);
          setLinkedCounts({});
          setCounts(EMPTY_COUNTS);
          setExtensionRequest(null);
          setAcceptedExtension(null);
          setMessage(
            "This mentorship is unavailable or you do not have access to it."
          );
          return;
        }

        const loadedMentorship =
          mentorshipData as Mentorship;

        const [
          profileResult,
          totals,
          extensionResult,
          acceptedExtensionResult,
          completionFeedbackResult,
          paymentSummaryResult,
        ] = await Promise.all([
          supabase
            .from("profiles")
            .select(
              "id, display_name, avatar_url, field, role_type"
            )
            .in("id", [
              loadedMentorship.mentor_id,
              loadedMentorship.mentee_id,
            ]),

          Promise.all([
            exactCount(supabase.from("mentorship_milestones").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId)),
            exactCount(supabase.from("mentorship_action_items").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId)),
            exactCount(supabase.from("mentorship_milestones").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId).not("status", "in", "(completed,cancelled)")),
            exactCount(supabase.from("mentorship_action_items").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId).not("status", "in", "(completed,cancelled)")),
            exactCount(supabase.from("mentorship_action_items").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId).eq("status", "awaiting_review")),
            view === "overview" ? exactCount(supabase.from("mentorship_updates").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId)) : Promise.resolve(0),
          ]),

          supabase
            .from("mentorship_extension_requests")
            .select(
              "id, mentorship_id, requested_by, requested_duration, reason, status, responded_by, previous_duration, previous_end_date, proposed_end_date, requested_at, responded_at, expires_at"
            )
            .eq("mentorship_id", mentorshipId)
            .order("requested_at", {
              ascending: false,
            })
            .limit(1)
            .maybeSingle(),

          supabase
            .from("mentorship_extension_requests")
            .select(
              "id, mentorship_id, requested_by, requested_duration, reason, status, responded_by, previous_duration, previous_end_date, proposed_end_date, requested_at, responded_at, expires_at"
            )
            .eq("mentorship_id", mentorshipId)
            .eq("status", "accepted")
            .order("responded_at", {
              ascending: false,
            })
            .limit(1)
            .maybeSingle(),

          supabase
            .from("mentorship_completion_feedback")
            .select(
              "id, mentorship_id, author_id, author_role, feedback, mentor_rating, is_public_review, is_public_named_review, submitted_at"
            )
            .eq("mentorship_id", mentorshipId)
            .order("submitted_at", {
              ascending: true,
            }),

          supabase
            .from("mentorship_payment_orders")
            .select(
              "id, mentorship_id, currency, gross_amount_minor, status, paid_at"
            )
            .eq("mentorship_id", mentorshipId)
            .eq("status", "paid")
            .order("paid_at", {
              ascending: false,
            })
            .limit(1)
            .maybeSingle(),
        ]);

        if (profileResult.error) {
          throw profileResult.error;
        }

        if (extensionResult.error) {
          throw extensionResult.error;
        }

        if (acceptedExtensionResult.error) {
          throw acceptedExtensionResult.error;
        }

        if (completionFeedbackResult.error) {
          throw completionFeedbackResult.error;
        }

        if (paymentSummaryResult.error) {
          throw paymentSummaryResult.error;
        }

        const [milestoneTotal, actionTotal, openMilestones, openActions, awaitingReview, updateTotal] = totals;
        const total = view === "overview" ? updateTotal : view === "milestones" ? milestoneTotal : actionFilter === "awaiting-review" ? awaitingReview : actionFilter === "finished" ? actionTotal - openActions : actionTotal;
        const currentPage = Math.min(requestedPage, Math.max(1, Math.ceil(total / PAGE_SIZE)));
        const start = (currentPage - 1) * PAGE_SIZE;
        const end = start + PAGE_SIZE - 1;
        let pageUpdates: MentorshipUpdate[] = [];
        let pageMilestones: MentorshipMilestone[] = [];
        let pageActions: MentorshipActionItem[] = [];
        let options: MilestoneOption[] = [];
        let linked: LinkedCounts = {};
        if (view === "overview") {
          const result = await supabase.from("mentorship_updates").select("id, mentorship_id, author_id, update_type, body, created_at, updated_at, edited_at, attachment_path, attachment_name").eq("mentorship_id", mentorshipId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(start, end);
          if (result.error) throw result.error;
          pageUpdates = (result.data ?? []) as MentorshipUpdate[];
        } else if (view === "milestones") {
          const result = await supabase.from("mentorship_milestones").select("id, mentorship_id, created_by, title, description, target_date, status, completed_by, completed_at, created_at, updated_at").eq("mentorship_id", mentorshipId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(start, end);
          if (result.error) throw result.error;
          pageMilestones = (result.data ?? []) as MentorshipMilestone[];
          linked = Object.fromEntries(await Promise.all(pageMilestones.map(async (milestone) => {
            const [total, finished] = await Promise.all([
              exactCount(supabase.from("mentorship_action_items").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId).eq("milestone_id", milestone.id)),
              exactCount(supabase.from("mentorship_action_items").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorshipId).eq("milestone_id", milestone.id).in("status", ["completed", "cancelled"])),
            ]);
            return [milestone.id, { total, finished }] as const;
          })));
        } else {
          let query = supabase.from("mentorship_action_items").select("id, mentorship_id, created_by, assigned_to, milestone_id, title, description, due_date, status, completion_summary, completion_submitted_at, completion_rating, completion_review, completion_reviewed_at, completion_reviewed_by, completed_by, completed_at, created_at, updated_at").eq("mentorship_id", mentorshipId);
          if (actionFilter === "awaiting-review") query = query.eq("status", "awaiting_review");
          if (actionFilter === "finished") query = query.in("status", ["completed", "cancelled"]);
          const getOptions = async () => {
            const rows: MilestoneOption[] = [];
            for (let offset = 0; ; offset += 100) {
              const result = await supabase.from("mentorship_milestones").select("id, title, target_date").eq("mentorship_id", mentorshipId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 99);
              if (result.error) throw result.error;
              const batch = (result.data ?? []) as MilestoneOption[];
              rows.push(...batch);
              if (batch.length < 100) return rows;
            }
          };
          const [result, lookup] = await Promise.all([query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(start, end), getOptions()]);
          if (result.error) throw result.error;
          pageActions = (result.data ?? []) as MentorshipActionItem[];
          options = lookup;
        }
        if (request !== loadSequence.current) return;
        setCounts({ milestones: milestoneTotal, actions: actionTotal, openMilestones, openActions, awaitingReview, updates: updateTotal });
        setDisplayPage(currentPage);
        setMilestoneOptions(options);
        setLinkedCounts(linked);
        setMentorship(loadedMentorship);
        setProfiles(
          (profileResult.data ?? []) as Profile[]
        );
        setPaymentSummary(
          paymentSummaryResult.data
            ? paymentSummaryResult.data as MentorshipPaymentSummary
            : null
        );
        setUpdates(pageUpdates);
        setMilestones(pageMilestones);
        setActionItems(pageActions);
        setExtensionRequest(
          extensionResult.data
            ? extensionResult.data as MentorshipExtensionRequest
            : null
        );
        setAcceptedExtension(
          acceptedExtensionResult.data
            ? acceptedExtensionResult.data as MentorshipExtensionRequest
            : null
        );

        setCompletionFeedback(
          (completionFeedbackResult.data ?? []) as MentorshipCompletionFeedback[]
        );

        setMessage(null);
      } catch (error) {
        if (request === loadSequence.current) setMessage(getErrorMessage(error));
      } finally {
        if (request === loadSequence.current) setIsLoading(false);
      }
    },
    [mentorshipId, requestedPage, view, actionFilter]
  );

  useEffect(() => {
    void loadWorkspace(true);
    return () => { loadSequence.current += 1; };
  }, [loadWorkspace]);

  useEffect(() => {
    if (
      !isSupabaseConfigured() ||
      !currentUserId
    ) {
      return;
    }

    const supabase =
      getSupabaseBrowserClient();

    const channel = supabase
      .channel(
        `mentorship-workspace:${mentorshipId}`
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "mentorships",
          filter: `id=eq.${mentorshipId}`,
        },
        () => {
          void loadWorkspace();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorship_updates",
          filter: `mentorship_id=eq.${mentorshipId}`,
        },
        () => {
          void loadWorkspace();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorship_milestones",
          filter: `mentorship_id=eq.${mentorshipId}`,
        },
        () => {
          void loadWorkspace();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorship_action_items",
          filter: `mentorship_id=eq.${mentorshipId}`,
        },
        () => {
          void loadWorkspace();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorship_extension_requests",
          filter: `mentorship_id=eq.${mentorshipId}`,
        },
        () => {
          void loadWorkspace();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "mentorship_completion_feedback",
          filter: `mentorship_id=eq.${mentorshipId}`,
        },
        () => {
          void loadWorkspace();
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void loadWorkspace();
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    currentUserId,
    loadWorkspace,
    mentorshipId,
  ]);

  async function submitUpdate(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !currentUserId ||
      !mentorship
    ) {
      return;
    }

    const trimmedBody =
      updateBody.trim();

    if (trimmedBody.length < 2) {
      setMessage(
        "The update must contain at least 2 characters."
      );
      return;
    }

    setIsSubmittingUpdate(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      if (updateAttachment && updateAttachment.size > 5 * 1024 * 1024) {
        throw new Error("Attachments must be 5 MB or smaller.");
      }
      const allowedTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp",
        "text/plain", "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation"];
      if (updateAttachment && !allowedTypes.includes(updateAttachment.type)) {
        throw new Error("Choose a supported document or image. Videos and links are not supported.");
      }
      const { data: created, error } = await supabase
        .from("mentorship_updates")
        .insert({
          mentorship_id: mentorship.id,
          author_id: currentUserId,
          update_type: updateType,
          body: trimmedBody,
        }).select("id").single();
      if (error) throw error;
      if (updateAttachment) {
        const safeName = updateAttachment.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
        const path = `${mentorship.id}/${created.id}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage
          .from("mentorship-attachments").upload(path, updateAttachment, {
            contentType: updateAttachment.type, upsert: false,
          });
        if (uploadError) throw new Error(`Update saved, but attachment upload failed: ${uploadError.message}`);
        const { error: linkError } = await supabase.from("mentorship_updates")
          .update({ attachment_path: path, attachment_name: updateAttachment.name })
          .eq("id", created.id);
        if (linkError) {
          await supabase.storage.from("mentorship-attachments").remove([path]);
          throw new Error(`Update saved, but attachment linking failed: ${linkError.message}`);
        }
      }
      setUpdateBody("");
      setUpdateAttachment(null);
      setUpdateType("progress");
      setMessage("Mentorship update added.");

      await loadWorkspace();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setIsSubmittingUpdate(false);
    }
  }

  async function downloadUpdateAttachment(update: MentorshipUpdate) {
    if (!update.attachment_path) return;
    try {
      const { data, error } = await getSupabaseBrowserClient().storage
        .from("mentorship-attachments").download(update.attachment_path);
      if (error) throw error;
      const url = URL.createObjectURL(data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = update.attachment_name || "attachment";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setMessage(getErrorMessage(error)); }
  }

  async function submitMilestone(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !currentUserId ||
      !mentorship
    ) {
      return;
    }

    const trimmedTitle =
      milestoneTitle.trim();

    const trimmedDescription =
      milestoneDescription.trim();

    if (trimmedTitle.length < 2) {
      setMessage(
        "The milestone title must contain at least 2 characters."
      );
      return;
    }

    if (
      milestoneTargetDate &&
      mentorship.start_date &&
      milestoneTargetDate < mentorship.start_date
    ) {
      setMessage(
        "The milestone target date cannot fall before the mentorship start date."
      );
      return;
    }

    if (
      milestoneTargetDate &&
      mentorship.expected_end_date &&
      milestoneTargetDate > mentorship.expected_end_date
    ) {
      setMessage(
        "The milestone target date cannot fall after the mentorship end date."
      );
      return;
    }

    setIsSubmittingMilestone(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase
        .from("mentorship_milestones")
        .insert({
          mentorship_id: mentorship.id,
          created_by: currentUserId,
          title: trimmedTitle,
          description:
            trimmedDescription || null,
          target_date:
            milestoneTargetDate || null,
          status: "planned",
        });

      if (error) {
        throw error;
      }

      setMilestoneTitle("");
      setMilestoneDescription("");
      setMilestoneTargetDate("");
      setMessage("Milestone added.");

      await loadWorkspace();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setIsSubmittingMilestone(false);
    }
  }

  const isWorkspaceReadOnly =
    Boolean(
      mentorship &&
        (
          mentorship.status === "completed" ||
          mentorship.status === "cancelled" ||
          mentorship.status === "ended_early"
        )
    );

  const canManageMilestones =
    Boolean(
      currentUserId &&
        mentorship &&
        !isWorkspaceReadOnly &&
        currentUserId === mentorship.mentor_id
    );

  async function updateMilestoneStatus(
    milestone: MentorshipMilestone,
    nextStatus: MentorshipMilestone["status"]
  ) {
    if (!currentUserId) {
      setMessage(
        "Please log in before updating this milestone."
      );
      return;
    }

    if (!canManageMilestones) {
      setMessage(
        "Only the mentor may manage milestones."
      );
      return;
    }

    setUpdatingMilestoneId(milestone.id);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase
        .from("mentorship_milestones")
        .update({
          status: nextStatus,
        })
        .eq("id", milestone.id);

      if (error) {
        throw error;
      }

      setMessage(
        nextStatus === "in_progress"
          ? "Milestone started."
          : nextStatus === "completed"
            ? "Milestone completed."
            : "Milestone cancelled."
      );

      await loadWorkspace();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setUpdatingMilestoneId(null);
    }
  }

  async function submitActionItem(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !currentUserId ||
      !mentorship
    ) {
      return;
    }

    const trimmedTitle =
      actionItemTitle.trim();

    const trimmedDescription =
      actionItemDescription.trim();

    if (trimmedTitle.length < 2) {
      setMessage(
        "The action-item title must contain at least 2 characters."
      );
      return;
    }

    if (!actionItemAssignee) {
      setMessage(
        "Select the participant responsible for this action item."
      );
      return;
    }

    if (!actionItemDueDate) {
      setMessage(
        "Select a due date within the mentorship cycle."
      );
      return;
    }

    if (
      actionItemDueDate &&
      mentorship.start_date &&
      actionItemDueDate < mentorship.start_date
    ) {
      setMessage(
        "The action-item due date cannot fall before the mentorship start date."
      );
      return;
    }

    if (
      actionItemDueDate &&
      mentorship.expected_end_date &&
      actionItemDueDate > mentorship.expected_end_date
    ) {
      setMessage(
        "The action-item due date cannot fall after the mentorship end date."
      );
      return;
    }

    if (
      actionItemMilestoneId &&
      actionItemDueDate
    ) {
      const linkedMilestone =
        milestoneOptions.find(
          (milestone) =>
            milestone.id ===
            actionItemMilestoneId
        );

      if (
        linkedMilestone?.target_date &&
        actionItemDueDate >
          linkedMilestone.target_date
      ) {
        setMessage(
          "The action-item due date cannot fall after the linked milestone target date."
        );
        return;
      }
    }

    setIsSubmittingActionItem(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase
        .from("mentorship_action_items")
        .insert({
          mentorship_id: mentorship.id,
          created_by: currentUserId,
          assigned_to: actionItemAssignee,
          milestone_id:
            actionItemMilestoneId || null,
          title: trimmedTitle,
          description:
            trimmedDescription || null,
          due_date:
            actionItemDueDate || null,
          status: "open",
        });

      if (error) {
        throw error;
      }

      setActionItemTitle("");
      setActionItemDescription("");
      setActionItemDueDate("");
      setActionItemAssignee("");
      setActionItemMilestoneId("");
      setMessage("Action item added.");

      await loadWorkspace();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setIsSubmittingActionItem(false);
    }
  }

  async function updateActionItemWorkflow(
    item: MentorshipActionItem,
    changes: Partial<{
      status: MentorshipActionItem["status"];
      completion_summary: string | null;
      completion_rating: number | null;
      completion_review: string | null;
    }>,
    successMessage: string
  ) {
    if (!currentUserId) {
      setMessage(
        "Please log in before updating this action item."
      );
      return;
    }

    setUpdatingActionItemId(item.id);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase
        .from("mentorship_action_items")
        .update(changes)
        .eq("id", item.id);

      if (error) {
        throw error;
      }

      setMessage(successMessage);
      await loadWorkspace();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setUpdatingActionItemId(null);
    }
  }

  async function submitCompletionFeedback() {
    if (!mentorship || !currentUserId) {
      return;
    }

    const feedback = completionFeedbackText.trim();

    if (feedback.length < 10) {
      setMessage(
        "Completion feedback must be at least 10 characters."
      );
      return;
    }

    if (
      currentUserId === mentorship.mentee_id &&
      (completionMentorRating === null || completionMentorRating < 1 || completionMentorRating > 5)
    ) {
      setMessage("Select a rating from 1 to 5 stars for your mentor.");
      return;
    }

    setSubmittingCompletionFeedback(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "submit_mentorship_completion_feedback",
        {
          target_mentorship_id: mentorship.id,
          feedback_text: feedback,
          rating_value: currentUserId === mentorship.mentee_id ? completionMentorRating : null,
        }
      );

      if (error) {
        throw error;
      }

      setCompletionFeedbackText("");
      setCompletionMentorRating(null);
      setMessage("Completion feedback submitted.");

      await loadWorkspace();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setSubmittingCompletionFeedback(false);
    }
  }

  async function submitExistingMentorRating() {
    if (!mentorship || !currentUserId || currentUserId !== mentorship.mentee_id) return;
    if (completionMentorRating === null || completionMentorRating < 1 || completionMentorRating > 5) {
      setMessage("Select a rating from 1 to 5 stars for your mentor.");
      return;
    }

    setSubmittingCompletionFeedback(true);
    setMessage(null);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.rpc(
        "rate_existing_mentorship_completion_feedback",
        {
          target_mentorship_id: mentorship.id,
          rating_value: completionMentorRating,
        }
      );
      if (error) throw error;
      setCompletionMentorRating(null);
      setMessage("Mentor rating submitted.");
      await loadWorkspace();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setSubmittingCompletionFeedback(false);
    }
  }

  async function updateReviewPublication(mode: ReviewPublicationMode) {
    if (!mentorship || !currentUserId || currentUserId !== mentorship.mentee_id || isUpdatingReviewPublication) return;

    setIsUpdatingReviewPublication(true);
    setMessage(null);
    try {
      const supabase = getSupabaseBrowserClient();
      // The legacy publication RPC is intentionally anonymous-only and clears named consent.
      // The named RPC enables identity only when the mentee expressly chooses it.
      const rpcName = mode === "anonymous"
        ? "set_mentorship_review_publication"
        : "set_mentorship_named_review_publication";
      const { error } = await supabase.rpc(rpcName, {
        target_mentorship_id: mentorship.id,
        publish_review: mode !== "private",
      });
      if (error) throw error;
      await loadWorkspace();
      setMessage(
        mode === "named"
          ? "Your written review is now public with your display name."
          : mode === "anonymous"
            ? "Your written review is now public anonymously. Your name is hidden."
            : "Your written review is now private. Your star rating remains visible."
      );
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setIsUpdatingReviewPublication(false);
    }
  }

  async function submitExtensionRequest() {
    if (!mentorship || !currentUserId) {
      return;
    }

    const reason = extensionReason.trim();

    if (reason.length < 10) {
      setMessage(
        "Enter an extension reason of at least 10 characters."
      );
      return;
    }

    setExtensionAction("request");
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "request_mentorship_extension",
        {
          target_mentorship_id:
            mentorship.id,
          requested_extension_duration:
            extensionDuration,
          extension_reason: reason,
        }
      );

      if (error) {
        throw error;
      }

      setExtensionReason("");
      setExtensionDuration("3_months");

      await loadWorkspace();

      setMessage(
        "Mentorship extension requested."
      );
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setExtensionAction(null);
    }
  }

  async function respondToExtension(
    action: "accept" | "decline"
  ) {
    if (
      !extensionRequest ||
      !currentUserId
    ) {
      return;
    }

    const note =
      extensionResponseNote.trim();

    if (
      action === "decline" &&
      note.length < 2
    ) {
      setMessage(
        "Enter a reason before declining the extension."
      );
      return;
    }

    setExtensionAction(action);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "respond_to_mentorship_extension",
        {
          target_extension_request_id:
            extensionRequest.id,
          response_action: action,
          response_note: note || null,
        }
      );

      if (error) {
        throw error;
      }

      setExtensionResponseNote("");

      await loadWorkspace();

      setMessage(
        action === "accept"
          ? "Mentorship extension accepted."
          : "Mentorship extension declined."
      );
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setExtensionAction(null);
    }
  }

  async function runLifecycleAction(
    action:
      | "pause"
      | "resume"
      | "request_completion"
      | "approve_completion"
      | "decline_completion"
      | "end_early"
  ) {
    if (!mentorship || !currentUserId) {
      return;
    }

    setLifecycleAction(action);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      if (action === "pause") {
        if (
          currentUserId !== mentorship.mentor_id
        ) {
          setMessage(
            "Only the mentor may pause the mentorship."
          );
          return;
        }

        const reason = pauseReason.trim();

        if (reason.length < 5) {
          setMessage(
            "Enter a pause reason of at least 5 characters."
          );
          return;
        }

        const { error } = await supabase.rpc(
          "pause_mentorship",
          {
            target_mentorship_id:
              mentorship.id,
            pause_note: reason,
          }
        );

        if (error) {
          throw error;
        }

        setPauseReason("");
        setMessage("Mentorship paused.");
      }

      if (action === "resume") {
        if (
          currentUserId !== mentorship.mentor_id
        ) {
          setMessage(
            "Only the mentor may resume the mentorship."
          );
          return;
        }

        const { error } = await supabase.rpc(
          "resume_mentorship",
          {
            target_mentorship_id:
              mentorship.id,
          }
        );

        if (error) {
          throw error;
        }

        setMessage("Mentorship resumed.");
      }

      if (action === "request_completion") {
        const [unfinishedMilestones, unfinishedActionItems] = await Promise.all([
          exactCount(supabase.from("mentorship_milestones").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorship.id).not("status", "in", "(completed,cancelled)")),
          exactCount(supabase.from("mentorship_action_items").select("id", { count: "exact", head: true }).eq("mentorship_id", mentorship.id).not("status", "in", "(completed,cancelled)")),
        ]);

        if (
          unfinishedMilestones > 0 ||
          unfinishedActionItems > 0
        ) {
          setMessage(
            `Completion is blocked by ${unfinishedMilestones} unfinished milestone(s) and ${unfinishedActionItems} unfinished action item(s).`
          );
          return;
        }

        const note =
          completionRequestNote.trim();

        if (note.length < 5) {
          setMessage(
            "Enter a completion note of at least 5 characters."
          );
          return;
        }

        const { error } = await supabase.rpc(
          "request_mentorship_completion",
          {
            target_mentorship_id:
              mentorship.id,
            request_note: note,
          }
        );

        if (error) {
          throw error;
        }

        setCompletionRequestNote("");
        setMessage(
          "Mentorship completion requested."
        );
      }

      if (
        action === "approve_completion" ||
        action === "decline_completion"
      ) {
        const note =
          completionResponseNote.trim();

        if (
          action === "decline_completion" &&
          note.length < 2
        ) {
          setMessage(
            "Enter a reason before declining completion."
          );
          return;
        }

        const { error } = await supabase.rpc(
          "respond_to_mentorship_completion",
          {
            target_mentorship_id:
              mentorship.id,
            response_action:
              action === "approve_completion"
                ? "approve"
                : "decline",
            response_note: note || null,
          }
        );

        if (error) {
          throw error;
        }

        setCompletionResponseNote("");
        setMessage(
          action === "approve_completion"
            ? "Mentorship completion approved."
            : "Mentorship completion declined."
        );
      }

      if (action === "end_early") {
        const reason =
          earlyEndingReason.trim();

        if (reason.length < 10) {
          setMessage(
            "Enter an early-ending reason of at least 10 characters."
          );
          return;
        }

        const { error } = await supabase.rpc(
          "end_mentorship_early",
          {
            target_mentorship_id:
              mentorship.id,
            ending_reason: reason,
          }
        );

        if (error) {
          throw error;
        }

        setEarlyEndingReason("");
        setMessage(
          "Mentorship ended early."
        );
      }

      await loadWorkspace();

      setMessage(
        action === "pause"
          ? "Mentorship paused."
          : action === "resume"
            ? "Mentorship resumed."
            : action === "request_completion"
              ? "Mentorship completion requested."
              : action === "approve_completion"
                ? "Mentorship completion approved."
                : action === "decline_completion"
                  ? "Mentorship completion declined."
                  : "Mentorship ended early."
      );
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setLifecycleAction(null);
    }
  }

  const unfinishedMilestoneCount = counts.openMilestones;
  const unfinishedActionItemCount = counts.openActions;
  const finishedActionCount = counts.actions - counts.openActions;
  const actionPageTotal = actionFilter === "awaiting-review" ? counts.awaitingReview : actionFilter === "finished" ? finishedActionCount : counts.actions;
  const changePage = (page: number) => {
    setSelectedActionItemId(null);
    setRequestedPage(page);
  };

  if (isLoading) {
    return (
      <section className="mx-auto w-full max-w-6xl px-4 py-8 text-sm text-gray-600 sm:px-6">
        Loading mentorship workspace...
      </section>
    );
  }

  if (!mentorship) {
    return (
      <section className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-8 sm:px-6">
        <Link
          className="w-fit text-sm font-medium text-blue-700 hover:underline"
          href="/mentorships"
        >
          Back to mentorships
        </Link>

        <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-gray-700">
          {message ??
            "This mentorship is unavailable or you do not have access to it."}
        </p>
      </section>
    );
  }

  const cycleHref = `/mentorships/${mentorshipId}`;
  const milestonesHref = `${cycleHref}/milestones`;
  const actionPointsHref = `${cycleHref}/action-points`;

  if (view !== "overview") {
    const milestoneById = new Map(milestoneOptions.map((milestone) => [milestone.id, milestone]));
    return (
      <section className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4 overflow-x-hidden px-4 py-6 sm:px-6 sm:py-8">
        <Link className="w-fit text-sm font-medium text-blue-700 hover:underline" href={cycleHref}>
          Back to mentorship cycle
        </Link>
        <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-gradient-to-br from-sky-50 via-white to-blue-50 p-4 sm:p-5">
          <div className="min-w-0">
            <p className="break-words text-sm font-medium text-blue-700">{mentorship.mentorship_field}</p>
            <h1 className="mt-1 break-words text-2xl font-semibold leading-tight text-slate-900">{view === "milestones" ? "Milestones" : "Action points"}</h1>
          </div>
          <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold capitalize ${cycleStatusTone(mentorship.status)}`}>{formatStatus(mentorship.status)}</span>
        </header>
        <nav aria-label="Mentorship workboard" className="grid grid-cols-2 gap-2">
          <Link aria-current={view === "milestones" ? "page" : undefined} href={milestonesHref} className={`rounded-xl border border-blue-100 px-3 py-3 text-center text-sm font-semibold ${view === "milestones" ? "bg-black text-white shadow-sm" : "bg-white text-blue-700 hover:bg-blue-50"}`}>Milestones ({counts.milestones})</Link>
          <Link aria-current={view === "action-points" ? "page" : undefined} href={actionPointsHref} className={`rounded-xl border border-blue-100 px-3 py-3 text-center text-sm font-semibold ${view === "action-points" ? "bg-black text-white shadow-sm" : "bg-white text-blue-700 hover:bg-blue-50"}`}>Action points ({counts.actions})</Link>
        </nav>
        {message && <p role="status" className="rounded-xl border bg-white p-4 text-sm text-gray-700">{message}</p>}
        {isWorkspaceReadOnly && <p className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm text-gray-700">Read-only mentorship record</p>}
        {view === "milestones" ? (
          <>
          {canManageMilestones && (
            <section className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm p-4 sm:p-5">
            <h2 className="text-lg font-semibold text-slate-900 sm:text-xl">
              Add milestone
            </h2>

            <p className="mt-1 text-sm text-gray-600">
              Define a shared outcome or progress marker
              for the mentorship.
            </p>

            <form
              className="mt-5 grid gap-4"
              onSubmit={submitMilestone}
            >
              <label className="grid gap-2 text-sm font-medium">
                Title

                <input
                  className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingMilestone}
                  maxLength={160}
                  minLength={2}
                  onChange={(event) =>
                    setMilestoneTitle(
                      event.target.value
                    )
                  }
                  placeholder="Complete first mentoring review"
                  required
                  value={milestoneTitle}
                />
              </label>

              <label className="grid gap-2 text-sm font-medium">
                Description

                <AutoResizeTextarea
                  className="min-h-24 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingMilestone}
                  maxLength={3000}
                  onChange={(event) =>
                    setMilestoneDescription(
                      event.target.value
                    )
                  }
                  placeholder="Optional details about the expected outcome."
                  value={milestoneDescription}
                />
              </label>

              <label className="grid gap-2 text-sm font-medium">
                Target date

                <input
                  className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingMilestone}
                  max={
                    mentorship.expected_end_date ??
                    undefined
                  }
                  min={
                    mentorship.start_date ??
                    undefined
                  }
                  onChange={(event) =>
                    setMilestoneTargetDate(
                      event.target.value
                    )
                  }
                  type="date"
                  value={milestoneTargetDate}
                />
              </label>

              <button
                className="min-h-11 w-fit rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={
                  isSubmittingMilestone ||
                  milestoneTitle.trim().length < 2
                }
                type="submit"
              >
                {isSubmittingMilestone
                  ? "Adding milestone..."
                  : "Add milestone"}
              </button>
            </form>
            </section>
          )}
            <MilestoneList linkedCounts={linkedCounts} canManageMilestones={canManageMilestones} isReadOnly={isWorkspaceReadOnly} milestones={milestones} updateMilestoneStatus={updateMilestoneStatus} updatingMilestoneId={updatingMilestoneId} />
            <WorkboardPagination page={displayPage} total={counts.milestones} onChange={changePage} />
          </>
        ) : (
          <>
            <nav aria-label="Filter action points" className="flex flex-wrap gap-2">
              {([
                ["all", "All", counts.actions, actionPointsHref],
                ["awaiting-review", "Awaiting review", counts.awaitingReview, actionPointsHref + "?filter=awaiting-review"],
                ["finished", "Finished", finishedActionCount, actionPointsHref + "?filter=finished"],
              ] as const).map(([filter, label, count, href]) => (
                <Link key={filter} href={href} aria-current={actionFilter === filter ? "page" : undefined} className={`rounded-full border border-blue-100 px-3 py-2 text-xs font-medium ${actionFilter === filter ? "bg-black text-white shadow-sm" : "bg-white text-blue-700 hover:bg-blue-50"}`}>{label} ({count})</Link>
              ))}
            </nav>
      {!isWorkspaceReadOnly && (
        <MobileWorkspaceSection
          isOpen={isAddActionItemOpen}
          onToggle={() =>
            setIsAddActionItemOpen(
              (current) => !current
            )
          }
          summary="Assign a task to either participant"
          title="Add action point"
          contentClassName="max-h-[68vh] overflow-y-auto pr-2 sm:max-h-none sm:overflow-visible sm:pr-0"
        >
            <p className="mt-1 text-sm text-gray-600">
              Assign a clear task to either participant.
            </p>

            <form
              className="mt-5 grid gap-4"
              onSubmit={submitActionItem}
            >
              <label className="grid gap-2 text-sm font-medium">
                Title

                <input
                  className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingActionItem}
                  maxLength={200}
                  minLength={2}
                  onChange={(event) =>
                    setActionItemTitle(
                      event.target.value
                    )
                  }
                  placeholder="Review the agreed learning material"
                  required
                  value={actionItemTitle}
                />
              </label>

              <label className="grid gap-2 text-sm font-medium">
                Description

                <AutoResizeTextarea
                  className="min-h-24 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingActionItem}
                  maxLength={3000}
                  onChange={(event) =>
                    setActionItemDescription(
                      event.target.value
                    )
                  }
                  placeholder="Optional instructions or context."
                  value={actionItemDescription}
                />
              </label>

              <label className="grid gap-2 text-sm font-medium">
                Assign to

                <select
                  className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingActionItem}
                  onChange={(event) =>
                    setActionItemAssignee(
                      event.target.value
                    )
                  }
                  required
                  value={actionItemAssignee}
                >
                  <option value="">
                    Select participant
                  </option>

                  {participantProfiles.map(
                    (profile) => (
                      <option
                        key={profile.id}
                        value={profile.id}
                      >
                        {profile.display_name}
                        {profile.id ===
                        mentorship.mentor_id
                          ? " — Mentor"
                          : " — Mentee"}
                      </option>
                    )
                  )}
                </select>
              </label>

              <label className="grid gap-2 text-sm font-medium">
                Linked milestone

                <select
                  className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingActionItem}
                  onChange={(event) =>
                    setActionItemMilestoneId(
                      event.target.value
                    )
                  }
                  value={actionItemMilestoneId}
                >
                  <option value="">
                    No linked milestone
                  </option>

                  {milestoneOptions.map((milestone) => (
                    <option
                      key={milestone.id}
                      value={milestone.id}
                    >
                      {milestone.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-2 text-sm font-medium">
                Due date

                <input
                  className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  disabled={isSubmittingActionItem}
                  max={
                    (() => {
                      const milestoneTarget =
                        milestoneOptions.find(
                          (milestone) =>
                            milestone.id ===
                            actionItemMilestoneId
                        )?.target_date;

                      const mentorshipEnd =
                        mentorship.expected_end_date;

                      if (
                        milestoneTarget &&
                        mentorshipEnd
                      ) {
                        return milestoneTarget <
                          mentorshipEnd
                          ? milestoneTarget
                          : mentorshipEnd;
                      }

                      return (
                        milestoneTarget ??
                        mentorshipEnd ??
                        undefined
                      );
                    })()
                  }
                  min={
                    mentorship.start_date ??
                    undefined
                  }
                  onChange={(event) =>
                    setActionItemDueDate(
                      event.target.value
                    )
                  }
                  required
                  type="date"
                  value={actionItemDueDate}
                />
              </label>

              <button
                className="min-h-11 w-fit rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={
                  isSubmittingActionItem ||
                  actionItemTitle.trim().length < 2 ||
                  !actionItemAssignee ||
                  !actionItemDueDate
                }
                type="submit"
              >
                {isSubmittingActionItem
                  ? "Adding action point..."
                  : "Add action point"}
              </button>
            </form>

        </MobileWorkspaceSection>
      )}
            <ActionItemList actionItems={actionItems} currentUserId={isWorkspaceReadOnly ? null : currentUserId} milestoneById={milestoneById} profileById={profileById} selectedActionItem={selectedActionItem} setSelectedActionItemId={setSelectedActionItemId} updateActionItemWorkflow={updateActionItemWorkflow} updatingActionItemId={updatingActionItemId} />
            <WorkboardPagination page={displayPage} total={actionPageTotal} onChange={changePage} />
          </>
        )}
      </section>
    );
  }


  return (
    <section className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4 overflow-x-hidden px-4 py-6 sm:gap-5 sm:px-6 sm:py-8">
      <div>
        <Link
          className="text-sm font-medium text-blue-700 hover:underline"
          href="/mentorships"
        >
          Back to mentorships
        </Link>

        <div className="mt-3 flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-gradient-to-br from-sky-50 via-white to-blue-50 p-4 sm:flex-row sm:items-start sm:p-5">
          <div>
            <p className="text-sm font-medium text-blue-700">
              Private mentorship workspace
            </p>

            <h1 className="mt-1 break-words text-2xl font-semibold leading-tight text-slate-900 sm:text-3xl">
              {mentorship.mentorship_field}
            </h1>

            <p className="mt-2 text-sm text-gray-600">
              You are participating as the{" "}
              <span className="break-words font-semibold">
                {currentUserRole}
              </span>
              .
            </p>
          </div>

          <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold capitalize ${cycleStatusTone(mentorship.status)}`}>
            {formatStatus(mentorship.status)}
          </span>
        </div>
      </div>

      {message && (
        <p className="rounded-xl border bg-white p-4 text-sm text-gray-700">
          {message}
        </p>
      )}

      <MobileWorkspaceSection
        isOpen={isPeopleOpen}
        onToggle={() =>
          setIsPeopleOpen((current) => !current)
        }
        summary={`${mentor?.display_name ?? "Mentor"} · ${
          mentee?.display_name ?? "Mentee"
        }`}
        title="Participants"
        allowOverflow
      >
        <div className="grid gap-4 md:grid-cols-2">
          <ParticipantCard
            label="Mentor"
            profile={mentor}
            currentUserId={currentUserId}
            mentorshipId={mentorship.id}
          />

          <ParticipantCard
            label="Mentee"
            profile={mentee}
            currentUserId={currentUserId}
            mentorshipId={mentorship.id}
          />
        </div>
      </MobileWorkspaceSection>

      <MobileWorkspaceSection
        isOpen={isAgreementOpen}
        onToggle={() =>
          setIsAgreementOpen(
            (current) => !current
          )
        }
        summary={`${formatDuration(
          mentorship.agreed_duration
        )} · ${formatFrequency(
          mentorship.agreed_frequency
        )} · ${
          paymentSummary ? "Paid" : "Free"
        }`}
        title="Mentorship agreement"
      >
        <div className="grid grid-cols-2 gap-2.5 text-sm lg:grid-cols-4">
          <SummaryItem
            label="Duration"
            value={formatDuration(
              mentorship.agreed_duration
            )}
          />

          <SummaryItem
            label="Frequency"
            value={formatFrequency(
              mentorship.agreed_frequency
            )}
          />

          <SummaryItem
            label="Payment"
            value={
              paymentSummary
                ? "Paid mentorship"
                : "Free mentorship"
            }
          />

          <SummaryItem
            label="Start date"
            value={formatDate(
              mentorship.start_date
            )}
          />

          <SummaryItem
            label="Expected end"
            value={
              mentorship.expected_end_date
                ? formatDate(
                    mentorship.expected_end_date
                  )
                : "Ongoing"
            }
          />

          {acceptedExtension && (
            <>
              <SummaryItem
                label="Extended by"
                value={formatStatus(
                  acceptedExtension.requested_duration
                )}
              />

              <SummaryItem
                label="Previous end"
                value={
                  acceptedExtension.previous_end_date
                    ? formatDate(
                        acceptedExtension.previous_end_date
                      )
                    : "Ongoing"
                }
              />

              <SummaryItem
                label="Extended end"
                value={
                  acceptedExtension.proposed_end_date
                    ? formatDate(
                        acceptedExtension.proposed_end_date
                      )
                    : "Ongoing"
                }
              />
            </>
          )}
        </div>

        <div className="mt-3 rounded-xl bg-slate-50 p-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Shared objective
          </h3>

          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">
            {mentorship.objective}
          </p>
        </div>
      </MobileWorkspaceSection>
      {isWorkspaceReadOnly && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <h2 className="break-words font-semibold">
            Read-only mentorship record
          </h2>

          <p className="mt-2 text-sm leading-6 text-gray-600">
            This mentorship has ended. Its updates,
            milestones, action items, completion evidence
            and reviews remain available as a permanent
            record. Completion feedback may still be
            submitted below.
          </p>
        </div>
      )}


      <MobileWorkspaceSection
        isOpen={isWorkboardOpen}
        onToggle={() =>
          setIsWorkboardOpen(
            (current) => !current
          )
        }
        summary={`${unfinishedMilestoneCount} open milestone${
          unfinishedMilestoneCount === 1 ? "" : "s"
        } · ${unfinishedActionItemCount} open action${
          unfinishedActionItemCount === 1 ? "" : "s"
        }`}
        title="Mentorship workboard"
        contentClassName="max-h-[72vh] overflow-y-auto pr-2 sm:max-h-none sm:overflow-visible sm:pr-0"
      >
        {mentorship.status === "active" && <CycleVideo key={mentorshipId} cycle={mentorshipId} />}
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,35fr)_minmax(0,65fr)]">
        <section className="order-2 min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm p-4 sm:p-5 lg:order-1">
          <h2 className="text-lg font-semibold text-slate-900 sm:text-xl">
            Shared updates
          </h2>

          <p className="mt-1 text-sm text-gray-600">
            Record progress, discussion points,
            reflections and agreed decisions.
          </p>

          {!isWorkspaceReadOnly && (
          <form
            className="mt-5 grid gap-4"
            onSubmit={submitUpdate}
          >
            <label className="grid gap-2 text-sm font-medium">
              Update type

              <select
                className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal"
                disabled={isSubmittingUpdate}
                onChange={(event) =>
                  setUpdateType(
                    event.target
                      .value as MentorshipUpdate["update_type"]
                  )
                }
                value={updateType}
              >
                <option value="progress">
                  Progress
                </option>
                <option value="discussion">
                  Discussion
                </option>
                <option value="reflection">
                  Reflection
                </option>
                <option value="decision">
                  Decision
                </option>
              </select>
            </label>

            <label className="grid gap-2 text-sm font-medium">
              Update

              <AutoResizeTextarea
                className="min-h-32 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                disabled={isSubmittingUpdate}
                maxLength={5000}
                minLength={2}
                onChange={(event) =>
                  setUpdateBody(event.target.value)
                }
                placeholder="Record progress, a discussion point, reflection or agreed decision."
                required
                value={updateBody}
              />
            </label>

            <div className="grid min-w-0 gap-2">
              <span className="text-sm font-medium text-slate-900">Attachment (optional)</span>
              <label className="relative flex min-h-11 w-fit max-w-full cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-blue-700 focus-within:ring-2 focus-within:ring-blue-200">
                <span aria-hidden="true">📎</span>
                <span>Choose file</span>
                <input
                  type="file"
                  aria-label="Attach a file to this update"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  disabled={isSubmittingUpdate}
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                  onChange={(event) => setUpdateAttachment(event.target.files?.[0] ?? null)}
                />
              </label>
              <p className="max-w-full break-words text-xs text-slate-500">
                {updateAttachment ? updateAttachment.name : "No file selected"} · Max 5 MB
              </p>
            </div>
            <button
              className="min-h-11 w-fit rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={
                isSubmittingUpdate ||
                updateBody.trim().length < 2
              }
              type="submit"
            >
              {isSubmittingUpdate
                ? "Adding update..."
                : "Add update"}
            </button>
          </form>
          )}

          <div className="mt-6 space-y-3">
            {updates.length === 0 ? (
              <EmptyState text="No shared updates yet." />
            ) : (
              updates.map((update) => {
                const author =
                  profileById.get(
                    update.author_id
                  );

                return (
                  <article
                    className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4"
                    key={update.id}
                  >
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                      <div className="flex gap-3">
                        <ProfileAvatar
                          avatarPath={
                            author?.avatar_url
                          }
                          displayName={
                            author?.display_name
                          }
                          size={36}
                        />

                        <div>
                          <p className="break-words font-semibold">
                            {author?.display_name ??
                              "Unknown participant"}
                          </p>

                          <p className="mt-1 text-xs text-gray-500">
                            {formatDateTime(
                              update.created_at
                            )}
                            {update.edited_at
                              ? " · Edited"
                              : ""}
                          </p>
                        </div>
                      </div>

                      <span className="w-fit rounded-full bg-blue-50 px-3 py-1 text-xs font-medium capitalize text-blue-700">
                        {formatStatus(
                          update.update_type
                        )}
                      </span>
                    </div>

                    <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-gray-700">
                      {update.body}
                    </p>
                    {update.attachment_path && (
                      <button type="button" onClick={() => void downloadUpdateAttachment(update)}
                        className="mt-3 text-sm font-medium text-blue-700 hover:underline">
                        📎 Download {update.attachment_name || "attachment"}
                      </button>
                    )}
                  </article>
                );
              })
            )}
          </div>
          <WorkboardPagination page={displayPage} total={counts.updates} onChange={changePage} />
        </section>

        <div className="order-1 min-w-0 lg:order-2">
          <div className="grid grid-cols-2 gap-3">
            <WorkSummaryCard label="Milestones" value={counts.milestones} href={milestonesHref} />
            <WorkSummaryCard label="Action points" value={counts.actions} href={actionPointsHref} />
            <WorkSummaryCard label="Awaiting review" value={counts.awaitingReview} href={actionPointsHref + "?filter=awaiting-review"} />
            <WorkSummaryCard label="Finished" value={finishedActionCount} href={actionPointsHref + "?filter=finished"} />
          </div>
        </div>
      </div>
      </MobileWorkspaceSection>

      <MobileWorkspaceSection
        isOpen={isCycleOpen}
        onToggle={() =>
          setIsCycleOpen((current) => !current)
        }
        summary={`${formatStatus(
          mentorship.status
        )} · ${unfinishedMilestoneCount + unfinishedActionItemCount} open item${
          unfinishedMilestoneCount + unfinishedActionItemCount === 1
            ? ""
            : "s"
        }`}
        title="Mentorship cycle"
        contentClassName="max-h-[68vh] overflow-y-auto pr-2 sm:max-h-none sm:overflow-visible sm:pr-0"
      >
        <LifecyclePanel
          embedded
          completionRequestNote={
          completionRequestNote
        }
        completionResponseNote={
          completionResponseNote
        }
        currentUserId={currentUserId}
        extensionAction={extensionAction}
        extensionDuration={extensionDuration}
        extensionReason={extensionReason}
        extensionRequest={extensionRequest}
        extensionResponseNote={
          extensionResponseNote
        }
        earlyEndingReason={
          earlyEndingReason
        }
        lifecycleAction={lifecycleAction}
        mentorship={mentorship}
        pauseReason={pauseReason}
        respondToExtension={
          respondToExtension
        }
        runLifecycleAction={
          runLifecycleAction
        }
        setCompletionRequestNote={
          setCompletionRequestNote
        }
        setCompletionResponseNote={
          setCompletionResponseNote
        }
        setExtensionDuration={
          setExtensionDuration
        }
        setExtensionReason={
          setExtensionReason
        }
        setExtensionResponseNote={
          setExtensionResponseNote
        }
        setEarlyEndingReason={
          setEarlyEndingReason
        }
        setPauseReason={setPauseReason}
        completionFeedback={completionFeedback}
        completionFeedbackText={
          completionFeedbackText
        }
        completionMentorRating={completionMentorRating}
        profileById={profileById}
        setCompletionFeedbackText={
          setCompletionFeedbackText
        }
        setCompletionMentorRating={setCompletionMentorRating}
        submitCompletionFeedback={
          submitCompletionFeedback
        }
        submitExistingMentorRating={submitExistingMentorRating}
        updateReviewPublication={updateReviewPublication}
        isUpdatingReviewPublication={isUpdatingReviewPublication}
        submittingCompletionFeedback={
          submittingCompletionFeedback
        }
        unfinishedActionItemCount={
          unfinishedActionItemCount
        }
        submitExtensionRequest={
          submitExtensionRequest
        }
        unfinishedMilestoneCount={
          unfinishedMilestoneCount
        }
      />

      </MobileWorkspaceSection>
    </section>
  );
}

function MobileWorkspaceSection({
  title,
  summary,
  isOpen,
  onToggle,
  contentClassName = "",
  allowOverflow = false,
  children,
}: {
  title: string;
  summary?: string;
  isOpen: boolean;
  onToggle: () => void;
  contentClassName?: string;
  allowOverflow?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm ${allowOverflow ? "overflow-visible" : "overflow-hidden"}`}>
      <button
        aria-expanded={isOpen}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 sm:hidden"
        onClick={onToggle}
        type="button"
      >
        <span className="flex min-w-0 items-center gap-3">
          <CycleSectionIcon title={title} />
          <span className="min-w-0">
          <span className="block font-semibold text-slate-900">
            {title}
          </span>

          {summary && (
            <span className="mt-0.5 block truncate text-xs text-gray-500">
              {summary}
            </span>
          )}
          </span>
        </span>

        <svg
          aria-hidden="true"
          className={`h-8 w-8 shrink-0 rounded-full bg-blue-50 p-1.5 text-blue-700 transition-transform ${
            isOpen ? "rotate-180" : ""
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

      <div className="hidden items-center gap-3 border-b border-slate-100 px-5 py-4 sm:flex">
        <CycleSectionIcon title={title} />
        <div className="min-w-0">
        <h2 className="text-lg font-semibold text-slate-900 sm:text-xl">
          {title}
        </h2>

        {summary && (
          <p className="mt-1 text-sm text-gray-500">
            {summary}
          </p>
        )}
        </div>
      </div>

      <div
        className={`p-3 sm:block sm:p-5 ${
          isOpen ? "block" : "hidden"
        } ${contentClassName}`}
      >
        {children}
      </div>
    </section>
  );
}
function ParticipantCard({
  label,
  profile,
  currentUserId,
  mentorshipId,
}: {
  label: string;
  profile?: Profile;
  currentUserId: string | null;
  mentorshipId: string;
}) {
  return (
    <article className="min-w-0 max-w-full overflow-visible rounded-2xl border border-slate-200 bg-white shadow-sm p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          {label}
        </p>
        {profile && currentUserId && profile.id !== currentUserId && (
          <ReportMenu
            targetType="mentorship"
            targetId={mentorshipId}
            reportedUserId={profile.id}
            label={label.toLowerCase()}
          />
        )}
      </div>

      <div className="mt-3 flex gap-3">
        <ProfileAvatar
          avatarPath={profile?.avatar_url}
          displayName={profile?.display_name}
          size={44}
        />

        <div className="min-w-0">
          {profile ? (
            <Link
              className="font-semibold hover:underline"
              href={`/profile/${profile.id}`}
            >
              {profile.display_name}
            </Link>
          ) : (
            <p className="break-words font-semibold">
              Unknown participant
            </p>
          )}

          <p className="mt-1 text-sm capitalize text-gray-600">
            {profile?.role_type ??
              "Profile unavailable"}
          </p>

          {profile?.field && (
            <p className="mt-1 text-sm text-gray-600">
              {profile.field}
            </p>
          )}
        </div>
      </div>


    </article>
  );
}

function SummaryItem({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50 p-3">
      <p className="text-xs font-medium text-slate-500">
        {label}
      </p>

      <p className="mt-1 break-words font-semibold text-slate-900">
        {value}
      </p>
    </div>
  );
}

function CompletionFeedbackPanel({
  currentUserId,
  feedbackEntries,
  feedbackText,
  isMentee,
  mentorRating,
  profileById,
  setFeedbackText,
  setMentorRating,
  submitting,
  submitFeedback,
  submitExistingRating,
  updateReviewPublication,
  isUpdatingReviewPublication,
}: {
  currentUserId: string | null;
  feedbackEntries: MentorshipCompletionFeedback[];
  feedbackText: string;
  isMentee: boolean;
  mentorRating: number | null;
  profileById: Map<string, Profile>;
  setFeedbackText: (value: string) => void;
  setMentorRating: (value: number) => void;
  submitting: boolean;
  submitFeedback: () => Promise<void>;
  submitExistingRating: () => Promise<void>;
  updateReviewPublication: (mode: ReviewPublicationMode) => Promise<void>;
  isUpdatingReviewPublication: boolean;
}) {
  const currentUserFeedback =
    feedbackEntries.find(
      (entry) => entry.author_id === currentUserId
    ) ?? null;
  const reviewPublicationMode: ReviewPublicationMode =
    currentUserFeedback?.is_public_review
      ? currentUserFeedback.is_public_named_review ? "named" : "anonymous"
      : "private";

  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="break-words font-semibold">
        Completion feedback
      </h3>

      <p className="mt-2 text-sm text-gray-600">
        Share a final reflection on the mentorship cycle.
      </p>

      {feedbackEntries.length > 0 && (
        <div className="mt-4 space-y-3">
          {feedbackEntries.map((entry) => (
            <div
              className="rounded-xl border border-slate-100 bg-slate-50 p-4"
              key={entry.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {
                    profileById.get(entry.author_id)
                      ?.display_name ??
                    (entry.author_role === "mentor"
                      ? "Mentor"
                      : "Mentee")
                  }
                </p>

                <p className="text-xs text-gray-500">
                  {formatDateTime(entry.submitted_at)}
                </p>
              </div>

              {entry.author_role === "mentee" && entry.mentor_rating !== null && (
                <p className="mt-2 text-sm font-semibold text-gray-800" aria-label={`Mentor rating: ${entry.mentor_rating} out of 5 stars`}>
                  <span aria-hidden="true" className="text-amber-500">★</span> {entry.mentor_rating}/5
                </p>
              )}

              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">
                {entry.feedback}
              </p>
            </div>
          ))}
        </div>
      )}

      {currentUserFeedback ? (
        isMentee && currentUserFeedback.mentor_rating === null ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-gray-700">
              Your earlier written feedback will be linked to this star rating. It remains read-only.
            </p>
            <fieldset className="mt-3">
              <legend className="text-sm font-semibold text-gray-800">Rate your mentor</legend>
              <div className="mt-2 flex flex-wrap gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate your mentor ${star} ${star === 1 ? "star" : "stars"}`}
                    aria-pressed={mentorRating === star}
                    className={`flex h-11 w-11 items-center justify-center rounded-lg border text-2xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${star <= (mentorRating ?? 0) ? "border-amber-400 bg-amber-50 text-amber-500" : "border-gray-200 text-gray-300 hover:text-amber-400"}`}
                    onClick={() => setMentorRating(star)}
                  >
                    ★
                  </button>
                ))}
              </div>
            </fieldset>
            <button
              className="mt-3 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              type="button"
              disabled={submitting || mentorRating === null}
              onClick={() => { void submitExistingRating(); }}
            >
              {submitting ? "Submitting..." : "Submit rating"}
            </button>
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-gray-600">
            Your completion feedback and rating (if applicable) are read-only.
          </p>
        )
      ) : (
        <div className="mt-4">
          {isMentee && (
            <fieldset className="mb-4">
              <legend className="text-sm font-semibold text-gray-800">Rate your mentor</legend>
              <p className="mt-1 text-xs text-gray-600">Choose 1 to 5 stars for this completed mentorship.</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate your mentor ${star} ${star === 1 ? "star" : "stars"}`}
                    aria-pressed={mentorRating === star}
                    className={`flex h-11 w-11 items-center justify-center rounded-lg border text-2xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${star <= (mentorRating ?? 0) ? "border-amber-400 bg-amber-50 text-amber-500" : "border-gray-200 text-gray-300 hover:text-amber-400"}`}
                    onClick={() => setMentorRating(star)}
                  >
                    ★
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <label htmlFor="completion-feedback-comment" className="mb-2 block text-sm font-semibold text-gray-800">
            {isMentee ? "Comment on your rating (at least 10 characters)" : "Final reflection"}
          </label>
          <AutoResizeTextarea
            id="completion-feedback-comment"
            className="min-h-28 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
            maxLength={2000}
            onChange={(event) =>
              setFeedbackText(event.target.value)
            }
            placeholder={isMentee ? "How was your experience with this mentor?" : "Share your final reflection on this mentorship."}
            value={feedbackText}
          />
          {isMentee && (
            <p className="mt-2 text-xs leading-5 text-gray-600">
              This comment is saved as your written feedback. You can choose whether to publish it after submitting.
            </p>
          )}

          <div className="mt-3 flex justify-end">
            <button
              className="rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              disabled={
                submitting ||
                feedbackText.trim().length < 10 ||
                (isMentee && mentorRating === null)
              }
              onClick={() => {
                void submitFeedback();
              }}
              type="button"
            >
              {submitting
                ? "Submitting..."
                : "Submit feedback"}
            </button>
          </div>
        </div>
      )}

      {isMentee && currentUserFeedback && currentUserFeedback.mentor_rating !== null && (
        <fieldset className="mt-4 rounded-xl border bg-blue-50/40 p-4" disabled={isUpdatingReviewPublication}>
          <legend className="px-1 text-sm font-semibold text-gray-900">
            Who can see your written review?
          </legend>
          <div className="mt-2 grid gap-2">
            {([
              {
                value: "private",
                title: "Keep my comment private",
                description: "Only your star rating appears publicly.",
              },
              {
                value: "anonymous",
                title: "Publish anonymously",
                description: "Your comment is public under Anonymous mentee. Your name and mentorship field stay hidden.",
              },
              {
                value: "named",
                title: "Publish with my name",
                description: "Your display name, mentorship field and comment appear together on the mentor reviews page.",
              },
            ] as const).map((option) => (
              <label key={option.value} className="flex cursor-pointer items-start gap-3 rounded-lg border bg-white p-3 text-sm">
                <input
                  type="radio"
                  name={`mentor-review-publication-${currentUserFeedback.id}`}
                  value={option.value}
                  checked={reviewPublicationMode === option.value}
                  onChange={() => void updateReviewPublication(option.value)}
                  className="mt-1 h-4 w-4 shrink-0 accent-blue-600"
                />
                <span>
                  <span className="block font-semibold text-gray-900">{option.title}</span>
                  <span className="mt-1 block text-xs leading-5 text-gray-600">{option.description}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-gray-600">
            You can change this choice at any time. Your rating and submitted feedback are not edited.
            Avoid including identifying details in a comment you publish anonymously.
          </p>
          {isUpdatingReviewPublication && <p className="mt-2 text-xs text-blue-700" role="status">Updating review visibility…</p>}
        </fieldset>
      )}
    </div>
  );
}

function LifecyclePanel({
  embedded = false,
  completionFeedback,
  completionFeedbackText,
  completionMentorRating,
  completionRequestNote,
  completionResponseNote,
  currentUserId,
  profileById,
  extensionAction,
  extensionDuration,
  extensionReason,
  extensionRequest,
  extensionResponseNote,
  earlyEndingReason,
  lifecycleAction,
  mentorship,
  pauseReason,
  respondToExtension,
  runLifecycleAction,
  setCompletionFeedbackText,
  setCompletionMentorRating,
  setCompletionRequestNote,
  setCompletionResponseNote,
  setExtensionDuration,
  setExtensionReason,
  setExtensionResponseNote,
  setEarlyEndingReason,
  setPauseReason,
  submitCompletionFeedback,
  submitExistingMentorRating,
  updateReviewPublication,
  isUpdatingReviewPublication,
  submitExtensionRequest,
  submittingCompletionFeedback,
  unfinishedActionItemCount,
  unfinishedMilestoneCount,
}: {
  embedded?: boolean;
  completionFeedback: MentorshipCompletionFeedback[];
  completionFeedbackText: string;
  completionMentorRating: number | null;
  completionRequestNote: string;
  completionResponseNote: string;
  currentUserId: string | null;
  profileById: Map<string, Profile>;
  extensionAction: string | null;
  extensionDuration:
    MentorshipExtensionRequest["requested_duration"];
  extensionReason: string;
  extensionRequest:
    MentorshipExtensionRequest | null;
  extensionResponseNote: string;
  earlyEndingReason: string;
  lifecycleAction: string | null;
  mentorship: Mentorship;
  pauseReason: string;
  respondToExtension: (
    action: "accept" | "decline"
  ) => Promise<void>;
  runLifecycleAction: (
    action:
      | "pause"
      | "resume"
      | "request_completion"
      | "approve_completion"
      | "decline_completion"
      | "end_early"
  ) => Promise<void>;
  setCompletionFeedbackText: (
    value: string
  ) => void;
  setCompletionMentorRating: (value: number) => void;
  setCompletionRequestNote: (
    value: string
  ) => void;
  setCompletionResponseNote: (
    value: string
  ) => void;
  setExtensionDuration: (
    value:
      MentorshipExtensionRequest["requested_duration"]
  ) => void;
  setExtensionReason: (
    value: string
  ) => void;
  setExtensionResponseNote: (
    value: string
  ) => void;
  setEarlyEndingReason: (
    value: string
  ) => void;
  setPauseReason: (value: string) => void;
  submitCompletionFeedback: () => Promise<void>;
  submitExistingMentorRating: () => Promise<void>;
  updateReviewPublication: (mode: ReviewPublicationMode) => Promise<void>;
  isUpdatingReviewPublication: boolean;
  submitExtensionRequest: () => Promise<void>;
  submittingCompletionFeedback: boolean;
  unfinishedActionItemCount: number;
  unfinishedMilestoneCount: number;
}) {
  const isTerminal =
    mentorship.status === "completed" ||
    mentorship.status === "cancelled" ||
    mentorship.status === "ended_early";

  const completionRequestedByCurrentUser =
    mentorship.completion_requested_by ===
    currentUserId;

  const canManagePauseResume =
    currentUserId === mentorship.mentor_id;

  const hasUnfinishedWork =
    unfinishedMilestoneCount > 0 ||
    unfinishedActionItemCount > 0;

  const expectedEndDate =
    mentorship.expected_end_date
      ? new Date(
          `${mentorship.expected_end_date}T00:00:00`
        )
      : null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const extensionDaysRemaining =
    expectedEndDate
      ? Math.ceil(
          (
            expectedEndDate.getTime() -
            today.getTime()
          ) /
            86_400_000
        )
      : null;

  const isFixedDuration =
    mentorship.agreed_duration !== "ongoing" &&
    expectedEndDate !== null;

  const canRequestExtension =
    (
      mentorship.status === "active" ||
      mentorship.status === "ending"
    ) &&
    isFixedDuration &&
    extensionDaysRemaining !== null &&
    extensionDaysRemaining >= 0 &&
    extensionDaysRemaining <= 30;

  const extensionRequestedByCurrentUser =
    extensionRequest?.requested_by ===
    currentUserId;

  return (
    <section
      className={
        embedded
          ? "min-w-0 max-w-full"
          : "min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm p-4 sm:p-5"
      }
    >
      {!embedded && (
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 sm:text-xl">
              Mentorship lifecycle
            </h2>

            <p className="mt-1 text-sm text-gray-600">
              Pause, resume, complete or formally end this mentorship.
            </p>
          </div>

          <span className={`h-fit w-fit rounded-full px-3 py-1 text-xs font-semibold capitalize ${cycleStatusTone(mentorship.status)}`}>
            {formatStatus(mentorship.status)}
          </span>
        </div>
      )}

      {mentorship.status ===
        "extension_pending" &&
        extensionRequest?.status ===
          "pending" && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-semibold">
              Extension requested
            </p>

            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Requested term
                </dt>

                <dd className="mt-1 capitalize">
                  {formatStatus(
                    extensionRequest.requested_duration
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Proposed end
                </dt>

                <dd className="mt-1">
                  {extensionRequest.proposed_end_date
                    ? formatDate(
                        extensionRequest.proposed_end_date
                      )
                    : "Ongoing"}
                </dd>
              </div>
            </dl>

            <p className="mt-3 whitespace-pre-wrap text-sm text-gray-700">
              {extensionRequest.reason}
            </p>

            <p className="mt-2 text-xs text-gray-500">
              Requested{" "}
              {formatDateTime(
                extensionRequest.requested_at
              )}
            </p>

            {extensionRequestedByCurrentUser ? (
              <p className="mt-4 text-sm text-gray-600">
                Waiting for the other participant to respond.
              </p>
            ) : (
              <div className="mt-4 grid gap-3">
                <AutoResizeTextarea
                  className="min-h-24 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  maxLength={1000}
                  onChange={(event) =>
                    setExtensionResponseNote(
                      event.target.value
                    )
                  }
                  placeholder="Optional acceptance note, or required reason when declining."
                  value={extensionResponseNote}
                />

                <div className="flex flex-wrap gap-3">
                  <button
                    className="min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    disabled={
                      extensionAction !== null
                    }
                    onClick={() =>
                      void respondToExtension(
                        "accept"
                      )
                    }
                    type="button"
                  >
                    {extensionAction === "accept"
                      ? "Accepting..."
                      : "Accept extension"}
                  </button>

                  <button
                    className="min-h-10 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                    disabled={
                      extensionAction !== null ||
                      extensionResponseNote.trim()
                        .length < 2
                    }
                    onClick={() =>
                      void respondToExtension(
                        "decline"
                      )
                    }
                    type="button"
                  >
                    {extensionAction === "decline"
                      ? "Declining..."
                      : "Decline extension"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      {mentorship.status === "paused" && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-gray-700">
          <p className="break-words font-semibold">
            Mentorship paused
          </p>

          {mentorship.pause_reason && (
            <p className="mt-2 whitespace-pre-wrap">
              {mentorship.pause_reason}
            </p>
          )}

          {mentorship.paused_at && (
            <p className="mt-2 text-xs text-gray-500">
              Paused{" "}
              {formatDateTime(
                mentorship.paused_at
              )}
            </p>
          )}

          {canManagePauseResume ? (
            <button
              className="mt-4 min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={
                lifecycleAction !== null
              }
              onClick={() =>
                void runLifecycleAction(
                  "resume"
                )
              }
              type="button"
            >
              {lifecycleAction === "resume"
                ? "Resuming..."
                : "Resume mentorship"}
            </button>
          ) : (
            <p className="mt-4 text-sm text-gray-600">
              The mentor controls when this mentorship is resumed.
            </p>
          )}
        </div>
      )}

      {mentorship.status ===
        "completion_requested" && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-semibold">
            Completion requested
          </p>

          {mentorship.completion_request_note && (
            <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">
              {
                mentorship.completion_request_note
              }
            </p>
          )}

          {mentorship.completion_requested_at && (
            <p className="mt-2 text-xs text-gray-500">
              Requested{" "}
              {formatDateTime(
                mentorship.completion_requested_at
              )}
            </p>
          )}

          {completionRequestedByCurrentUser ? (
            <p className="mt-4 text-sm text-gray-600">
              Waiting for the other participant to respond.
            </p>
          ) : (
            <div className="mt-4 grid gap-3">
              <AutoResizeTextarea
                className="min-h-24 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                maxLength={2000}
                onChange={(event) =>
                  setCompletionResponseNote(
                    event.target.value
                  )
                }
                placeholder="Optional approval note, or required reason when declining."
                value={completionResponseNote}
              />

              <div className="flex flex-wrap gap-3">
                <button
                  className="min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={
                    lifecycleAction !== null
                  }
                  onClick={() =>
                    void runLifecycleAction(
                      "approve_completion"
                    )
                  }
                  type="button"
                >
                  Approve completion
                </button>

                <button
                  className="min-h-10 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                  disabled={
                    lifecycleAction !== null ||
                    completionResponseNote.trim()
                      .length < 2
                  }
                  onClick={() =>
                    void runLifecycleAction(
                      "decline_completion"
                    )
                  }
                  type="button"
                >
                  Decline completion
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!isTerminal &&
        mentorship.status !== "paused" &&
        mentorship.status !==
          "completion_requested" && (
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            {canManagePauseResume ? (
              <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
                <h3 className="break-words font-semibold">
                  Pause mentorship
                </h3>

                <AutoResizeTextarea
                  className="mt-3 min-h-24 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  maxLength={1000}
                  onChange={(event) =>
                    setPauseReason(
                      event.target.value
                    )
                  }
                  placeholder="Explain why the mentorship should be paused."
                  value={pauseReason}
                />

                <button
                  className="mt-3 min-h-10 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                  disabled={
                    lifecycleAction !== null ||
                    pauseReason.trim().length < 5
                  }
                  onClick={() =>
                    void runLifecycleAction(
                      "pause"
                    )
                  }
                  type="button"
                >
                  Pause mentorship
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="break-words font-semibold">
                  Pause mentorship
                </h3>

                <p className="mt-3 text-sm text-gray-600">
                  Only the mentor may pause this mentorship.
                </p>
              </div>
            )}

            <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
              <h3 className="break-words font-semibold">
                Request completion
              </h3>

              <AutoResizeTextarea
                className="mt-3 min-h-24 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                maxLength={2000}
                onChange={(event) =>
                  setCompletionRequestNote(
                    event.target.value
                  )
                }
                placeholder="Summarise why the mentorship is ready for completion."
                value={completionRequestNote}
              />

              {hasUnfinishedWork && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-gray-700">
                  <p className="break-words font-semibold">
                    Completion is not yet available
                  </p>

                  <p className="mt-1">
                    Complete or cancel all remaining work first.
                  </p>

                  <ul className="mt-2 list-inside list-disc text-sm text-gray-600">
                    {unfinishedMilestoneCount > 0 && (
                      <li>
                        {unfinishedMilestoneCount} unfinished{" "}
                        {unfinishedMilestoneCount === 1
                          ? "milestone"
                          : "milestones"}
                      </li>
                    )}

                    {unfinishedActionItemCount > 0 && (
                      <li>
                        {unfinishedActionItemCount} unfinished{" "}
                        {unfinishedActionItemCount === 1
                          ? "action item"
                          : "action items"}
                      </li>
                    )}
                  </ul>
                </div>
              )}

              <button
                className="mt-3 min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={
                  lifecycleAction !== null ||
                  hasUnfinishedWork ||
                  completionRequestNote.trim()
                    .length < 5
                }
                onClick={() =>
                  void runLifecycleAction(
                    "request_completion"
                  )
                }
                type="button"
              >
                Request completion
              </button>
            </div>
          </div>
        )}

      {!isTerminal && (
        <details className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <summary className="cursor-pointer text-sm font-semibold">
            End mentorship early
          </summary>

          <p className="mt-3 text-sm text-gray-600">
            This permanently closes the active mentorship while preserving its history.
          </p>

          <AutoResizeTextarea
            className="mt-3 min-h-24 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
            maxLength={2000}
            onChange={(event) =>
              setEarlyEndingReason(
                event.target.value
              )
            }
            placeholder="Provide a clear reason for ending the mentorship early."
            value={earlyEndingReason}
          />

          <button
            className="mt-3 min-h-10 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
            disabled={
              lifecycleAction !== null ||
              earlyEndingReason.trim().length <
                10
            }
            onClick={() =>
              void runLifecycleAction(
                "end_early"
              )
            }
            type="button"
          >
            End mentorship early
          </button>
        </details>
      )}

      {!isTerminal &&
        mentorship.status !==
          "extension_pending" && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="break-words font-semibold">
              Request extension
            </h3>

            {!isFixedDuration ? (
              <p className="mt-3 text-sm text-gray-600">
                Ongoing mentorships do not require an extension.
              </p>
            ) : !canRequestExtension ? (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-gray-700">
                <p className="break-words font-semibold">
                  Extension is not yet available
                </p>

                <p className="mt-1 text-gray-600">
                  An extension may only be requested within 30 days of the expected end date.
                </p>

                {extensionDaysRemaining !== null &&
                  extensionDaysRemaining > 30 && (
                    <p className="mt-2 text-xs text-gray-500">
                      {extensionDaysRemaining} days remain in the current term.
                    </p>
                  )}
              </div>
            ) : (
              <div className="mt-3 grid gap-3">
                <label className="grid gap-2 text-sm font-medium">
                  Requested term

                  <select
                    className="min-h-11 min-w-0 w-full rounded-xl border bg-white px-4 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                    onChange={(event) =>
                      setExtensionDuration(
                        event.target.value as MentorshipExtensionRequest["requested_duration"]
                      )
                    }
                    value={extensionDuration}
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

                <AutoResizeTextarea
                  className="min-h-24 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  maxLength={1000}
                  onChange={(event) =>
                    setExtensionReason(
                      event.target.value
                    )
                  }
                  placeholder="Explain why the mentorship should continue."
                  value={extensionReason}
                />

                <button
                  className="w-fit min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={
                    extensionAction !== null ||
                    extensionReason.trim().length <
                      10
                  }
                  onClick={() =>
                    void submitExtensionRequest()
                  }
                  type="button"
                >
                  {extensionAction === "request"
                    ? "Requesting..."
                    : "Request extension"}
                </button>
              </div>
            )}
          </div>
        )}

      {mentorship.status === "completed" && (
        <CompletionFeedbackPanel
          currentUserId={currentUserId}
          feedbackEntries={completionFeedback}
          feedbackText={completionFeedbackText}
          isMentee={currentUserId === mentorship.mentee_id}
          mentorRating={completionMentorRating}
          profileById={profileById}
          setFeedbackText={setCompletionFeedbackText}
          setMentorRating={setCompletionMentorRating}
          submitting={submittingCompletionFeedback}
          submitFeedback={submitCompletionFeedback}
          submitExistingRating={submitExistingMentorRating}
          updateReviewPublication={updateReviewPublication}
          isUpdatingReviewPublication={isUpdatingReviewPublication}
        />
      )}

      {isTerminal && (
        <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-gray-600">
          This mentorship is closed and retained as read-only history.
        </p>
      )}
    </section>
  );
}

function WorkboardPagination({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Record pagination" className="mt-4 flex flex-wrap items-center justify-between gap-2">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} className="min-h-10 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-40">Previous</button>
      <span className="text-xs text-gray-600" aria-live="polite">Page {page} of {pageCount} · {total} records</span>
      <button type="button" disabled={page >= pageCount} onClick={() => onChange(page + 1)} className="min-h-10 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-40">Next</button>
    </nav>
  );
}

function WorkSummaryCard({
  label,
  value,
  href,
}: {
  label: string;
  value: number;
  href: string;
}) {
  return (
    <Link href={href} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-blue-50 p-3 shadow-sm transition hover:border-blue-400 focus-visible:outline-2 focus-visible:outline-blue-600">
      <div className="flex items-center justify-between gap-2">
        <CycleSectionIcon title={label} />
        <span aria-hidden="true" className="text-lg leading-none text-blue-600">›</span>
      </div>
      <p className="text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      <p className="break-words text-xs font-medium leading-4 text-slate-600 sm:text-sm">{label}</p>
    </Link>
  );
}


function MilestoneList({
  linkedCounts,
  canManageMilestones,
  isReadOnly,
  milestones,
  updateMilestoneStatus,
  updatingMilestoneId,
}: {
  linkedCounts: LinkedCounts;
  canManageMilestones: boolean;
  isReadOnly: boolean;
  milestones: MentorshipMilestone[];
  updateMilestoneStatus: (
    milestone: MentorshipMilestone,
    nextStatus: MentorshipMilestone["status"]
  ) => Promise<void>;
  updatingMilestoneId: string | null;
}) {
  return (
    <section className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-slate-900 sm:text-xl">
        Milestones
      </h2>

      {!canManageMilestones &&
        !isReadOnly && (
          <p className="mt-2 text-sm text-gray-600">
            Milestones are created and managed by the mentor.
          </p>
        )}

      <div className="mt-4 space-y-3">
        {milestones.length === 0 ? (
          <EmptyState text="No milestones yet." />
        ) : (
          milestones.map((milestone) => {
            const { total: linkedTotal, finished: completedActionCount } = linkedCounts[milestone.id] ?? { total: 0, finished: 0 };
            const unfinishedActionCount = linkedTotal - completedActionCount;

            const isUpdating =
              updatingMilestoneId ===
              milestone.id;

            const canComplete =
              unfinishedActionCount === 0 &&
              (
                milestone.status ===
                  "in_progress" ||
                (
                  milestone.status ===
                    "planned" &&
                  linkedTotal > 0
                )
              );

            const canCancel =
              milestone.status !==
                "completed" &&
              unfinishedActionCount === 0;

            return (
              <article
                className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4"
                key={milestone.id}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div>
                    <h3 className="break-words font-semibold">
                      {milestone.title}
                    </h3>

                    {milestone.description && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">
                        {
                          milestone.description
                        }
                      </p>
                    )}

                    <div className="mt-3 space-y-1 text-xs text-gray-500">
                      {milestone.target_date && (
                        <p>
                          Target{" "}
                          {formatDate(
                            milestone.target_date
                          )}
                        </p>
                      )}

                      <p>
                        Linked action items:{" "}
                        {linkedTotal}
                      </p>

                      <p>
                        Finished action items:{" "}
                        {completedActionCount}/
                        {linkedTotal}
                      </p>

                      {unfinishedActionCount >
                        0 && (
                        <p>
                          Remaining action items:{" "}
                          {
                            unfinishedActionCount
                          }
                        </p>
                      )}
                    </div>
                  </div>

                  <span className={`h-fit w-fit rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${cycleStatusTone(milestone.status)}`}>
                    {formatStatus(
                      milestone.status
                    )}
                  </span>
                </div>

                {canManageMilestones && (
                  <div className="mt-4 flex flex-wrap gap-3">
                    {milestone.status ===
                    "planned" &&
                    !canComplete && (
                    <button
                      className="min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={isUpdating}
                      onClick={() =>
                        void updateMilestoneStatus(
                          milestone,
                          "in_progress"
                        )
                      }
                      type="button"
                    >
                      {isUpdating
                        ? "Starting..."
                        : "Start milestone"}
                    </button>
                  )}

                  {(
                    milestone.status ===
                      "in_progress" ||
                    milestone.status ===
                      "planned"
                  ) && (
                    <button
                      className="min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={
                        isUpdating ||
                        !canComplete
                      }
                      onClick={() =>
                        void updateMilestoneStatus(
                          milestone,
                          "completed"
                        )
                      }
                      title={
                        canComplete
                          ? undefined
                          : "Complete or cancel all linked action items first."
                      }
                      type="button"
                    >
                      {isUpdating
                        ? "Completing..."
                        : "Complete milestone"}
                    </button>
                  )}

                  {milestone.status !==
                    "completed" &&
                    milestone.status !==
                      "cancelled" && (
                      <button
                        className="min-h-10 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={
                          isUpdating ||
                          !canCancel
                        }
                        onClick={() =>
                          void updateMilestoneStatus(
                            milestone,
                            "cancelled"
                          )
                        }
                        title={
                          canCancel
                            ? undefined
                            : "Complete or cancel all linked action items first."
                        }
                        type="button"
                      >
                        Cancel milestone
                      </button>
                    )}
                  </div>
                )}

                {unfinishedActionCount > 0 &&
                  milestone.status ===
                    "in_progress" && (
                    <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-gray-600">
                      Complete or cancel the{" "}
                      {unfinishedActionCount} linked{" "}
                      {unfinishedActionCount === 1
                        ? "action item"
                        : "action items"}{" "}
                      before completing this milestone.
                    </p>
                  )}

                {milestone.status ===
                  "completed" &&
                  milestone.completed_at && (
                    <p className="mt-3 text-xs text-gray-500">
                      Completed{" "}
                      {formatDateTime(
                        milestone.completed_at
                      )}
                    </p>
                  )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

function ActionItemList({
  actionItems,
  currentUserId,
  milestoneById,
  profileById,
  selectedActionItem,
  setSelectedActionItemId,
  updateActionItemWorkflow,
  updatingActionItemId,
}: {
  actionItems: MentorshipActionItem[];
  currentUserId: string | null;
  milestoneById: Map<
    string,
    MilestoneOption
  >;
  profileById: Map<string, Profile>;
  selectedActionItem:
    | MentorshipActionItem
    | null;
  setSelectedActionItemId: (
    actionItemId: string | null
  ) => void;
  updateActionItemWorkflow: (
    item: MentorshipActionItem,
    changes: Partial<{
      status: MentorshipActionItem["status"];
      completion_summary: string | null;
      completion_rating: number | null;
      completion_review: string | null;
    }>,
    successMessage: string
  ) => Promise<void>;
  updatingActionItemId: string | null;
}) {
  const [
    completionSummary,
    setCompletionSummary,
  ] = useState("");

  const [reviewRating, setReviewRating] =
    useState("");

  const [reviewComment, setReviewComment] =
    useState("");

  const selectedItemId =
    selectedActionItem?.id ?? null;

  useEffect(() => {
    setCompletionSummary(
      selectedActionItem?.completion_summary ??
        ""
    );

    setReviewRating(
      selectedActionItem?.completion_rating
        ? String(
            selectedActionItem.completion_rating
          )
        : ""
    );

    setReviewComment(
      selectedActionItem?.completion_review ??
        ""
    );
  }, [selectedActionItem]);

  async function startActionItem(
    item: MentorshipActionItem
  ) {
    await updateActionItemWorkflow(
      item,
      {
        status: "in_progress",
      },
      "Action item moved to in progress."
    );
  }

  async function submitCompletion(
    event: FormEvent<HTMLFormElement>,
    item: MentorshipActionItem
  ) {
    event.preventDefault();

    const summary =
      completionSummary.trim();

    if (summary.length < 10) {
      return;
    }

    await updateActionItemWorkflow(
      item,
      {
        status: "awaiting_review",
        completion_summary: summary,
      },
      "Completion summary submitted for review."
    );
  }

  async function reviewCompletion(
    item: MentorshipActionItem,
    decision:
      | "completed"
      | "revision_requested"
  ) {
    const comment =
      reviewComment.trim();

    if (
      decision === "completed" &&
      !reviewRating
    ) {
      return;
    }

    if (
      decision === "revision_requested" &&
      comment.length < 2
    ) {
      return;
    }

    await updateActionItemWorkflow(
      item,
      {
        status: decision,
        completion_rating:
          decision === "completed"
            ? Number(reviewRating)
            : null,
        completion_review:
          comment || null,
      },
      decision === "completed"
        ? "Completion approved and rated."
        : "Revision requested."
    );
  }

  return (
    <section className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-slate-900 sm:text-xl">
        Action points
      </h2>

      <div className="mt-4 space-y-3">
        {actionItems.length === 0 ? (
          <EmptyState text="No action items yet." />
        ) : (
          actionItems.map((item) => {
            const assignee =
              profileById.get(item.assigned_to);

            const creator =
              profileById.get(item.created_by);

            const milestone =
              item.milestone_id
                ? milestoneById.get(
                    item.milestone_id
                  )
                : undefined;

            const isAssignedParticipant =
              currentUserId === item.assigned_to;

            const isCreator =
              currentUserId === item.created_by;

            const isSelected =
              selectedItemId === item.id;

            const isUpdating =
              updatingActionItemId === item.id;

            return (
              <article
                className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4"
                key={item.id}
              >
                <button
                  className="w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  aria-expanded={isSelected}
                  onClick={() =>
                    setSelectedActionItemId(
                      isSelected
                        ? null
                        : item.id
                    )
                  }
                  type="button"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <h3 className="break-words font-semibold">
                      {item.title}
                    </h3>

                    <span className={`h-fit w-fit rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${cycleStatusTone(item.status)}`}>
                      {formatStatus(item.status)}
                    </span>
                  </div>

                  {item.description && (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">
                      {item.description}
                    </p>
                  )}

                  <div className="mt-3 space-y-1 text-xs text-gray-500">
                    <p>
                      Assigned to{" "}
                      {assignee?.display_name ??
                        "Unavailable participant"}
                    </p>

                    <p>
                      Assigned by{" "}
                      {creator?.display_name ??
                        "Unavailable participant"}
                    </p>

                    <p>
                      Linked milestone:{" "}
                      {milestone?.title ??
                        "None"}
                    </p>

                    {item.due_date && (
                      <p>
                        Due{" "}
                        {formatDate(
                          item.due_date
                        )}
                      </p>
                    )}
                  </div>
                </button>

                {isSelected && (
                  <div className="mt-5 border-t pt-5">
                    {item.completion_summary && (
                      <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Completion summary
                        </p>

                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">
                          {
                            item.completion_summary
                          }
                        </p>

                        {item.completion_submitted_at && (
                          <p className="mt-3 text-xs text-gray-500">
                            Submitted{" "}
                            {formatDateTime(
                              item.completion_submitted_at
                            )}
                          </p>
                        )}
                      </div>
                    )}

                    {item.completion_review && (
                      <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Completion review
                        </p>

                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">
                          {
                            item.completion_review
                          }
                        </p>
                      </div>
                    )}

                    {item.completion_rating && (
                      <p className="mt-3 text-sm font-semibold">
                        Completion rating:{" "}
                        {item.completion_rating}/5
                      </p>
                    )}

                    {isAssignedParticipant &&
                      item.status === "open" && (
                        <button
                          className="mt-4 min-h-11 rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
                          disabled={isUpdating}
                          onClick={() =>
                            void startActionItem(
                              item
                            )
                          }
                          type="button"
                        >
                          {isUpdating
                            ? "Starting..."
                            : "Start action item"}
                        </button>
                      )}

                    {isAssignedParticipant &&
                      (
                        item.status ===
                          "in_progress" ||
                        item.status ===
                          "revision_requested"
                      ) && (
                        <form
                          className="mt-4 grid gap-3"
                          onSubmit={(event) =>
                            void submitCompletion(
                              event,
                              item
                            )
                          }
                        >
                          {item.status ===
                            "revision_requested" &&
                            item.completion_review && (
                              <p className="rounded-xl border p-3 text-sm text-gray-700">
                                Revision requested:{" "}
                                {
                                  item.completion_review
                                }
                              </p>
                            )}

                          <label className="grid gap-2 text-sm font-medium">
                            Completion summary

                            <AutoResizeTextarea
                              className="min-h-32 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                              disabled={isUpdating}
                              maxLength={5000}
                              minLength={10}
                              onChange={(event) =>
                                setCompletionSummary(
                                  event.target.value
                                )
                              }
                              placeholder="Summarise the work completed, outcome, supporting evidence and any follow-up needed."
                              required
                              value={
                                completionSummary
                              }
                            />
                          </label>

                          <button
                            className="min-h-11 w-fit rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
                            disabled={
                              isUpdating ||
                              completionSummary
                                .trim()
                                .length < 10
                            }
                            type="submit"
                          >
                            {isUpdating
                              ? "Submitting..."
                              : "Submit for review"}
                          </button>
                        </form>
                      )}

                    {item.status ===
                      "awaiting_review" &&
                      !isCreator && (
                        <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-gray-600">
                          This completion is awaiting
                          review by the participant who
                          assigned it.
                        </p>
                      )}

                    {isCreator &&
                      item.status ===
                        "awaiting_review" && (
                        <div className="mt-4 grid gap-3">
                          <label className="grid gap-2 text-sm font-medium">
                            Completion rating

                            <select
                              className="min-w-0 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal"
                              disabled={isUpdating}
                              onChange={(event) =>
                                setReviewRating(
                                  event.target.value
                                )
                              }
                              value={reviewRating}
                            >
                              <option value="">
                                Select rating
                              </option>

                              <option value="1">
                                1 — Unsatisfactory
                              </option>

                              <option value="2">
                                2 — Needs improvement
                              </option>

                              <option value="3">
                                3 — Satisfactory
                              </option>

                              <option value="4">
                                4 — Very good
                              </option>

                              <option value="5">
                                5 — Excellent
                              </option>
                            </select>
                          </label>

                          <label className="grid gap-2 text-sm font-medium">
                            Review comments

                            <AutoResizeTextarea
                              className="min-h-24 min-w-0 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-normal leading-6"
                              disabled={isUpdating}
                              maxLength={3000}
                              onChange={(event) =>
                                setReviewComment(
                                  event.target.value
                                )
                              }
                              placeholder="Add feedback, recognition or revision instructions."
                              value={reviewComment}
                            />
                          </label>

                          <div className="flex flex-wrap gap-3">
                            <button
                              className="min-h-11 rounded-xl bg-black px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
                              disabled={
                                isUpdating ||
                                !reviewRating
                              }
                              onClick={() =>
                                void reviewCompletion(
                                  item,
                                  "completed"
                                )
                              }
                              type="button"
                            >
                              Approve completion
                            </button>

                            <button
                              className="min-h-11 rounded-xl border border-blue-200 bg-white px-5 py-3 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                              disabled={
                                isUpdating ||
                                reviewComment
                                  .trim()
                                  .length < 2
                              }
                              onClick={() =>
                                void reviewCompletion(
                                  item,
                                  "revision_requested"
                                )
                              }
                              type="button"
                            >
                              Request revision
                            </button>
                          </div>
                        </div>
                      )}

                    {item.status ===
                      "completed" && (
                        <p className="mt-4 rounded-xl border p-3 text-sm font-medium text-gray-700">
                          This action item has been
                          reviewed and completed.
                        </p>
                      )}

                    {isUpdating && (
                      <p className="mt-3 text-xs text-gray-500">
                        Updating action item...
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

function WorkspaceList({
  title,
  items,
  emptyText,
}: {
  title: string;
  items: Array<{
    id: string;
    title: string;
    description: string | null;
    status: string;
    dateLabel: string | null;
  }>;
  emptyText: string;
}) {
  return (
    <section className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-slate-900 sm:text-xl">
        {title}
      </h2>

      <div className="mt-4 space-y-3">
        {items.length === 0 ? (
          <EmptyState text={emptyText} />
        ) : (
          items.map((item) => (
            <article
              className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4"
              key={item.id}
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <h3 className="break-words font-semibold">
                  {item.title}
                </h3>

                <span className={`h-fit w-fit rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${cycleStatusTone(item.status)}`}>
                  {item.status}
                </span>
              </div>

              {item.description && (
                <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">
                  {item.description}
                </p>
              )}

              {item.dateLabel && (
                <p className="mt-3 text-xs text-gray-500">
                  {item.dateLabel}
                </p>
              )}
            </article>
          ))
        )}
      </div>
    </section>
  );
}

function EmptyState({
  text,
}: {
  text: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-gradient-to-r from-sky-50 via-blue-50 to-slate-50 p-3 text-sm text-slate-600"><CycleSectionIcon title="Empty" /><p className="min-w-0 leading-snug">{text}</p></div>
  );
}

function cycleStatusTone(status: string) {
  if (["active", "completed", "accepted", "paid"].includes(status)) return "bg-emerald-50 text-emerald-700";
  if (status === "pending" || status === "extension_pending") return "bg-blue-100 text-blue-700";
  if (["paused", "ending", "completion_requested", "awaiting_review", "revision_requested"].includes(status)) return "bg-amber-50 text-amber-800";
  if (["open", "planned", "in_progress"].includes(status)) return "bg-blue-50 text-blue-700";
  return "bg-slate-100 text-slate-700";
}

function CycleSectionIcon({ title }: { title: string }) {
  const kind = title.toLowerCase();
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {kind.includes("participant") ? <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v1"/></>
        : kind.includes("agreement") ? <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></>
        : kind.includes("milestone") ? <><path d="M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0"/></>
        : kind.includes("action") ? <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 10 2 2 4-4M8 16h8"/></>
        : kind.includes("awaiting") ? <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>
        : kind.includes("finished") ? <><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></>
        : kind.includes("cycle") ? <><path d="M20 7a9 9 0 0 0-15-2L2 8m0-5v5h5M4 17a9 9 0 0 0 15 2l3-3m0 5v-5h-5"/></>
        : kind.includes("workboard") ? <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>
        : <><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 12h8"/></>}
    </svg>
  </span>;
}

function formatDuration(
  duration: Mentorship["agreed_duration"]
) {
  const labels: Record<
    Mentorship["agreed_duration"],
    string
  > = {
    "3_months": "3 months",
    "6_months": "6 months",
    "1_year": "1 year",
    ongoing: "Ongoing",
  };

  return labels[duration];
}

function formatFrequency(
  frequency: Mentorship["agreed_frequency"]
) {
  const labels: Record<
    Mentorship["agreed_frequency"],
    string
  > = {
    weekly: "Weekly",
    fortnightly: "Fortnightly",
    monthly: "Monthly",
    flexible: "Flexible",
  };

  return labels[frequency];
}

function formatStatus(value: string) {
  return value.replaceAll("_", " ");
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(
    undefined,
    {
      dateStyle: "medium",
    }
  ).format(
    new Date(`${value}T00:00:00`)
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(
    undefined,
    {
      dateStyle: "medium",
      timeStyle: "short",
    }
  ).format(new Date(value));
}

function getErrorMessage(error: unknown) {
  return safeErrorMessage(error, "Unable to complete this mentorship action.");
}