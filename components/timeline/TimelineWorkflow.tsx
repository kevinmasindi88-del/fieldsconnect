"use client";

import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { resolveTimelineAuthorProfiles } from "@/lib/timeline/visible-author-profiles";
import { FcLogoAvatar } from "@/components/branding/FcLogoAvatar";
import { ReportMenu } from "@/components/moderation/ReportMenu";
import { PostRichContent, MentionedText, extractFirstPostUrl, getExternalVideo, compressTimelineImage } from "@/components/timeline/PostRichContent";
import { MentionEditor, type MentionCandidate } from "@/components/timeline/MentionEditor";
import { PencilIcon, TrashIcon } from "@/components/timeline/ActionIcons";
import { PostReactionControl, type PostReactionType } from "@/components/timeline/PostReactionControl";
import {
  getActionErrorMessage,
  getMessageAlertClass,
} from "@/lib/action-errors";

type Profile = {
  id: string;
  display_name: string;
  role_type: string;
  field: string | null;
  avatar_url: string | null;
};

type Post = {
  id: string;
  author_id: string;
  body: string;
  visibility: "public" | "connections";
  created_at: string;
  edited_at: string | null;
  image_path: string | null;
  link_url: string | null;
};

type FcNewsPublication = {
  post_id: string;
  fc_news_id: string;
  title: string;
  published_at: string;
};

type Comment = {
  id: string;
  post_id: string;
  author_id: string;
  body: string;
  created_at: string;
};

type Reaction = {
  id: string;
  post_id: string;
  profile_id: string;
  reaction_type: string;
};

type CommentReaction = {
  id: string;
  comment_id: string;
  profile_id: string;
  reaction_type: string;
};

type PostMention = {
  post_id: string;
  mentioned_profile_id: string;
};

type CommentMention = {
  comment_id: string;
  mentioned_profile_id: string;
};

// Keep a short-lived account-scoped snapshot to make returning to the feed
// immediate. Realtime updates and an authenticated refresh still reconcile
// it with current visibility and content; nothing is saved across reloads.
type TimelineSnapshot = {
  userId: string;
  loadedAt: number;
  profiles: Profile[];
  posts: Post[];
  comments: Comment[];
  reactions: Reaction[];
  commentReactions: CommentReaction[];
  publications: FcNewsPublication[];
  postMentions: PostMention[];
  commentMentions: CommentMention[];
};
let timelineSnapshot: TimelineSnapshot | null = null;
const TIMELINE_CACHE_TTL_MS = 60_000;
const EMPTY_POST_REACTION_COUNTS: Record<PostReactionType, number> = {
  like: 0,
  love: 0,
  thanks: 0,
  applause: 0,
};

// Keep the separate video-link composer action restricted to known providers
// and supported media URL shapes; don't accept profiles or arbitrary pages.
function videoLinkProvider(raw: string): string | null {
  if (!raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
    const embedded = getExternalVideo(parsed.href);
    if (embedded) return embedded.provider;

    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (["vimeo.com", "www.vimeo.com"].includes(host) &&
        segments.length >= 2 && segments.length <= 6 &&
        segments.every((segment) => /^[a-zA-Z0-9_-]{1,100}$/.test(segment))) {
      return "Vimeo";
    }
    if (["fb.watch", "www.fb.watch"].includes(host) &&
        segments.length === 1 && /^[a-zA-Z0-9_-]{3,100}$/.test(segments[0])) {
      return "Facebook";
    }
    if (["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com"].includes(host) &&
        segments.length === 3 && segments[0] === "share" &&
        ["v", "r"].includes(segments[1]) &&
        /^[a-zA-Z0-9_-]{3,100}$/.test(segments[2])) {
      return "Facebook";
    }
    if (["vt.tiktok.com", "vm.tiktok.com"].includes(host) &&
        segments.length === 1 && /^[a-zA-Z0-9_-]{3,100}$/.test(segments[0])) {
      return "TikTok";
    }
  } catch {
    return null;
  }
  return null;
}

const postEmojis = [
  "😀",
  "😂",
  "😊",
  "😍",
  "🤔",
  "👏",
  "👍",
  "🔥",
  "🎉",
  "💡",
  "🚀",
  "❤️",
];


/**
 * Editing only changes the post text. Show the already-attached image without
 * reuploading it, using the same authorized Storage URL as the timeline card.
 */
function EditingPostImageThumbnail({ imagePath }: { imagePath: string }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setImageUrl(null);
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabaseBrowserClient();
    void supabase.storage.from("timeline-images").createSignedUrl(imagePath, 3600)
      .then(({ data, error }) => {
        if (active && !error) setImageUrl(data?.signedUrl ?? null);
      });
    return () => { active = false; };
  }, [imagePath]);

  return (
    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-white sm:h-24 sm:w-24">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt="Image attached to this post"
            loading="lazy"
            decoding="async"
            className="h-full w-full object-contain"
          />
        ) : (
          <svg aria-hidden="true" className="h-7 w-7 text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="m3 16 5-5 4 4 3-3 6 6" />
          </svg>
        )}
    </div>
  );
}

export function TimelineWorkflow() {
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const profilesRef = useRef<Profile[]>([]);
  const pendingAuthorIdsRef = useRef<Set<string>>(new Set());
  const [posts, setPosts] = useState<Post[]>([]);
  const [fcNewsPublications, setFcNewsPublications] =
    useState<FcNewsPublication[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [commentReactions, setCommentReactions] = useState<CommentReaction[]>([]);
  const [postMentions, setPostMentions] = useState<PostMention[]>([]);
  const [commentMentions, setCommentMentions] = useState<CommentMention[]>([]);
  const [postBody, setPostBody] = useState("");
  const [isVideoLinkOpen, setIsVideoLinkOpen] = useState(false);
  const [videoLinkDraft, setVideoLinkDraft] = useState("");
  const videoLink = videoLinkDraft.trim();
  const videoProvider = videoLinkProvider(videoLink);
  const videoLinkInvalid = Boolean(videoLink) && !videoProvider;
  const canSubmitPost = Boolean(postBody.trim() || videoProvider) && !videoLinkInvalid;
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [pendingImagePreview, setPendingImagePreview] = useState<string | null>(null);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [selectedMentions, setSelectedMentions] = useState<MentionCandidate[]>([]);
  const [commentMentionSelections, setCommentMentionSelections] = useState<Record<string, MentionCandidate[]>>({});
  const [visibility, setVisibility] = useState<"public" | "connections">("public");
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingPostBody, setEditingPostBody] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [reactingPostId, setReactingPostId] = useState<string | null>(null);
  const [reactingCommentId, setReactingCommentId] = useState<string | null>(null);
  const [relativeTimeNow, setRelativeTimeNow] =
    useState(() => Date.now());

  const profileById = useMemo(() => {
    return new Map(profiles.map((profile) => [profile.id, profile]));
  }, [profiles]);

  const reactionCountsByPost = useMemo(() => {
    const countsByPost = new Map<string, Record<PostReactionType, number>>();
    for (const item of reactions) {
      const type = item.reaction_type as PostReactionType;
      if (!Object.prototype.hasOwnProperty.call(EMPTY_POST_REACTION_COUNTS, type)) continue;
      let postCounts = countsByPost.get(item.post_id);
      if (!postCounts) {
        postCounts = { ...EMPTY_POST_REACTION_COUNTS };
        countsByPost.set(item.post_id, postCounts);
      }
      postCounts[type] += 1;
    }
    return countsByPost;
  }, [reactions]);

  const fcNewsPublicationByPostId = useMemo(() => {
    return new Map(
      fcNewsPublications.map((publication) => [
        publication.post_id,
        publication,
      ])
    );
  }, [fcNewsPublications]);

  async function refreshNewAuthorIdentities(authorIds: string[]) {
    const known = new Set(profilesRef.current.map((profile) => profile.id));
    const missing = [...new Set(authorIds)].filter(
      (id) => id && !known.has(id) && !pendingAuthorIdsRef.current.has(id)
    );
    if (missing.length === 0) return;

    missing.forEach((id) => pendingAuthorIdsRef.current.add(id));
    try {
      const discovered = await resolveTimelineAuthorProfiles([], missing);
      if (discovered.length > 0) {
        const byId = new Map(profilesRef.current.map((profile) => [profile.id, profile]));
        discovered.forEach((profile) => byId.set(profile.id, profile));
        const updated = [...byId.values()];
        profilesRef.current = updated;
        setProfiles(updated);
      }
    } finally {
      missing.forEach((id) => pendingAuthorIdsRef.current.delete(id));
    }
  }

  async function loadPosts() {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const [postResult, publicationResult, mentionResult] =
      await Promise.all([
        supabase
          .from("posts")
          .select("id, author_id, body, visibility, created_at, edited_at, image_path, link_url")
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
        supabase
          .from("fc_news_publications")
          .select("post_id, fc_news_id, title, published_at"),
        supabase
          .from("post_mentions")
          .select("post_id, mentioned_profile_id"),
      ]);

    if (postResult.error) {
      console.error("Unable to refresh timeline posts:", postResult.error);
      return;
    }

    if (publicationResult.error) {
      console.error("Unable to refresh FC News publications:", publicationResult.error);
      return;
    }

    if (mentionResult.error) {
      console.error("Unable to refresh post mentions:", mentionResult.error);
      return;
    }

    setPostMentions(
      (mentionResult.data ?? []) as PostMention[]
    );

    setFcNewsPublications(
      (publicationResult.data ?? []) as FcNewsPublication[]
    );

    setPosts((postResult.data ?? []) as Post[]);
    void refreshNewAuthorIdentities((postResult.data ?? []).map((post) => post.author_id));
  }

  async function loadFcNewsPublications() {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("fc_news_publications")
      .select("post_id, fc_news_id, title, published_at");

    if (error) {
      console.error("Unable to refresh FC News publications:", error);
      return;
    }

    setFcNewsPublications(
      (data ?? []) as FcNewsPublication[]
    );
  }

  async function loadComments() {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("comments")
      .select("id, post_id, author_id, body, created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Unable to refresh timeline comments:", error);
      return;
    }

    setComments((data ?? []) as Comment[]);
    void refreshNewAuthorIdentities((data ?? []).map((comment) => comment.author_id));
  }

  async function loadReactions() {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("reactions")
      .select("id, post_id, profile_id, reaction_type");

    if (error) {
      console.error("Unable to refresh post reactions:", error);
      return;
    }

    setReactions((data ?? []) as Reaction[]);
  }

  async function loadCommentReactions() {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const { data, error } = await supabase
      .from("comment_reactions")
      .select("id, comment_id, profile_id, reaction_type");

    if (error) {
      console.error("Unable to refresh comment reactions:", error);
      return;
    }

    setCommentReactions((data ?? []) as CommentReaction[]);
  }

  async function loadData() {
    setMessage(null);

    if (!isSupabaseConfigured()) {
      setMessage("Supabase is not configured yet. Timeline will work once environment variables are set.");
      setIsLoading(false);
      return;
    }

    try {
      const supabase = getSupabaseBrowserClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;

      const userId = sessionData.session?.user.id;
      if (!userId) {
        setMessage("Please log in before using the timeline.");
        setIsLoading(false);
        return;
      }

      setCurrentUserId(userId);

      if (
        timelineSnapshot?.userId === userId &&
        Date.now() - timelineSnapshot.loadedAt < TIMELINE_CACHE_TTL_MS
      ) {
        profilesRef.current = timelineSnapshot.profiles;
        setProfiles(timelineSnapshot.profiles);
        setPosts(timelineSnapshot.posts);
        setComments(timelineSnapshot.comments);
        setReactions(timelineSnapshot.reactions);
        setCommentReactions(timelineSnapshot.commentReactions);
        setFcNewsPublications(timelineSnapshot.publications);
        setPostMentions(timelineSnapshot.postMentions);
        setCommentMentions(timelineSnapshot.commentMentions);
        setIsLoading(false);
      }

      const [
        { data: profileData, error: profileError },
        { data: postData, error: postError },
        { data: commentData, error: commentError },
        { data: reactionData, error: reactionError },
        { data: commentReactionData, error: commentReactionError },
        { data: publicationData, error: publicationError },
        { data: postMentionData, error: postMentionError },
        { data: commentMentionData, error: commentMentionError },
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, display_name, role_type, field, avatar_url")
          .is("deleted_at", null),
        supabase
          .from("posts")
          .select("id, author_id, body, visibility, created_at, edited_at, image_path, link_url")
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
        supabase
          .from("comments")
          .select("id, post_id, author_id, body, created_at")
          .is("deleted_at", null)
          .order("created_at", { ascending: true }),
        supabase.from("reactions").select("id, post_id, profile_id, reaction_type"),
        supabase.from("comment_reactions").select("id, comment_id, profile_id, reaction_type"),
        supabase
          .from("fc_news_publications")
          .select("post_id, fc_news_id, title, published_at"),
        supabase
          .from("post_mentions")
          .select("post_id, mentioned_profile_id"),
        supabase
          .from("comment_mentions")
          .select("comment_id, mentioned_profile_id"),
      ]);

      if (profileError) throw profileError;
      if (postError) throw postError;
      if (commentError) throw commentError;
      if (reactionError) throw reactionError;
      if (commentReactionError) throw commentReactionError;
      if (publicationError) throw publicationError;
      if (postMentionError) throw postMentionError;
      if (commentMentionError) throw commentMentionError;

      const availableProfiles = (profileData ?? []) as Profile[];
      const availablePosts = (postData ?? []) as Post[];
      const availableComments = (commentData ?? []) as Comment[];
      const availableReactions = (reactionData ?? []) as Reaction[];
      const availableCommentReactions = (commentReactionData ?? []) as CommentReaction[];
      const availablePublications = (publicationData ?? []) as FcNewsPublication[];
      const availablePostMentions = (postMentionData ?? []) as PostMention[];
      const availableCommentMentions = (commentMentionData ?? []) as CommentMention[];

      // Render the feed as soon as its main queries return. Resolving
      // additional restricted identities for private-profile authors is a
      // separate step and must not hold all post media behind an extra RPC.
      profilesRef.current = availableProfiles;
      setProfiles(availableProfiles);
      setPosts(availablePosts);
      setComments(availableComments);
      setReactions(availableReactions);
      setCommentReactions(availableCommentReactions);
      setFcNewsPublications(availablePublications);
      setPostMentions(availablePostMentions);
      setCommentMentions(availableCommentMentions);
      setIsLoading(false);

      const authorProfiles = await resolveTimelineAuthorProfiles(
        availableProfiles,
        [
          ...availablePosts.map((post) => post.author_id),
          ...availableComments.map((comment) => comment.author_id),
        ]
      );
      profilesRef.current = authorProfiles;
      setProfiles(authorProfiles);

      timelineSnapshot = {
        userId,
        loadedAt: Date.now(),
        profiles: authorProfiles,
        posts: availablePosts,
        comments: availableComments,
        reactions: availableReactions,
        commentReactions: availableCommentReactions,
        publications: availablePublications,
        postMentions: availablePostMentions,
        commentMentions: availableCommentMentions,
      };
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load timeline.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    // Relative post ages do not need to rerender every media card each second.
    const intervalId = window.setInterval(() => {
      if (!document.hidden) setRelativeTimeNow(Date.now());
    }, 30_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    if (!currentUserId || !isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const channel = supabase
      .channel(`timeline-live:${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "posts",
        },
        () => {
          void loadPosts();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "comments",
        },
        () => {
          void loadComments();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "reactions",
        },
        () => {
          void loadReactions();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "comment_reactions",
        },
        () => {
          void loadCommentReactions();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "fc_news_publications",
        },
        () => {
          void loadFcNewsPublications();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId || !isSupabaseConfigured()) return;

    // Realtime channels above handle live activity. Keep only a lightweight
    // fallback refresh for browsers with unreliable websocket connections.
    // Never poll in background tabs.
    function refreshIfVisible() {
      if (document.hidden) return;
      void Promise.all([
        loadPosts(),
        loadComments(),
        loadReactions(),
        loadCommentReactions(),
      ]);
    }

    const intervalId = window.setInterval(refreshIfVisible, 60_000);
    document.addEventListener("visibilitychange", refreshIfVisible);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [currentUserId]);

  function updatePostText(next: string) {
    setPostBody(next);
    setSelectedMentions((current) =>
      current.filter((person) => next.includes(`@${person.display_name}`))
    );
  }

  function updateCommentText(postId: string, next: string) {
    setCommentDrafts((current) => ({ ...current, [postId]: next }));
    setCommentMentionSelections((current) => ({
      ...current,
      [postId]: (current[postId] ?? []).filter((person) =>
        next.includes(`@${person.display_name}`)
      ),
    }));
  }

  async function createPost(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentUserId || !canSubmitPost || !isSupabaseConfigured()) return;
    // Persist the video URL in the post body as well as link_url, so the
    // existing mention RPC and timeline preview path work without a migration.
    // A link-only post is allowed; a caption stays separate from the video.
    const postText = postBody.trim();
    const alreadyIncluded = videoLink && postText.includes(videoLink);
    const completeBody = videoLink && !alreadyIncluded
      ? [postText, videoLink].filter(Boolean).join("\n")
      : postText;
    setIsWorking(true);
    setMessage(null);
    const supabase = getSupabaseBrowserClient();
    let uploadedPath: string | null = null;
    let postCreated = false;
    try {
      if (pendingImage) {
        const compressed = await compressTimelineImage(pendingImage);
        uploadedPath = `${currentUserId}/${crypto.randomUUID()}.jpg`;
        const { error: uploadError } = await supabase.storage.from("timeline-images")
          .upload(uploadedPath, compressed, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw uploadError;
      }
      const { data: createdPostId, error } = await supabase.rpc("create_post_with_mentions", {
        post_body: completeBody,
        post_visibility: visibility,
        mentioned_profile_ids: selectedMentions.map((mention) => mention.profile_id),
      });
      if (error) throw error;
      postCreated = true;
      const url = videoLink || extractFirstPostUrl(completeBody);
      if (uploadedPath || url) {
        const { error: mediaError } = await supabase.from("posts")
          .update({ image_path: uploadedPath, link_url: url }).eq("id", createdPostId);
        if (mediaError) throw mediaError;
      }
      if (pendingImagePreview) URL.revokeObjectURL(pendingImagePreview);
      setPendingImage(null);
      setPendingImagePreview(null);
      setPostBody("");
      setVideoLinkDraft("");
      setIsVideoLinkOpen(false);
      setVisibility("public");
      setSelectedMentions([]);
      setIsEmojiPickerOpen(false);
      await loadData();
    } catch (error) {
      if (uploadedPath && !postCreated) {
        await supabase.storage.from("timeline-images").remove([uploadedPath]);
      }
      setMessage(postCreated ? "Post published, but its media could not be attached." : getActionErrorMessage(error, "create post"));
      if (postCreated) await loadData();
    } finally { setIsWorking(false); }
  }

  function selectPostImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (pendingImagePreview) URL.revokeObjectURL(pendingImagePreview);
    setPendingImagePreview(null);
    setPendingImage(null);
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      setMessage("Choose a JPEG, PNG or WebP under 12 MB.");
      return;
    }
    setMessage(null);
    setPendingImage(file);
    setPendingImagePreview(URL.createObjectURL(file));
  }

  async function sharePost(post: Post) {
    const url = `${window.location.origin}/post/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ title: "FieldsConnect post", url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage("Post link copied. Connections-only content remains restricted.");
      }
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") setMessage("Couldn't share this post.");
    }
  }

  async function setPostReaction(postId: string, choice: PostReactionType) {
    if (!currentUserId || !isSupabaseConfigured() || reactingPostId === postId) return;

    setReactingPostId(postId);
    setMessage(null);

    const existing = reactions.find(
      (reaction) => reaction.post_id === postId && reaction.profile_id === currentUserId
    );

    try {
      const supabase = getSupabaseBrowserClient();

      if (existing?.reaction_type === choice) {
        // Clicking the same reaction again removes it.
        setReactions((current) => current.filter((reaction) => reaction.id !== existing.id));

        const { error } = await supabase.from("reactions").delete().eq("id", existing.id);
        if (error) {
          setReactions((current) => [...current, existing]);
          throw error;
        }
      } else if (existing) {
        // Update in place: preserve one reaction per member and avoid repeated notifications.
        setReactions((current) => current.map((reaction) =>
          reaction.id === existing.id ? { ...reaction, reaction_type: choice } : reaction
        ));

        const { data: savedReaction, error } = await supabase
          .from("reactions")
          .update({ reaction_type: choice })
          .eq("id", existing.id)
          .eq("profile_id", currentUserId)
          .select("id, post_id, profile_id, reaction_type")
          .single();

        if (error) {
          setReactions((current) => current.map((reaction) =>
            reaction.id === existing.id ? existing : reaction
          ));
          throw error;
        }

        setReactions((current) => current.map((reaction) =>
          reaction.id === existing.id ? (savedReaction as Reaction) : reaction
        ));
      } else {
        const optimisticId = "optimistic-" + postId + "-" + currentUserId;
        const optimisticReaction: Reaction = {
          id: optimisticId,
          post_id: postId,
          profile_id: currentUserId,
          reaction_type: choice,
        };
        setReactions((current) => [...current, optimisticReaction]);

        // A reaction may already exist in the database while the local timeline
        // snapshot is stale. Resolve the unique (post_id, profile_id) conflict
        // atomically instead of attempting a second INSERT.
        const { data: createdReaction, error } = await supabase
          .from("reactions")
          .upsert(
            { post_id: postId, profile_id: currentUserId, reaction_type: choice },
            { onConflict: "post_id,profile_id" }
          )
          .select("id, post_id, profile_id, reaction_type")
          .single();

        if (error) {
          setReactions((current) =>
            current.filter((reaction) => reaction.id !== optimisticId)
          );
          throw error;
        }

        setReactions((current) => current.map((reaction) =>
          reaction.id === optimisticId ? (createdReaction as Reaction) : reaction
        ));

        const post = posts.find((item) => item.id === postId);
        if (post && post.author_id !== currentUserId) {
          const actor = profileById.get(currentUserId);
          const { error: notificationError } = await supabase.from("notifications").insert({
            recipient_id: post.author_id,
            actor_id: currentUserId,
            notification_type: "post_liked",
            entity_type: "post",
            entity_id: post.id,
            title: choice === "like" ? "Someone liked your post" : "Someone reacted to your post",
            body: (actor?.display_name ?? "Someone") +
              (choice === "like" ? " liked your post." : " reacted to your post."),
          });
          if (notificationError) console.error("Unable to create post-reaction notification:", notificationError);
        }
      }
    } catch (error) {
      setMessage(getActionErrorMessage(error, "update reaction"));
    } finally {
      setReactingPostId(null);
    }
  }

  async function toggleCommentLike(commentId: string) {
    if (
      !currentUserId ||
      !isSupabaseConfigured() ||
      reactingCommentId === commentId
    ) {
      return;
    }

    setReactingCommentId(commentId);
    setMessage(null);

    const existing = commentReactions.find(
      (reaction) =>
        reaction.comment_id === commentId &&
        reaction.profile_id === currentUserId
    );

    try {
      const supabase = getSupabaseBrowserClient();

      if (existing) {
        setCommentReactions((current) =>
          current.filter((reaction) => reaction.id !== existing.id)
        );

        const { error } = await supabase
          .from("comment_reactions")
          .delete()
          .eq("id", existing.id);

        if (error) {
          setCommentReactions((current) => [...current, existing]);
          throw error;
        }
      } else {
        const optimisticId = `optimistic-${commentId}-${currentUserId}`;

        const optimisticReaction: CommentReaction = {
          id: optimisticId,
          comment_id: commentId,
          profile_id: currentUserId,
          reaction_type: "like",
        };

        setCommentReactions((current) => [
          ...current,
          optimisticReaction,
        ]);

        const { data: createdReaction, error } = await supabase
          .from("comment_reactions")
          .insert({
            comment_id: commentId,
            profile_id: currentUserId,
            reaction_type: "like",
          })
          .select("id, comment_id, profile_id, reaction_type")
          .single();

        if (error) {
          setCommentReactions((current) =>
            current.filter((reaction) => reaction.id !== optimisticId)
          );
          throw error;
        }

        setCommentReactions((current) =>
          current.map((reaction) =>
            reaction.id === optimisticId
              ? (createdReaction as CommentReaction)
              : reaction
          )
        );
      }
    } catch (error) {
      setMessage(
        getActionErrorMessage(error, "update comment reaction")
      );
    } finally {
      setReactingCommentId(null);
    }
  }

  async function deleteOwnComment(commentId: string) {
    if (!currentUserId || !isSupabaseConfigured() || isWorking) return;
    if (!comments.some((comment) => comment.id === commentId && comment.author_id === currentUserId)) return;
    if (!window.confirm("Delete your comment?")) return;
    setIsWorking(true);
    setMessage(null);
    try {
      const { data: deleted, error } = await getSupabaseBrowserClient()
        .rpc("soft_delete_own_comment", { target_comment_id: commentId });
      if (error) throw error;
      if (!deleted) throw new Error("The comment was not deleted. It may have already been removed.");
      setComments((current) => current.filter((comment) => comment.id !== commentId));
      setCommentMentions((current) => current.filter((mention) => mention.comment_id !== commentId));
      setCommentReactions((current) => current.filter((reaction) => reaction.comment_id !== commentId));
    } catch (error) {
      setMessage(getActionErrorMessage(error, "delete comment"));
    } finally {
      setIsWorking(false);
    }
  }

  async function addComment(event: React.FormEvent<HTMLFormElement>, postId: string) {
    event.preventDefault();
    const body = commentDrafts[postId]?.trim();
    if (!currentUserId || !body || !isSupabaseConfigured()) return;

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();
      const { data: createdComment, error } = await supabase
        .from("comments")
        .insert({ post_id: postId, author_id: currentUserId, body })
        .select("id")
        .single();
      if (error) throw error;

      const mentions = (commentMentionSelections[postId] ?? [])
        .filter((person) => body.includes(`@${person.display_name}`))
        .slice(0, 10);
      let mentionWarning = false;
      if (mentions.length > 0) {
        const { error: mentionError } = await supabase
          .from("comment_mentions")
          .insert(mentions.map((person) => ({
            comment_id: createdComment.id,
            mentioned_profile_id: person.profile_id,
            mentioned_by: currentUserId,
          })));
        if (mentionError) {
          mentionWarning = true;
          console.error("Unable to persist comment mentions:", mentionError);
        }
      }

      const post = posts.find((item) => item.id === postId);
      if (post && post.author_id !== currentUserId) {
        const actor = profileById.get(currentUserId);
        const { error: notificationError } = await supabase.from("notifications").insert({
          recipient_id: post.author_id,
          actor_id: currentUserId,
          notification_type: "post_commented",
          entity_type: "comment",
          entity_id: createdComment.id,
          title: "New comment on your post",
          body: `${actor?.display_name ?? "Someone"} commented on your post.`,
        });
        if (notificationError) console.error("Unable to create post-comment notification:", notificationError);
      }

      setCommentDrafts((current) => ({ ...current, [postId]: "" }));
      setCommentMentionSelections((current) => ({ ...current, [postId]: [] }));
      await loadData();
      if (mentionWarning) setMessage("Your comment was posted, but some mentions could not be saved.");
    } catch (error) {
      setMessage(getActionErrorMessage(error, "add comment"));
    } finally {
      setIsWorking(false);
    }
  }

  function startEditingPost(post: Post) {
    setEditingPostId(post.id);
    setEditingPostBody(post.body);
    setMessage(null);
  }

  function cancelEditingPost() {
    setEditingPostId(null);
    setEditingPostBody("");
  }

  async function saveEditedPost(postId: string) {
    if (!currentUserId || !editingPostBody.trim() || !isSupabaseConfigured()) return;

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase
        .from("posts")
        .update({ body: editingPostBody.trim(), link_url: extractFirstPostUrl(editingPostBody), edited_at: new Date().toISOString() })
        .eq("id", postId)
        .eq("author_id", currentUserId);
      if (error) throw error;

      cancelEditingPost();
      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "edit post"));
    } finally {
      setIsWorking(false);
    }
  }

  function getPostComments(postId: string) {
    return comments.filter((comment) => comment.post_id === postId);
  }

  function getPostMentions(postId: string) {
    return postMentions
      .filter((mention) => mention.post_id === postId)
      .map((mention) =>
        profileById.get(mention.mentioned_profile_id)
      )
      .filter((profile): profile is Profile => Boolean(profile));
  }

  function getCommentLikeCount(commentId: string) {
    return commentReactions.filter((reaction) => reaction.comment_id === commentId).length;
  }

  function hasLikedComment(commentId: string) {
    return commentReactions.some(
      (reaction) => reaction.comment_id === commentId && reaction.profile_id === currentUserId
    );
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6 sm:gap-5 sm:px-6 sm:py-8">
      {message && <p className={getMessageAlertClass(message)}>{message}</p>}

      <form onSubmit={createPost} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="flex flex-col gap-2 text-sm font-semibold text-slate-900">
          What's new?
          <MentionEditor
            className="min-h-28 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            value={postBody}
            onChange={updatePostText}
            onSelect={(person, next) => {
              setPostBody(next);
              setSelectedMentions((current) =>
                current.some((p) => p.profile_id === person.profile_id)
                  ? current
                  : [...current, person]
              );
            }}
            mentionCount={selectedMentions.length}
            selectedMentions={selectedMentions}
            disabled={isWorking}
            placeholder="Share an update..."
          />
        </label>

        <div className={pendingImagePreview || isVideoLinkOpen || videoLink || extractFirstPostUrl(postBody) ? "flex flex-col gap-2" : "hidden"}>
          {pendingImagePreview && (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pendingImagePreview} alt="Image preview" className="h-24 w-28 rounded-lg border object-contain" />
              <button type="button" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm" onClick={() => {
                URL.revokeObjectURL(pendingImagePreview);
                setPendingImagePreview(null);
                setPendingImage(null);
              }}>Remove image</button>
            </div>
          )}
          {(isVideoLinkOpen || videoLink) && (
            <div id="timeline-video-link-field" className="flex flex-col gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3">
              <label htmlFor="timeline-video-url" className="text-xs font-medium text-gray-700">
                Video link
              </label>
              <div className="flex min-w-0 items-center gap-2">
                <input
                  id="timeline-video-url"
                  aria-label="Paste a video link"
                  type="url"
                  inputMode="url"
                  placeholder="Paste a video URL"
                  value={videoLinkDraft}
                  onChange={(event) => setVideoLinkDraft(event.target.value)}
                  disabled={isWorking}
                  aria-invalid={videoLinkInvalid}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={() => {
                    setVideoLinkDraft("");
                    setIsVideoLinkOpen(false);
                  }}
                  disabled={isWorking}
                  className="h-10 shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-gray-700 hover:bg-gray-100"
                >
                  Remove
                </button>
              </div>
              {videoLinkInvalid ? (
                <p className="text-xs text-red-700" role="alert">
                  Use a video URL from YouTube, Vimeo, TikTok, Instagram or Facebook.
                </p>
              ) : videoProvider ? (
                <p className="text-xs text-blue-700">
                  {videoProvider} video link attached. Preview will appear in your post.
                </p>
              ) : (
                <p className="text-xs text-gray-500">
                  Add a public video link; you can also include a caption above.
                </p>
              )}
            </div>
          )}
          {!videoLink && extractFirstPostUrl(postBody) && (
            <p className="break-words text-xs text-blue-700">
              {getExternalVideo(extractFirstPostUrl(postBody))
                ? "Video detected — viewers can play it here."
                : "Link detected — preview will appear where available."}
            </p>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 border-t border-slate-100 pt-3 sm:gap-2">
          <div className="relative shrink-0">
            <button
              aria-expanded={isEmojiPickerOpen}
              aria-label="Add emoji"
              className={[
                "inline-flex h-9 w-9 items-center justify-center rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2",
                isEmojiPickerOpen
                  ? "border-gray-950 bg-black text-white"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-200 hover:bg-blue-50",
              ].join(" ")}
              onClick={() => {
                setIsEmojiPickerOpen((current) => !current);
              }}
              title="Add emoji"
              type="button"
            >
              <svg
                aria-hidden="true"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  cx="12"
                  cy="12"
                  r="9"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <circle cx="9" cy="10" r="1" fill="currentColor" />
                <circle cx="15" cy="10" r="1" fill="currentColor" />
                <path
                  d="M8.5 14c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="1.8"
                />
              </svg>
            </button>

            {isEmojiPickerOpen && (
              <div className="absolute left-0 top-full z-20 mt-2 grid w-max max-w-[calc(100vw-3rem)] grid-cols-[repeat(6,2.25rem)] gap-1 rounded-xl border border-gray-200 bg-white p-2 shadow-lg sm:left-full sm:top-1/2 sm:ml-2 sm:mt-0 sm:-translate-y-1/2">
                {postEmojis.map((emoji) => (
                  <button
                    aria-label={`Add ${emoji}`}
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-xl transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    key={emoji}
                    onClick={() => {
                      setPostBody((current) => `${current}${emoji}`);
                      setIsEmojiPickerOpen(false);
                    }}
                    type="button"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
          <label
            aria-label="Add image"
            title="Add image"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 focus-within:ring-2 focus-within:ring-blue-600"
          >
            <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m3 16 5-5 4 4 3-3 6 6" />
            </svg>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={selectPostImage} disabled={isWorking} />
          </label>
          <button
            type="button"
            title="Add video link"
            aria-label="Add video link"
            aria-expanded={isVideoLinkOpen || Boolean(videoLink)}
            aria-controls="timeline-video-link-field"
            disabled={isWorking}
            onClick={() => setIsVideoLinkOpen((open) => videoLink ? true : !open)}
            className={[
              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50",
              isVideoLinkOpen || videoLink
                ? "border-blue-600 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50",
            ].join(" ")}
          >
            <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2.5" y="5" width="19" height="14" rx="2" />
              <path d="m10 9 5 3-5 3V9Z" />
            </svg>
          </button>
          <select
            aria-label="Post visibility"
            title="Post visibility"
            className="h-9 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 text-xs text-gray-800 sm:max-w-44 sm:px-3 sm:text-sm"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as "public" | "connections")}
            disabled={isWorking}
          >
            <option value="public">Public</option>
            <option value="connections">Connections only</option>
          </select>
          <button
            className="ml-auto h-9 shrink-0 rounded-xl bg-black px-3 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50 sm:px-5"
            disabled={!canSubmitPost || isWorking}
            type="submit"
          >
            Post
          </button>
        </div>
      </form>

      {isLoading ? (
        <p className="text-sm text-gray-600">Loading timeline...</p>
      ) : posts.length === 0 ? (
        <p className="rounded-xl bg-gradient-to-r from-sky-50 via-blue-50 to-slate-50 p-4 text-sm text-slate-600">No posts yet. Create the first timeline post.</p>
      ) : (
        posts.map((post) => {
          const author = profileById.get(post.author_id);
          const fcNewsPublication =
            fcNewsPublicationByPostId.get(post.id);
          const isFcNews = Boolean(fcNewsPublication);
          const postComments = getPostComments(post.id);
          const mentionedProfiles = getPostMentions(post.id);
          const ownPostReaction = reactions.find(
            (reaction) => reaction.post_id === post.id && reaction.profile_id === currentUserId
          );
          const selectedPostReaction = (ownPostReaction?.reaction_type ?? null) as PostReactionType | null;
          const isOwnPost = post.author_id === currentUserId;
          const isEditing = editingPostId === post.id;

          return (
            <article
              key={post.id}
              data-post-id={post.id}
              className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  {isFcNews ? (
                    <div className="flex min-w-0 items-center gap-3">
                      <FcLogoAvatar size={40} />
                      <div className="min-w-0">
                        <h2 className="break-words text-sm font-semibold leading-snug text-slate-900 sm:text-base">
                          FC News
                        </h2>
                        <p className="text-xs leading-snug text-gray-600 sm:text-sm">
                          Official FieldsConnect update ·{" "}
                          {formatPostAge(
                            post.created_at,
                            relativeTimeNow
                          )}
                        </p>
                      </div>
                    </div>
                  ) : author ? (
                    <Link className="flex min-w-0 items-center gap-2.5 rounded-xl hover:bg-slate-50" href={`/profile/${author.id}`}>
                      <ProfileAvatar avatarPath={author.avatar_url} displayName={author.display_name} size={40} />
                      <div className="min-w-0">
                        <h2 className="break-words text-sm font-semibold leading-snug text-slate-900 sm:text-base">
                          {author.display_name}
                        </h2>
                        <p className="text-xs leading-snug text-gray-600 sm:text-sm">
                          {[author.role_type, author.field]
                            .filter(Boolean)
                            .join(" - ") || "Profile"}{" "}
                          ·{" "}
                          {formatPostAge(
                            post.created_at,
                            relativeTimeNow
                          )}
                          {post.edited_at
                            ? " · Edited"
                            : ""}
                        </p>
                      </div>
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3">
                      <ProfileAvatar avatarPath={null} displayName={null} size={40} />
                      <div className="min-w-0">
                        <h2 className="break-words text-sm font-semibold leading-snug text-slate-900 sm:text-base">
                          Unknown profile
                        </h2>
                        <p className="text-xs leading-snug text-gray-600 sm:text-sm">
                          Profile ·{" "}
                          {formatPostAge(
                            post.created_at,
                            relativeTimeNow
                          )}
                          {post.edited_at
                            ? " · Edited"
                            : ""}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex shrink-0 items-center gap-1">
                    <span className={`w-fit rounded-full px-2.5 py-1 text-[11px] font-medium ${post.visibility === "connections" ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                      {post.visibility === "public" ? "Public" : "Connections"}
                    </span>
                    {isOwnPost && !isEditing && !isFcNews ? (
                      <details className="relative">
                        <summary
                          aria-label="Post options"
                          title="Post options"
                          className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full text-slate-600 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 [&::-webkit-details-marker]:hidden"
                        >
                          <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                            <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
                          </svg>
                        </summary>
                        <div className="absolute right-0 top-full z-30 mt-1 min-w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                          <button aria-label="Edit post" className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50" disabled={isWorking} onClick={() => startEditingPost(post)} type="button">
                            <PencilIcon className="h-4 w-4" /> Edit
                          </button>
                          <button aria-label="Delete post" className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-600" data-delete-post-button="true" data-post-id={post.id} type="button">
                            <TrashIcon className="h-4 w-4" /> Delete
                          </button>
                        </div>
                      </details>
                    ) : (
                      currentUserId && (
                        <ReportMenu
                          targetType="post"
                          targetId={post.id}
                          reportedUserId={post.author_id}
                          label="post"
                          menuAlign="left"
                          disabled={isWorking}
                        />
                      )
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="mt-4 flex flex-col gap-3">
                    <AutoResizeTextarea
                      aria-label="Edit post text"
                      className="min-h-28 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm"
                      value={editingPostBody}
                      onChange={(event) => setEditingPostBody(event.target.value)}
                      disabled={isWorking}
                    />
                    {post.image_path && (
                      <EditingPostImageThumbnail imagePath={post.image_path} />
                    )}
                    <div className="flex gap-2">
                      <button
                        className="min-h-10 rounded-xl bg-black px-3 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50"
                        disabled={!editingPostBody.trim() || isWorking}
                        onClick={() => saveEditedPost(post.id)}
                        type="button"
                      >
                        Save
                      </button>
                      <button
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm font-medium"
                        disabled={isWorking}
                        onClick={cancelEditingPost}
                        type="button"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {fcNewsPublication && (
                      <h3 className="mt-4 break-words text-base font-semibold leading-snug text-gray-950 sm:text-lg">
                        {fcNewsPublication.title}
                      </h3>
                    )}
                    <div className={fcNewsPublication ? "mt-2" : "mt-3"}>
                      <PostRichContent body={post.body} imagePath={post.image_path} linkUrl={post.link_url} mentionedProfiles={mentionedProfiles.map((person) => ({ id: person.id, display_name: person.display_name }))} />
                      {mentionedProfiles.some((person) => !post.body.includes(`@${person.display_name}`)) && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {mentionedProfiles.filter((person) => !post.body.includes(`@${person.display_name}`)).map((profile) => (
                            <Link key={profile.id} className="text-sm font-medium text-blue-700 hover:underline" href={`/profile/${profile.id}`}>@{profile.display_name}</Link>
                          ))}
                        </div>
                      )}
                    </div>

                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 gap-x-2 gap-y-1 border-t border-slate-100 pt-1.5">
                <PostReactionControl
                  counts={reactionCountsByPost.get(post.id) ?? EMPTY_POST_REACTION_COUNTS}
                  disabled={reactingPostId === post.id}
                  reaction={selectedPostReaction}
                  onReact={(choice) => void setPostReaction(post.id, choice)}
                />
                <button
                  type="button"
                  aria-label={`${expandedComments[post.id] ? "Hide" : "Show"} comments on post (${postComments.length})`}
                  aria-expanded={Boolean(expandedComments[post.id])}
                  aria-controls={`timeline-comments-${post.id}`}
                  title={expandedComments[post.id] ? "Hide comments" : "Show comments"}
                  onClick={() => setExpandedComments((current) => ({ ...current, [post.id]: !current[post.id] }))}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-gray-600 transition hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                >
                  <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 9.2 9.2 0 0 1-3.8-.8L3 21l1.8-5.2A8.5 8.5 0 1 1 20.5 11.5Z" />
                  </svg>
                  <span>{postComments.length}</span>
                </button>
                <button
                  type="button"
                  aria-label="Share post"
                  title="Share post"
                  onClick={() => void sharePost(post)}
                  className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-lg text-gray-600 transition hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                >
                  <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 16V3m0 0-4.5 4.5M12 3l4.5 4.5" />
                    <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
                  </svg>
                </button>
              </div>

              {expandedComments[post.id] && (
              <div id={`timeline-comments-${post.id}`} className="flex flex-col gap-3 border-t border-slate-100 pt-4">
                {postComments.map((comment) => {
                  const commenter = profileById.get(comment.author_id);
                  const commentLiked = hasLikedComment(comment.id);
                  const isOwnComment = comment.author_id === currentUserId;

                  return (
                    <div key={comment.id} id={`comment-${comment.id}`} className="flex min-w-0 scroll-mt-24 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3">
                      {commenter ? (
                        <Link className="shrink-0 rounded-full" href={`/profile/${commenter.id}`}>
                          <ProfileAvatar avatarPath={commenter.avatar_url} displayName={commenter.display_name} size={28} />
                        </Link>
                      ) : (
                        <ProfileAvatar avatarPath={null} displayName={null} size={28} />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            {commenter ? (
                              <div className="flex flex-wrap items-center gap-1 text-xs sm:text-sm">
                                <Link
                                  className="font-medium hover:underline"
                                  href={`/profile/${commenter.id}`}
                                >
                                  {commenter.display_name}
                                </Link>

                                <span className="text-gray-500">
                                  ·{" "}
                                  {formatPostAge(
                                    comment.created_at,
                                    relativeTimeNow
                                  )}
                                </span>
                              </div>
                            ) : (
                              <p className="text-xs font-medium sm:text-sm">
                                Unknown profile{" "}
                                <span className="font-normal text-gray-500">
                                  ·{" "}
                                  {formatPostAge(
                                    comment.created_at,
                                    relativeTimeNow
                                  )}
                                </span>
                              </p>
                            )}
                          </div>
                          {isOwnComment ? (
                            <button
                              type="button"
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 disabled:opacity-50"
                              disabled={isWorking}
                              onClick={() => void deleteOwnComment(comment.id)}
                              aria-label="Delete your comment"
                              title="Delete comment"
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
                          ) : currentUserId && (
                            <ReportMenu
                              targetType="comment"
                              targetId={comment.id}
                              reportedUserId={comment.author_id}
                              label="comment"
                              disabled={isWorking}
                            />
                          )}
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">
                          <MentionedText
                            text={comment.body}
                            mentions={commentMentions
                              .filter((tag) => tag.comment_id === comment.id)
                              .map((tag) => profileById.get(tag.mentioned_profile_id))
                              .filter((person): person is Profile => Boolean(person))
                              .map((person) => ({ id: person.id, display_name: person.display_name }))}
                          />
                        </p>
                        <button
                          aria-label={
                            commentLiked
                              ? "Unlike comment"
                              : "Like comment"
                          }
                          aria-pressed={commentLiked}
                          className={[
                            "mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50",
                            commentLiked
                              ? "border-blue-200 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700",
                          ].join(" ")}
                          disabled={reactingCommentId === comment.id}
                          onClick={() => toggleCommentLike(comment.id)}
                          title={commentLiked ? "Unlike" : "Like"}
                          type="button"
                        >
                          <svg
                            aria-hidden="true"
                            className="h-4 w-4"
                            fill={commentLiked ? "currentColor" : "none"}
                            viewBox="0 0 24 24"
                          >
                            <path
                              d="M7 10v10H4V10h3Zm4.2-7c.8 0 1.5.7 1.5 1.5v3.1h4.8c1.4 0 2.4 1.3 2 2.6l-2.1 7.3c-.3.9-1.1 1.5-2.1 1.5H9V9.7l2-4.7c.1-.3.2-.7.2-1V3Z"
                              stroke="currentColor"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="1.8"
                            />
                          </svg>

                          <span>{getCommentLikeCount(comment.id)}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}

                <form id={`timeline-comment-form-${post.id}`} onSubmit={(event) => addComment(event, post.id)} className="flex flex-col gap-3 sm:flex-row">
                  <MentionEditor
                    multiline={false}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm"
                    value={commentDrafts[post.id] ?? ""}
                    onChange={(next) => updateCommentText(post.id, next)}
                    onSelect={(person, next) => {
                      setCommentDrafts((current) => ({ ...current, [post.id]: next }));
                      setCommentMentionSelections((current) => ({
                        ...current,
                        [post.id]: (current[post.id] ?? []).some((p) => p.profile_id === person.profile_id)
                          ? current[post.id] : [...(current[post.id] ?? []), person],
                      }));
                    }}
                    mentionCount={(commentMentionSelections[post.id] ?? []).length}
                    selectedMentions={commentMentionSelections[post.id] ?? []}
                    disabled={isWorking}
                    placeholder="Write a comment..."
                  />
                  <button
                    className="min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50"
                    disabled={!commentDrafts[post.id]?.trim() || isWorking}
                    type="submit"
                  >
                    Comment
                  </button>
                </form>
              </div>
              )}
            </article>
          );
        })
      )}
    </section>
  );
}
function formatPostAge(
  createdAt: string,
  nowMs: number
) {
  const createdMs =
    new Date(createdAt).getTime();

  const elapsedSeconds = Math.max(
    0,
    Math.floor(
      (nowMs - createdMs) / 1000
    )
  );

  if (elapsedSeconds < 60) {
    return `${elapsedSeconds}s`;
  }

  const minutes = Math.floor(
    elapsedSeconds / 60
  );

  if (minutes < 60) {
    return `${minutes}m`;
  }

  const hours = Math.floor(
    minutes / 60
  );

  if (hours < 24) {
    return `${hours}h`;
  }

  const days = Math.floor(
    hours / 24
  );

  if (days < 7) {
    return `${days}d`;
  }

  if (days < 30) {
    return `${Math.floor(days / 7)}w`;
  }

  if (days < 365) {
    return `${Math.floor(days / 30)}mo`;
  }

  return `${Math.floor(days / 365)}y`;
}
