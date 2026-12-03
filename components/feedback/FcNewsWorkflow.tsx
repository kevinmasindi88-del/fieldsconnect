"use client";

import { OperationsCount, OperationsStatus } from "@/components/ui/OperationsIndicators";
import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PostRichContent, compressTimelineImage } from "@/components/timeline/PostRichContent";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/browser";

type PlatformRole =
  | "user"
  | "moderator"
  | "senior_moderator"
  | "admin";

type FcNewsStatus =
  | "draft"
  | "submitted_for_review"
  | "changes_requested"
  | "approved"
  | "published";

type FcNewsItem = {
  id: string;
  author_id: string;
  title: string;
  body: string;
  image_path: string | null;
  status: FcNewsStatus;
  reviewer_id: string | null;
  reviewer_comments: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  published_at: string | null;
  published_post_id: string | null;
  created_at: string;
  updated_at: string;
};

type Profile = {
  id: string;
  display_name: string;
};

type FcNewsWorkflowProps = {
  currentUserId: string | null;
  currentRole: PlatformRole;
  isActiveFcTeamMember: boolean;
  targetNewsId?: string;
};

function getErrorMessage(
  error: unknown,
  fallback: string
) {
  if (error instanceof Error) {
    return error.message;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message?: unknown }).message ===
      "string"
  ) {
    return (error as { message: string }).message;
  }

  return fallback;
}

function formatStatus(status: FcNewsStatus) {
  return status
    .split("_")
    .map(
      (word) =>
        word.charAt(0).toUpperCase() +
        word.slice(1)
    )
    .join(" ");
}

function formatDate(value: string | null) {
  if (!value) return null;

  return new Date(value).toLocaleString();
}

export function FcNewsWorkflow({
  currentUserId,
  currentRole,
  isActiveFcTeamMember,
  targetNewsId,
}: FcNewsWorkflowProps) {
  const router = useRouter();

  const [items, setItems] =
    useState<FcNewsItem[]>([]);

  const [profiles, setProfiles] =
    useState<Profile[]>([]);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  useEffect(() => {
    if (!imageFile) { setImagePreview(null); return; }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  function selectImage(file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      setMessage("Choose a JPG, PNG or WebP image up to 12 MB.");
      return;
    }
    setMessage(null);
    setImageFile(file);
  }

  async function uploadNewsImage() {
    if (!imageFile) return imagePath;
    if (!currentUserId) throw new Error("Sign in to attach an image.");
    const compressed = await compressTimelineImage(imageFile);
    const path = `${currentUserId}/${crypto.randomUUID()}.jpg`;
    const { error } = await getSupabaseBrowserClient().storage.from("timeline-images").upload(path, compressed, { contentType: "image/jpeg", upsert: false });
    if (error) throw error;
    return path;
  }

  const [editingId, setEditingId] =
    useState<string | null>(null);

  const [reviewComments, setReviewComments] =
    useState<Record<string, string>>({});

  const [message, setMessage] =
    useState<string | null>(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [isWorking, setIsWorking] =
    useState(false);

  const canReview =
    currentRole === "senior_moderator" ||
    currentRole === "admin" ||
    (currentRole === "moderator" && isActiveFcTeamMember);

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

  const authoredItems = useMemo(
    () =>
      items.filter(
        (item) =>
          item.author_id === currentUserId && (!targetNewsId || item.id === targetNewsId)
      ),
    [currentUserId, items, targetNewsId]
  );

  const reviewQueue = useMemo(
    () =>
      items.filter(
        (item) =>
          item.status === "submitted_for_review" && (!targetNewsId || (item.id === targetNewsId && item.author_id !== currentUserId))
      ),
    [items, targetNewsId, currentUserId]
  );

  async function loadNews(options?: {
    background?: boolean;
  }) {
    const background =
      options?.background ?? false;

    if (
      !isSupabaseConfigured() ||
      !currentUserId
    ) {
      setItems([]);
      setProfiles([]);
      setIsLoading(false);
      return;
    }

    if (!background) {
      setIsLoading(true);
    }

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { data, error } = await supabase
        .from("fc_news")
        .select(
          "id, author_id, title, body, image_path, status, reviewer_id, reviewer_comments, submitted_at, reviewed_at, approved_at, published_at, published_post_id, created_at, updated_at"
        )
        .order("created_at", {
          ascending: false,
        });

      if (error) throw error;

      const newsItems =
        (data ?? []) as FcNewsItem[];

      setItems(newsItems);

      const profileIds = Array.from(
        new Set(
          newsItems.flatMap((item) => [
            item.author_id,
            ...(item.reviewer_id
              ? [item.reviewer_id]
              : []),
          ])
        )
      );

      if (profileIds.length === 0) {
        setProfiles([]);
        return;
      }

      const profileResult = await supabase
        .from("profiles")
        .select("id, display_name")
        .in("id", profileIds)
        .is("deleted_at", null);

      if (profileResult.error) {
        throw profileResult.error;
      }

      setProfiles(
        (profileResult.data ?? []) as Profile[]
      );
    } catch (error) {
      setMessage(
        getErrorMessage(
          error,
          "Unable to load FC News."
        )
      );
    } finally {
      if (!background) {
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    void loadNews();
  }, [
    currentUserId,
    currentRole,
    isActiveFcTeamMember,
  ]);

  useEffect(() => {
    if (
      !currentUserId ||
      !isSupabaseConfigured()
    ) {
      return;
    }

    const supabase =
      getSupabaseBrowserClient();

    const channel = supabase
      .channel(
        `fc-news-editorial-live:${currentUserId}`
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "fc_news",
        },
        () => {
          void loadNews({
            background: true,
          });
        }
      )
      .subscribe();

    const intervalId =
      window.setInterval(() => {
        void loadNews({
          background: true,
        });
      }, 3000);

    return () => {
      window.clearInterval(intervalId);
      void supabase.removeChannel(channel);
    };
  }, [
    currentUserId,
    currentRole,
    isActiveFcTeamMember,
  ]);

  async function createNews(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();

    if (!trimmedTitle || !trimmedBody) {
      setMessage(
        "Enter both a title and FC News content."
      );
      return;
    }

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "create_fc_news_with_image",
        {
          news_title: trimmedTitle,
          news_body: trimmedBody,
          news_image_path: await uploadNewsImage(),
        }
      );

      if (error) throw error;

      setTitle("");
      setBody("");
      setImagePath(null);
      setImageFile(null);

      setMessage("FC News draft created.");

      await loadNews();
    } catch (error) {
      setMessage(
        getErrorMessage(
          error,
          "Unable to create FC News."
        )
      );
    } finally {
      setIsWorking(false);
    }
  }

  function beginEditing(item: FcNewsItem) {
    setEditingId(item.id);
    setTitle(item.title);
    setBody(item.body);
    setImagePath(item.image_path);
    setImageFile(null);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  function cancelEditing() {
    setEditingId(null);
    setTitle("");
    setBody("");
    setImagePath(null);
    setImageFile(null);
  }

  async function saveEdit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!editingId) return;

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();

    if (!trimmedTitle || !trimmedBody) {
      setMessage(
        "Enter both a title and FC News content."
      );
      return;
    }

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "update_fc_news_with_image",
        {
          news_id: editingId,
          news_title: trimmedTitle,
          news_body: trimmedBody,
          news_image_path: await uploadNewsImage(),
        }
      );

      if (error) throw error;

      cancelEditing();

      setMessage("FC News draft updated.");

      await loadNews();
    } catch (error) {
      setMessage(
        getErrorMessage(
          error,
          "Unable to update FC News."
        )
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function submitForReview(
    newsId: string
  ) {
    setIsWorking(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "submit_fc_news_for_review",
        {
          news_id: newsId,
        }
      );

      if (error) throw error;

      setMessage(
        "FC News submitted for review."
      );

      await loadNews();
    } catch (error) {
      setMessage(
        getErrorMessage(
          error,
          "Unable to submit FC News for review."
        )
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function reviewNews(
    newsId: string,
    approve: boolean
  ) {
    const comments =
      reviewComments[newsId]?.trim() ?? "";

    if (!approve && !comments) {
      setMessage(
        "Reviewer comments are required when returning FC News for changes."
      );
      return;
    }

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { error } = await supabase.rpc(
        "review_fc_news",
        {
          news_id: newsId,
          approve_news: approve,
          review_comments:
            comments || null,
        }
      );

      if (error) throw error;

      setReviewComments((current) => ({
        ...current,
        [newsId]: "",
      }));

      setMessage(
        approve
          ? "FC News approved."
          : "FC News returned to the author with comments."
      );

      await loadNews();
    } catch (error) {
      setMessage(
        getErrorMessage(
          error,
          "Unable to review FC News."
        )
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function publishNews(
    newsId: string
  ) {
    setIsWorking(true);
    setMessage(null);

    try {
      const supabase =
        getSupabaseBrowserClient();

      const { data, error } =
        await supabase.rpc(
          "publish_fc_news",
          {
            news_id: newsId,
          }
        );

      if (error) throw error;

      const postId =
        typeof data === "string"
          ? data
          : null;

      setMessage(
        "FC News has been posted to the timeline."
      );

      await loadNews();

      if (postId) {
        router.push(`/post/${postId}`);
      }
    } catch (error) {
      setMessage(
        getErrorMessage(
          error,
          "Unable to publish FC News."
        )
      );
    } finally {
      setIsWorking(false);
    }
  }

  if (
    !isActiveFcTeamMember &&
    !canReview
  ) {
    return null;
  }

  return (
    <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:gap-6 sm:p-6">
      <div className="rounded-xl bg-gradient-to-br from-blue-50 to-white p-3 sm:p-4">
        <p className="text-sm font-semibold text-blue-700">
          Official FieldsConnect updates
        </p>

        <h2 className="mt-1 text-lg font-semibold sm:text-xl">
          FC News
        </h2>

        <p className="mt-1 max-w-3xl text-sm leading-6 text-gray-600">
          Draft, review, approve and publish official
          FieldsConnect news. Public posts are shown as
          FC News rather than under the individual author.
        </p>
      </div>

      {targetNewsId && isLoading && <p role="status" className="text-sm text-slate-600">Loading announcement...</p>}
      {targetNewsId && !isLoading && !message && authoredItems.length === 0 && reviewQueue.length === 0 && <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">This announcement is no longer awaiting your review or is unavailable to your account.</p>}
      {message && (
        <p
          aria-live="polite"
          className="rounded-xl border bg-gray-50 p-3 text-sm text-gray-700"
        >
          {message}
        </p>
      )}

      {isActiveFcTeamMember && (!targetNewsId || editingId === targetNewsId) && (
        <form
          className="grid min-w-0 gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
          onSubmit={
            editingId
              ? saveEdit
              : createNews
          }
        >
          <div>
            <h3 className="break-words font-semibold">
              {editingId
                ? "Edit FC News"
                : "Create FC News"}
            </h3>


          </div>

          <div className="grid gap-2">
            {imagePreview ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={imagePreview} alt="FC News image preview" className="max-h-64 w-full rounded-xl border object-contain" />
            ) : imagePath ? <PostRichContent body="" imagePath={imagePath} /> : null}
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium border-slate-200 bg-white">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
                {imageFile || imagePath ? "Replace image" : "Add image"}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={isWorking} onChange={(event) => { selectImage(event.target.files?.[0]); event.target.value = ""; }} />
              </label>
              {(imageFile || imagePath) && <button type="button" className="rounded-xl border px-3 py-2 text-sm border-slate-200 bg-white" disabled={isWorking} onClick={() => { setImageFile(null); setImagePath(null); }}>Remove</button>}
            </div>
          </div>

          <label className="grid gap-2 text-sm font-medium">
            Title

            <input
              className="rounded-xl border px-4 py-3 font-normal outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
              disabled={isWorking}
              maxLength={160}
              onChange={(event) =>
                setTitle(event.target.value)
              }
              placeholder="FC News title"
              required
              value={title}
            />
          </label>

          <label className="grid gap-2 text-sm font-medium">
            News

            <AutoResizeTextarea
              className="min-h-40 resize-none rounded-xl border px-4 py-3 font-normal leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
              disabled={isWorking}
              maxLength={10000}
              onChange={(event) =>
                setBody(event.target.value)
              }
              placeholder="Write the official update..."
              required
              value={body}
            />
          </label>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <button
              className="min-h-11 w-full rounded-xl bg-gray-950 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto hover:bg-gray-800 transition"
              disabled={isWorking}
              type="submit"
            >
              {editingId
                ? "Save changes"
                : "Save draft"}
            </button>

            {editingId && (
              <button
                className="min-h-11 rounded-xl border px-5 py-3 text-sm font-semibold disabled:opacity-50"
                disabled={isWorking}
                onClick={cancelEditing}
                type="button"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {isActiveFcTeamMember && (!targetNewsId || authoredItems.length > 0) && (
        <section className="grid gap-3">
          <div>
            <h3 className="break-words font-semibold">
              My FC News<OperationsCount value={authoredItems.length} />
            </h3>

            <p className="mt-1 text-sm text-gray-600">
              Your drafts, review decisions and published
              updates.
            </p>
          </div>

          {isLoading ? (
            <p className="text-sm text-gray-600">
              Loading FC News...
            </p>
          ) : authoredItems.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-4 text-sm text-gray-600 bg-slate-50 border-slate-200">
              You have not created any FC News yet.
            </p>
          ) : (
            authoredItems.map((item) => (
              <details
                className="group box-border w-full min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
                key={item.id}
                open={targetNewsId === item.id ? true : undefined}
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 [&::-webkit-details-marker]:hidden">
                  <h4 className="min-w-0 break-words font-semibold">{item.title}</h4>
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 text-blue-700 transition-transform group-open:rotate-180">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </summary>
                <div className="mt-3 grid min-w-0 grid-cols-1 gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-gray-500">
                      Created{" "}
                      {formatDate(
                        item.created_at
                      )}
                    </p>
                  </div>

                  <OperationsStatus status={item.status}>{formatStatus(item.status)}</OperationsStatus>
                </div>

                {item.image_path && <PostRichContent body="" imagePath={item.image_path} />}

                <p className="whitespace-pre-wrap text-sm leading-6 text-gray-700">
                  {item.body}
                </p>

                {item.reviewer_comments && (
                  <div className="rounded-xl bg-amber-50 p-3 text-sm text-gray-800">
                    <p className="break-words font-semibold">
                      Reviewer comments
                    </p>

                    <p className="mt-1 whitespace-pre-wrap">
                      {item.reviewer_comments}
                    </p>

                    {item.reviewer_id && (
                      <p className="mt-2 text-xs text-gray-600">
                        Reviewed by{" "}
                        {profileById.get(
                          item.reviewer_id
                        )?.display_name ??
                          "Reviewer"}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {[
                    "draft",
                    "changes_requested",
                  ].includes(
                    item.status
                  ) && (
                    <>
                      <button
                        className="min-h-11 w-full rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50 sm:w-auto border-slate-200 bg-white"
                        disabled={isWorking}
                        onClick={() =>
                          beginEditing(item)
                        }
                        type="button"
                      >
                        Edit
                      </button>

                      <button
                        className="min-h-11 w-full rounded-xl bg-gray-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto hover:bg-gray-800 transition"
                        disabled={isWorking}
                        onClick={() =>
                          void submitForReview(
                            item.id
                          )
                        }
                        type="button"
                      >
                        Submit for review
                      </button>
                    </>
                  )}

                  {item.status ===
                    "approved" && (
                    <button
                      className="min-h-11 w-full rounded-xl bg-gray-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto hover:bg-gray-800 transition"
                      disabled={isWorking}
                      onClick={() =>
                        void publishNews(
                          item.id
                        )
                      }
                      type="button"
                    >
                      Post
                    </button>
                  )}

                  {item.status ===
                    "submitted_for_review" && (
                    <p className="text-sm text-gray-600">
                      Awaiting review.
                    </p>
                  )}

                  {item.status ===
                    "published" &&
                    item.published_post_id && (
                      <button
                        className="min-h-11 w-full rounded-xl border px-4 py-2 text-sm font-semibold sm:w-auto border-slate-200 bg-white"
                        onClick={() =>
                          router.push(
                            `/post/${item.published_post_id}`
                          )
                        }
                        type="button"
                      >
                        View post
                      </button>
                    )}
                </div>
                </div>
              </details>
            ))
          )}
        </section>
      )}

      {canReview && (!targetNewsId || reviewQueue.length > 0) && (
        <section className="grid gap-3">
          <div>
            <h3 className="break-words font-semibold">
              FC News review queue<OperationsCount value={reviewQueue.length} />
            </h3>

            <p className="mt-1 text-sm text-gray-600">
              Approve submitted FC News or return it
              to the author with required comments.
            </p>
          </div>

          {isLoading ? (
            <p className="text-sm text-gray-600">
              Loading review queue...
            </p>
          ) : reviewQueue.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-4 text-sm text-gray-600 bg-slate-50 border-slate-200">
              No FC News is awaiting review.
            </p>
          ) : (
            reviewQueue.map((item) => {
              const isOwnSubmission =
                item.author_id ===
                currentUserId;

              return (
                <article
                  className="grid min-w-0 gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
                  key={item.id}
                >
                  <div>
                    <h4 className="break-words font-semibold">
                      {item.title}
                    </h4>

                    <p className="mt-1 text-xs text-gray-500">
                      Author:{" "}
                      {profileById.get(
                        item.author_id
                      )?.display_name ??
                        "FC Team member"}
                    </p>

                    {item.submitted_at && (
                      <p className="mt-1 text-xs text-gray-500">
                        Submitted{" "}
                        {formatDate(
                          item.submitted_at
                        )}
                      </p>
                    )}
                  </div>

                  {item.image_path && <PostRichContent body="" imagePath={item.image_path} />}

                  <p className="whitespace-pre-wrap text-sm leading-6 text-gray-700">
                    {item.body}
                  </p>

                  {isOwnSubmission ? (
                    <p className="rounded-xl bg-gray-50 p-3 text-sm text-gray-600">
                      You cannot review your own FC News submission.
                    </p>
                  ) : (
                    <>
                      <label className="grid gap-2 text-sm font-medium">
                        Review comments

                        <AutoResizeTextarea
                          className="min-h-24 resize-none rounded-xl border px-4 py-3 font-normal leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                          disabled={isWorking}
                          maxLength={5000}
                          onChange={(
                            event
                          ) =>
                            setReviewComments(
                              (
                                current
                              ) => ({
                                ...current,
                                [item.id]:
                                  event
                                    .target
                                    .value,
                              })
                            )
                          }
                          placeholder="Required when returning for changes; optional when approving."
                          value={
                            reviewComments[
                              item.id
                            ] ?? ""
                          }
                        />
                      </label>

                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        <button
                          className="min-h-11 w-full rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50 sm:w-auto border-slate-200 bg-white"
                          disabled={isWorking}
                          onClick={() =>
                            void reviewNews(
                              item.id,
                              false
                            )
                          }
                          type="button"
                        >
                          Return with comments
                        </button>

                        <button
                          className="min-h-11 w-full rounded-xl bg-gray-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto hover:bg-gray-800 transition"
                          disabled={isWorking}
                          onClick={() =>
                            void reviewNews(
                              item.id,
                              true
                            )
                          }
                          type="button"
                        >
                          Approve
                        </button>
                      </div>
                    </>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}
    </section>
  );
}
