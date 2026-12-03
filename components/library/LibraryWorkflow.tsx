"use client";

import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import { useEffect, useId, useMemo, useState } from "react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";
import { ReportMenu } from "@/components/moderation/ReportMenu";

import {
  getActionErrorMessage,
  getMessageAlertClass,
} from "@/lib/action-errors";

const LIBRARY_TITLE_MIN_LENGTH = 3;
const LIBRARY_TITLE_MAX_LENGTH = 200;

const STORAGE_BUCKET = "library-documents";
const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024;

type Profile = {
  id: string;
  display_name: string;
  role_type: string;
  field: string | null;
};

type LibraryDocument = {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;

  resource_type: "uploaded_file" | "external_link";

  file_name: string | null;
  file_size_bytes: number | null;
  mime_type: string | null;
  storage_bucket: string | null;
  storage_path: string | null;

  external_url: string | null;
  source_title: string | null;
  source_publisher: string | null;
  source_accessed_on: string | null;
  link_access_confirmed: boolean;

  visibility: "public" | "connections";
  is_published: boolean;
  created_at: string;
};

type RecencyFilter = "all" | "7" | "30" | "90";

// A recently visited Library can show its latest known permitted items
// immediately while authenticated queries revalidate the page. Nothing
// is persisted to localStorage, and each snapshot is tied to one account.
type LibrarySnapshot = {
  userId: string;
  loadedAt: number;
  profiles: Profile[];
  documents: LibraryDocument[];
};
let librarySnapshot: LibrarySnapshot | null = null;
const LIBRARY_CACHE_TTL_MS = 60_000;

export function LibraryWorkflow() {
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [documents, setDocuments] = useState<LibraryDocument[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"public" | "connections">("connections");
  const [isPublished, setIsPublished] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [resourceType, setResourceType] =
    useState<"uploaded_file" | "external_link">(
      "uploaded_file"
    );

  const [externalUrl, setExternalUrl] = useState("");
  const [sourceTitle, setSourceTitle] = useState("");
  const [sourcePublisher, setSourcePublisher] =
    useState("");

  const [
    noAccessRestrictionBypassConfirmed,
    setNoAccessRestrictionBypassConfirmed,
  ] = useState(false);

  const [rightsBasis, setRightsBasis] = useState("");
  const [sourceAttribution, setSourceAttribution] = useState("");

  const [
    licencePermissionDetails,
    setLicencePermissionDetails,
  ] = useState("");

  const [
    statutoryExceptionExplanation,
    setStatutoryExceptionExplanation,
  ] = useState("");

  const [privacyConfirmed, setPrivacyConfirmed] =
    useState(false);

  const [uploaderDeclarationConfirmed, setUploaderDeclarationConfirmed] =
    useState(false);

  const [accuracyConfirmed, setAccuracyConfirmed] =
    useState(false);
  const [librarySearch, setLibrarySearch] = useState("");
  const [fieldFilter, setFieldFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [recencyFilter, setRecencyFilter] = useState<RecencyFilter>("all");
  const [isResultListOpen, setIsResultListOpen] = useState(false);
  const [hasSearchedLibrary, setHasSearchedLibrary] = useState(false);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);

  const profileById = useMemo(() => {
    return new Map(profiles.map((profile) => [profile.id, profile]));
  }, [profiles]);

  const ownDocuments = documents.filter((document) => document.owner_id === currentUserId);
  const publishedDocuments = documents.filter(
    (document) => document.owner_id !== currentUserId && document.is_published && document.visibility === "public"
  );

  const availableFields = useMemo(() => {
    const fields = new Set<string>();

    for (const document of publishedDocuments) {
      const field = profileById.get(document.owner_id)?.field;
      if (field) fields.add(field);
    }

    return Array.from(fields).sort((left, right) => left.localeCompare(right));
  }, [profileById, publishedDocuments]);

  const availableRoles = useMemo(() => {
    const roles = new Set<string>();

    for (const document of publishedDocuments) {
      const role = profileById.get(document.owner_id)?.role_type;
      if (role) roles.add(role);
    }

    return Array.from(roles).sort((left, right) => left.localeCompare(right));
  }, [profileById, publishedDocuments]);

  const hasLibrarySearchCriteria =
    librarySearch.trim().length > 0 ||
    fieldFilter !== "all" ||
    roleFilter !== "all" ||
    recencyFilter !== "all";

  const filteredPublishedDocuments = useMemo(() => {
    const searchTerm = librarySearch.trim().toLowerCase();
    const now = Date.now();

    return publishedDocuments.filter((document) => {
      const owner = profileById.get(document.owner_id);
      const searchableText = [
        document.title,
        document.description,
        document.file_name,
        owner?.display_name,
        owner?.field,
        owner?.role_type,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesSearch = !searchTerm || searchableText.includes(searchTerm);
      const matchesField = fieldFilter === "all" || owner?.field === fieldFilter;
      const matchesRole = roleFilter === "all" || owner?.role_type === roleFilter;
      const matchesRecency =
        recencyFilter === "all" || now - new Date(document.created_at).getTime() <= Number(recencyFilter) * 24 * 60 * 60 * 1000;

      return matchesSearch && matchesField && matchesRole && matchesRecency;
    });
  }, [fieldFilter, librarySearch, profileById, publishedDocuments, recencyFilter, roleFilter]);

  const visibleLibraryResults = hasSearchedLibrary ? filteredPublishedDocuments : [];
  const selectedResult =
    hasSearchedLibrary && selectedResultId
      ? visibleLibraryResults.find((document) => document.id === selectedResultId) ?? null
      : null;

  async function loadData() {
    setMessage(null);

    if (!isSupabaseConfigured()) {
      setMessage("Supabase is not configured yet. Library uploads will work once environment variables are set.");
      setIsLoading(false);
      return;
    }

    try {
      const supabase = getSupabaseBrowserClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const userId = sessionData.session?.user.id;

      if (!userId) {
        setMessage("Please log in before using the library.");
        setIsLoading(false);
        return;
      }

      setCurrentUserId(userId);

      if (
        librarySnapshot?.userId === userId &&
        Date.now() - librarySnapshot.loadedAt < LIBRARY_CACHE_TTL_MS
      ) {
        setProfiles(librarySnapshot.profiles);
        setDocuments(librarySnapshot.documents);
        setIsLoading(false);
      }

      const [
        { data: profileData, error: profileError },
        { data: documentData, error: documentError },
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, display_name, role_type, field")
          .is("deleted_at", null),
        supabase
          .from("library_documents")
          .select(
            "id, owner_id, title, description, resource_type, file_name, file_size_bytes, mime_type, storage_bucket, storage_path, external_url, source_title, source_publisher, source_accessed_on, link_access_confirmed, visibility, is_published, created_at"
          )
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
      ]);

      if (profileError) throw profileError;
      if (documentError) throw documentError;

      const loadedProfiles = (profileData ?? []) as Profile[];
      const loadedDocuments = (documentData ?? []) as LibraryDocument[];
      librarySnapshot = {
        userId,
        loadedAt: Date.now(),
        profiles: loadedProfiles,
        documents: loadedDocuments,
      };
      setProfiles(loadedProfiles);
      setDocuments(loadedDocuments);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load library.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    const supabase = getSupabaseBrowserClient();

    const channel = supabase
      .channel("library-resource-events")
      .on(
        "broadcast",
        {
          event: "resource-removed",
        },
        ({ payload }) => {
          const resourceId =
            typeof payload?.resourceId === "string"
              ? payload.resourceId
              : null;

          if (!resourceId) return;

          setDocuments((currentDocuments) =>
            currentDocuments.filter(
              (document) => document.id !== resourceId
            )
          );

          setSelectedResultId((currentId) =>
            currentId === resourceId ? null : currentId
          );
        }
      )
      .on(
        "broadcast",
        {
          event: "resource-visibility-changed",
        },
        () => {
          void loadData();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    setSelectedResultId(null);
  }, [fieldFilter, librarySearch, recencyFilter, roleFilter]);

  async function uploadDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      !currentUserId ||
      !title.trim() ||
      !isSupabaseConfigured()
    ) {
      return;
    }

    if (
      resourceType === "uploaded_file" &&
      !selectedFile
    ) {
      setMessage("Select a file to upload.");
      return;
    }

    if (resourceType === "external_link") {
      const cleanedUrl = externalUrl.trim();

      if (!cleanedUrl.startsWith("https://")) {
        setMessage(
          "Enter a secure HTTPS link."
        );
        return;
      }

      if (sourceTitle.trim().length < 3) {
        setMessage(
          "Enter the original page or resource title."
        );
        return;
      }

      if (sourcePublisher.trim().length < 2) {
        setMessage(
          "Enter the author, organisation or publisher."
        );
        return;
      }

      if (!noAccessRestrictionBypassConfirmed) {
        setMessage(
          "Confirm that the link does not bypass a login, paywall or technical restriction."
        );
        return;
      }

      if (!privacyConfirmed || !accuracyConfirmed) {
        setMessage(
          "Complete all required online-resource declarations."
        );
        return;
      }

      setIsWorking(true);
      setMessage(null);

      try {
        const supabase = getSupabaseBrowserClient();

        const { error } = await supabase.rpc(
          "create_library_external_link",
          {
            resource_title: title.trim(),
            resource_description:
              description.trim() || null,
            resource_external_url: cleanedUrl,
            resource_source_title:
              sourceTitle.trim(),
            resource_source_publisher:
              sourcePublisher.trim(),
            resource_visibility: visibility,
            publish_now: isPublished,
            no_access_restriction_bypass_confirmed:
              noAccessRestrictionBypassConfirmed,
            privacy_confirmed: privacyConfirmed,
            accuracy_confirmed: accuracyConfirmed,
          }
        );

        if (error) throw error;

        setTitle("");
        setDescription("");
        setVisibility("connections");
        setIsPublished(false);

        setExternalUrl("");
        setSourceTitle("");
        setSourcePublisher("");

        setNoAccessRestrictionBypassConfirmed(false);
        setPrivacyConfirmed(false);
        setAccuracyConfirmed(false);

        setMessage("Online resource shared.");
        await loadData();
      } catch (error) {
        setMessage(
          getActionErrorMessage(
            error,
            "share online resource"
          )
        );
      } finally {
        setIsWorking(false);
      }

      return;
    }

    if (!selectedFile) {
      setMessage("Select a file to upload.");
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
      setMessage("File is too large. Maximum file size is 8 MB.");
      return;
    }

    if (!rightsBasis) {
      setMessage(
        "Select the legal basis for sharing this resource."
      );
      return;
    }

    if (
      rightsBasis !== "original_owner" &&
      sourceAttribution.trim().length < 3
    ) {
      setMessage(
        "Provide the source and attribution for this resource."
      );
      return;
    }

    if (
      [
        "written_permission",
        "open_licence",
      ].includes(rightsBasis) &&
      licencePermissionDetails.trim().length < 3
    ) {
      setMessage(
        "Provide the applicable permission or licence details."
      );
      return;
    }

    if (
      rightsBasis === "statutory_exception" &&
      statutoryExceptionExplanation.trim().length < 10
    ) {
      setMessage(
        "Explain the legal exception relied upon."
      );
      return;
    }

    if (!uploaderDeclarationConfirmed) {
      setMessage(
        "Confirm the uploader declaration."
      );
      return;
    }

    setIsWorking(true);
    setMessage(null);

    const supabase = getSupabaseBrowserClient();
    const safeFileName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${currentUserId}/${crypto.randomUUID()}-${safeFileName}`;

    try {
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, selectedFile, {
          cacheControl: "3600",
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { error: insertError } = await supabase.rpc(
        "create_library_document_with_declaration",
        {
          document_title: title.trim(),
          document_description:
            description.trim() || null,
          original_file_name: selectedFile.name,
          document_file_size_bytes: selectedFile.size,
          document_mime_type:
            selectedFile.type ||
            "application/octet-stream",
          document_storage_bucket: STORAGE_BUCKET,
          document_storage_path: storagePath,
          document_visibility: visibility,
          publish_now: isPublished,

          declared_rights_basis: rightsBasis,
          declared_source_attribution:
            sourceAttribution.trim() || null,
          declared_licence_permission_details:
            licencePermissionDetails.trim() || null,
          declared_statutory_exception_explanation:
            statutoryExceptionExplanation.trim() || null,

          declared_privacy_confirmed:
            uploaderDeclarationConfirmed,
          declared_security_confirmed:
            uploaderDeclarationConfirmed,
          declared_accuracy_confirmed:
            uploaderDeclarationConfirmed,
        }
      );

      if (insertError) {
        await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
        throw insertError;
      }

      setTitle("");
      setDescription("");
      setVisibility("connections");
      setIsPublished(false);
      setSelectedFile(null);

      setRightsBasis("");
      setSourceAttribution("");
      setLicencePermissionDetails("");
      setStatutoryExceptionExplanation("");

      setUploaderDeclarationConfirmed(false);

      setMessage(
        rightsBasis === "statutory_exception"
          ? "Document uploaded for review."
          : "Document uploaded."
      );
      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "upload document"));
    } finally {
      setIsWorking(false);
    }
  }

  async function broadcastLibraryVisibilityChanged(
    resourceId: string
  ) {
    const supabase = getSupabaseBrowserClient();

    const channel = supabase.channel(
      "library-resource-events"
    );

    await new Promise<void>((resolve) => {
      let completed = false;

      const finish = () => {
        if (completed) return;

        completed = true;
        void supabase.removeChannel(channel);
        resolve();
      };

      const timeoutId = window.setTimeout(finish, 4000);

      channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          try {
            await channel.send({
              type: "broadcast",
              event: "resource-visibility-changed",
              payload: {
                resourceId,
              },
            });
          } finally {
            window.clearTimeout(timeoutId);
            finish();
          }
        }

        if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          window.clearTimeout(timeoutId);
          finish();
        }
      });
    });
  }

  async function broadcastLibraryResourceRemoved(
    resourceId: string
  ) {
    const supabase = getSupabaseBrowserClient();

    const channel = supabase.channel(
      "library-resource-events"
    );

    await new Promise<void>((resolve) => {
      let completed = false;

      const finish = () => {
        if (completed) return;

        completed = true;
        void supabase.removeChannel(channel);
        resolve();
      };

      const timeoutId = window.setTimeout(finish, 4000);

      channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          try {
            await channel.send({
              type: "broadcast",
              event: "resource-removed",
              payload: {
                resourceId,
              },
            });
          } finally {
            window.clearTimeout(timeoutId);
            finish();
          }
        }

        if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          window.clearTimeout(timeoutId);
          finish();
        }
      });
    });
  }

  async function togglePublished(document: LibraryDocument) {
    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const { error } = await supabase
        .from("library_documents")
        .update({ is_published: !document.is_published })
        .eq("id", document.id);

      if (error) throw error;

      await broadcastLibraryVisibilityChanged(document.id);

      setMessage(
        document.is_published
          ? "Document unpublished."
          : "Document published."
      );

      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "update document"));
    } finally {
      setIsWorking(false);
    }
  }

  async function toggleVisibility(document: LibraryDocument) {
    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();
      const nextVisibility = document.visibility === "public" ? "connections" : "public";

      const { error } = await supabase
        .from("library_documents")
        .update({ visibility: nextVisibility })
        .eq("id", document.id);

      if (error) throw error;

      await broadcastLibraryVisibilityChanged(document.id);

      setMessage("Document visibility updated.");
      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "update document visibility"));
    } finally {
      setIsWorking(false);
    }
  }

  async function openDocument(document: LibraryDocument) {
    setIsWorking(true);
    setMessage(null);

    function trackLibraryOpen() {
      if (
        !currentUserId ||
        !isSupabaseConfigured()
      ) {
        return;
      }

      const analyticsClient =
        getSupabaseBrowserClient();

      void (async () => {
        const { error } = await analyticsClient
          .from("analytics_events")
          .insert({
            user_id: currentUserId,
            event_name: "library_document_opened",
            feature: "library",
            library_document_id: document.id,
            source: "library",
            context: {
              owner_id: document.owner_id,
              visibility: document.visibility,
              is_published: document.is_published,
              mime_type: document.mime_type,
              resource_type: document.resource_type,
            },
          });

        if (error) {
          console.warn(
            "Unable to track Library open:",
            error
          );
        }
      })();
    }

    try {
      if (document.resource_type === "external_link") {
        if (!document.external_url) {
          throw new Error(
            "This online resource does not have a valid link."
          );
        }

        trackLibraryOpen();

        window.open(
          document.external_url,
          "_blank",
          "noopener,noreferrer"
        );

        return;
      }

      if (
        !document.storage_bucket ||
        !document.storage_path
      ) {
        throw new Error(
          "This uploaded file does not have a valid storage location."
        );
      }

      const supabase = getSupabaseBrowserClient();

      const { data, error } = await supabase.storage
        .from(document.storage_bucket)
        .createSignedUrl(document.storage_path, 60);

      if (error) throw error;

      if (data?.signedUrl) {
        trackLibraryOpen();

        window.open(
          data.signedUrl,
          "_blank",
          "noopener,noreferrer"
        );
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to open resource."
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function deleteDocument(document: LibraryDocument) {
    const shouldDelete = window.confirm(`Delete "${document.title}" from the library?`);

    if (!shouldDelete) return;

    setIsWorking(true);
    setMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const { data: deletionData, error: deleteError } =
        await supabase.rpc(
          "soft_delete_own_library_document",
          {
            target_document_id: document.id,
          }
        );

      if (deleteError) throw deleteError;

      const deletedResource = deletionData?.[0];

      if (
        deletedResource?.resource_type === "uploaded_file" &&
        deletedResource.storage_bucket &&
        deletedResource.storage_path
      ) {
        const { error: storageError } =
          await supabase.storage
            .from(deletedResource.storage_bucket)
            .remove([deletedResource.storage_path]);

        if (storageError) {
          console.error(
            "Library metadata was deleted, but the Storage object could not be removed.",
            storageError
          );
        }
      }

      await broadcastLibraryResourceRemoved(document.id);

      setMessage("Document deleted.");
      await loadData();
    } catch (error) {
      setMessage(getActionErrorMessage(error, "delete document"));
    } finally {
      setIsWorking(false);
    }
  }

  function resetLibrarySearchResults() {
    setHasSearchedLibrary(false);
    setSelectedResultId(null);
    setIsResultListOpen(false);
  }

  function searchLibrary() {
    if (!hasLibrarySearchCriteria) return;
    setHasSearchedLibrary(true);
    setSelectedResultId(null);
    setIsResultListOpen(true);
  }

  function clearLibraryFilters() {
    setLibrarySearch("");
    setFieldFilter("all");
    setRoleFilter("all");
    setRecencyFilter("all");
    resetLibrarySearchResults();
  }

  function selectLibraryResult(documentId: string) {
    setSelectedResultId(documentId);
    setIsResultListOpen(true);
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6 sm:gap-5 sm:px-6 sm:py-8">
      {message && <p className={getMessageAlertClass(message)}>{message}</p>}

      <form onSubmit={uploadDocument} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 sm:text-xl"><LibraryIcon kind="add" />Add Library resource</h2>

        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-2 text-sm font-medium">
            Title
            <input
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Example: CV template, bursary guide, study notes"
              minLength={LIBRARY_TITLE_MIN_LENGTH}
              maxLength={LIBRARY_TITLE_MAX_LENGTH}
              required
            />
            <span className="text-right text-xs font-normal text-gray-500">
              {title.length}/{LIBRARY_TITLE_MAX_LENGTH}
            </span>
          </label>

          <label className="flex flex-col gap-2 text-sm font-medium">
            Description
            <AutoResizeTextarea
              className="min-h-24 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Briefly describe what this resource is for."
            />
          </label>
        </div>
        <fieldset className="grid gap-3">
          <legend className="text-sm font-medium">
            Resource type
          </legend>

          <div className="grid min-w-0 grid-cols-2 gap-2 sm:gap-3">
            <label className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-3 text-sm sm:px-4">
              <input
                checked={resourceType === "uploaded_file"}
                name="resourceType"
                onChange={() =>
                  setResourceType("uploaded_file")
                }
                type="radio"
              />

              <span className="min-w-0">Upload a file</span>
            </label>

            <label className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-3 text-sm sm:px-4">
              <input
                checked={resourceType === "external_link"}
                name="resourceType"
                onChange={() =>
                  setResourceType("external_link")
                }
                type="radio"
              />

              <span className="min-w-0">Share an online link</span>
            </label>
          </div>
        </fieldset>

        {resourceType === "uploaded_file" ? (
          <>
            <label className="flex flex-col gap-2 text-sm font-medium">
              File

              <input
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                onChange={(event) =>
                  setSelectedFile(
                    event.target.files?.[0] ?? null
                  )
                }
                required
                type="file"
              />

              <span className="text-xs text-gray-500">
                Maximum size: 8 MB.
              </span>
            </label>

            <section className="grid min-w-0 gap-4 overflow-hidden rounded-xl border border-slate-100 bg-slate-50 p-3 sm:p-4">
              <h3 className="break-words font-semibold">
                Rights and uploader declaration
              </h3>

              <div>
                <select
                  aria-label="Rights basis"
                  className="min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  onChange={(event) =>
                    setRightsBasis(event.target.value)
                  }
                  required
                  value={rightsBasis}
                >
                  <option value="">
                    Select a rights basis
                  </option>

                  <option value="original_owner">
                    I created and own this material
                  </option>

                  <option value="written_permission">
                    I have written permission
                  </option>

                  <option value="public_domain">
                    The material is in the public domain
                  </option>

                  <option value="open_licence">
                    The material uses an open licence
                  </option>

                  <option value="statutory_exception">
                    I rely on a lawful statutory exception
                  </option>
                </select>
              </div>

              {rightsBasis &&
                rightsBasis !== "original_owner" && (
                  <label className="flex flex-col gap-2 text-sm font-medium">
                    Source and attribution

                    <AutoResizeTextarea
                      className="min-h-20 min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 font-normal"
                      maxLength={2000}
                      onChange={(event) =>
                        setSourceAttribution(
                          event.target.value
                        )
                      }
                      placeholder="Identify the creator, source and relevant publication details."
                      required
                      value={sourceAttribution}
                    />
                  </label>
                )}

              {[
                "written_permission",
                "open_licence",
              ].includes(rightsBasis) && (
                <label className="flex flex-col gap-2 text-sm font-medium">
                  Permission or licence details

                  <AutoResizeTextarea
                    className="min-h-20 min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 font-normal"
                    maxLength={4000}
                    onChange={(event) =>
                      setLicencePermissionDetails(
                        event.target.value
                      )
                    }
                    placeholder="Describe the permission or identify the licence and its conditions."
                    required
                    value={licencePermissionDetails}
                  />
                </label>
              )}

              {rightsBasis ===
                "statutory_exception" && (
                <label className="flex flex-col gap-2 text-sm font-medium">
                  Legal-exception explanation

                  <AutoResizeTextarea
                    className="min-h-24 min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 font-normal"
                    maxLength={4000}
                    onChange={(event) =>
                      setStatutoryExceptionExplanation(
                        event.target.value
                      )
                    }
                    placeholder="Explain the limited legal exception relied upon."
                    required
                    value={
                      statutoryExceptionExplanation
                    }
                  />
                </label>
              )}

              <label className="flex min-w-0 items-start gap-2 text-sm leading-5">
                <input
                  checked={uploaderDeclarationConfirmed}
                  className="mt-1 shrink-0"
                  onChange={(event) =>
                    setUploaderDeclarationConfirmed(event.target.checked)
                  }
                  required
                  type="checkbox"
                />
                <span>
                  I confirm that this resource contains no personal, private or
                  confidential information I am not authorised to disclose, and
                  no malware, harmful code, stolen information or material intended
                  to compromise a person or system. This declaration is true and
                  complete to the best of my knowledge.
                </span>
              </label>
            </section>
          </>
        ) : (
          <section className="grid gap-4 rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div>
              <h3 className="font-semibold">
                Online resource details
              </h3>

              <p className="mt-1 text-sm leading-6 text-gray-600">
                Share the original webpage instead of
                uploading a copy found online.
              </p>
            </div>

            <label className="flex flex-col gap-2 text-sm font-medium">
              Secure resource link

              <input
                className="min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                maxLength={2048}
                onChange={(event) =>
                  setExternalUrl(event.target.value)
                }
                placeholder="https://example.org/resource"
                required
                type="url"
                value={externalUrl}
              />
            </label>

            <label className="flex flex-col gap-2 text-sm font-medium">
              Original page or resource title

              <input
                className="min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                maxLength={300}
                minLength={3}
                onChange={(event) =>
                  setSourceTitle(event.target.value)
                }
                required
                value={sourceTitle}
              />
            </label>

            <label className="flex flex-col gap-2 text-sm font-medium">
              Author, organisation or publisher

              <input
                className="min-w-0 w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                maxLength={300}
                minLength={2}
                onChange={(event) =>
                  setSourcePublisher(event.target.value)
                }
                required
                value={sourcePublisher}
              />
            </label>

            <label className="flex min-w-0 items-start gap-3 text-sm leading-6">
              <input
                checked={
                  noAccessRestrictionBypassConfirmed
                }
                className="mt-1 shrink-0"
                onChange={(event) =>
                  setNoAccessRestrictionBypassConfirmed(
                    event.target.checked
                  )
                }
                type="checkbox"
              />

              <span>
                I confirm that this link does not bypass
                a login, paywall or technical access
                restriction.
              </span>
            </label>

            <label className="flex min-w-0 items-start gap-3 text-sm leading-6">
              <input
                checked={privacyConfirmed}
                className="mt-1 shrink-0"
                onChange={(event) =>
                  setPrivacyConfirmed(
                    event.target.checked
                  )
                }
                type="checkbox"
              />

              <span>
                I confirm that sharing this link does not
                unlawfully disclose personal, private or
                confidential information.
              </span>
            </label>

            <label className="flex min-w-0 items-start gap-3 text-sm leading-6">
              <input
                checked={accuracyConfirmed}
                className="mt-1 shrink-0"
                onChange={(event) =>
                  setAccuracyConfirmed(
                    event.target.checked
                  )
                }
                type="checkbox"
              />

              <span>
                I confirm that the source information
                supplied is true and complete to the best
                of my knowledge.
              </span>
            </label>
          </section>
        )}

        <label className="flex flex-col gap-2 text-sm font-medium">
          Visibility
          <select
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 sm:w-fit"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as "public" | "connections")}
          >
            <option value="connections">Connections only</option>
            <option value="public">Public</option>
          </select>
        </label>

        <label className="flex gap-3 text-sm">
          <input
            type="checkbox"
            checked={isPublished}
            onChange={() => setIsPublished((current) => !current)}
          />
          Publish this resource now.
        </label>

        <button
          className="min-h-10 w-full rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50 sm:w-fit"
          disabled={
            !title.trim() ||
            (resourceType === "uploaded_file"
              ? !selectedFile ||
                !rightsBasis ||
                !uploaderDeclarationConfirmed
              : !externalUrl.trim() ||
                !sourceTitle.trim() ||
                !sourcePublisher.trim() ||
                !noAccessRestrictionBypassConfirmed ||
                !privacyConfirmed ||
                !accuracyConfirmed) ||
            isWorking
          }
          type="submit"
        >
          {resourceType === "uploaded_file"
            ? "Upload file"
            : "Share online resource"}
        </button>
      </form>

      {isLoading ? (
        <p className="text-sm text-gray-600">Loading library...</p>
      ) : (
        <>
          <DocumentSection title="My documents" count={ownDocuments.length}>
            {ownDocuments.length === 0 ? (
              <EmptyState text="You have not uploaded documents yet." />
            ) : (
              ownDocuments.map((document) => (
                <DocumentCard
                  key={document.id}
                  document={document}
                  owner={profileById.get(document.owner_id)}
                  isWorking={isWorking}
                  isSelected={false}
                  onOpen={() => openDocument(document)}
                >
                  <button
                    aria-label={document.is_published ? "Unpublish resource" : "Publish resource"}
                    aria-pressed={document.is_published}
                    className={document.is_published
                      ? "inline-flex h-11 w-11 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-blue-700 transition hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"
                      : "inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-blue-700 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"}
                    disabled={isWorking}
                    onClick={() => togglePublished(document)}
                    title={document.is_published ? "Unpublish" : "Publish"}
                    type="button"
                  >
                    <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                      <path d="M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                      <path d="M15 3h6v6" />
                      <path d="m12 12 9-9" />
                      <path d="M7 10h3M7 14h7M7 18h10" />
                    </svg>
                  </button>
                  <button
                    aria-label={document.visibility === "public"
                      ? "Visibility: Public. Change to connections only"
                      : "Visibility: Connections only. Change to public"}
                    aria-pressed={document.visibility === "public"}
                    className={document.visibility === "public"
                      ? "inline-flex h-11 w-11 items-center justify-center rounded-xl border border-blue-300 bg-blue-50 text-blue-700 transition hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"
                      : "inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-blue-700 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"}
                    disabled={isWorking}
                    onClick={() => toggleVisibility(document)}
                    title={document.visibility === "public" ? "Public — switch to connections only" : "Connections only — switch to public"}
                    type="button"
                  >
                    {document.visibility === "public" ? (
                      <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M3 12h18M12 3c-5 4.6-5 13.4 0 18M12 3c5 4.6 5 13.4 0 18" />
                      </svg>
                    ) : (
                      <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                        <path d="M16 20v-1.5a4.5 4.5 0 0 0-4.5-4.5h-5A4.5 4.5 0 0 0 2 18.5V20" />
                        <circle cx="9" cy="7" r="4" />
                        <path d="M17 4.3a4 4 0 0 1 0 7.4M22 20v-1.5a4.5 4.5 0 0 0-3-4.3" />
                      </svg>
                    )}
                  </button>
                  <button
                    aria-label="Delete resource"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-red-200 bg-white text-red-700 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 disabled:opacity-50"
                    disabled={isWorking}
                    onClick={() => deleteDocument(document)}
                    title="Delete"
                    type="button"
                  >
                    <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                      <path d="M3 6h18M8 6V4h8v2M5 6l1 15h12l1-15M10 10v7M14 10v7" />
                    </svg>
                  </button>
                </DocumentCard>
              ))
            )}
          </DocumentSection>

          <DocumentSection title="Published library">
            <div className="flex flex-col gap-4 rounded-xl bg-white">
              <div>
                <h3 className="flex items-center gap-2 font-semibold text-slate-900"><LibraryIcon kind="search" />Find resources</h3>
              </div>

              <form
                className="grid gap-3 md:grid-cols-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  searchLibrary();
                }}
              >
                <div className="flex min-w-0 flex-col gap-3 md:col-span-2">
                  <label className="flex flex-col gap-2 text-sm font-medium">
                    Search
                    <input
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      value={librarySearch}
                      onChange={(event) => {
                        setLibrarySearch(event.target.value);
                        resetLibrarySearchResults();
                      }}
                      placeholder="Search SOP templates, bursary guide, CV..."
                      type="search"
                    />
                  </label>
                  <button
                    className="min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={!hasLibrarySearchCriteria}
                    type="submit"
                  >
                    Search
                  </button>
                </div>

                <label className="flex flex-col gap-2 text-sm font-medium">
                  Field
                  <select
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    value={fieldFilter}
                    onChange={(event) => {
                      setFieldFilter(event.target.value);
                      resetLibrarySearchResults();
                    }}
                  >
                    <option value="all">All fields</option>
                    {availableFields.map((field) => (
                      <option key={field} value={field}>
                        {field}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-2 text-sm font-medium">
                  Role type
                  <select
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    value={roleFilter}
                    onChange={(event) => {
                      setRoleFilter(event.target.value);
                      resetLibrarySearchResults();
                    }}
                  >
                    <option value="all">All roles</option>
                    {availableRoles.map((role) => (
                      <option key={role} value={role}>
                        {formatRole(role)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-2 text-sm font-medium">
                  Recency
                  <select
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    value={recencyFilter}
                    onChange={(event) => {
                      setRecencyFilter(event.target.value as RecencyFilter);
                      resetLibrarySearchResults();
                    }}
                  >
                    <option value="all">Any time</option>
                    <option value="7">Last 7 days</option>
                    <option value="30">Last 30 days</option>
                    <option value="90">Last 90 days</option>
                  </select>
                </label>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                {hasSearchedLibrary && visibleLibraryResults.length > 0 && (
                  <button
                    className="min-h-10 rounded-xl bg-black px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                    onClick={() => setIsResultListOpen((current) => !current)}
                    type="button"
                  >
                    {isResultListOpen ? "Hide resource list" : "View resource list"} ({visibleLibraryResults.length})
                  </button>
                )}
                <button className="rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50" onClick={clearLibraryFilters} type="button">
                  Clear filters
                </button>
                {hasSearchedLibrary && (
                  <span className="text-sm text-gray-600" role="status">
                    {visibleLibraryResults.length} resource{visibleLibraryResults.length === 1 ? "" : "s"} found
                  </span>
                )}
              </div>

              {hasSearchedLibrary && visibleLibraryResults.length === 0 && (
                <EmptyState text="No resources match this search." />
              )}

              {hasSearchedLibrary && isResultListOpen && visibleLibraryResults.length > 0 && (
                <div className="grid gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3">
                  {visibleLibraryResults.map((document) => {
                      const owner = profileById.get(document.owner_id);
                      const isSelected = selectedResult?.id === document.id;

                      return (
                        <button
                          key={document.id}
                          className={`rounded-xl border bg-white p-3 text-left text-sm transition hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                            isSelected ? "border-blue-500 ring-1 ring-blue-200" : "border-slate-200"
                          }`}
                          onClick={() => selectLibraryResult(document.id)}
                          type="button"
                        >
                          <span className="font-semibold">{document.title}</span>
                          <span className="mt-1 block text-xs text-gray-600">
                            {owner?.display_name ?? "Unknown profile"}
                            {owner?.field ? ` - ${owner.field}` : ""}
                            {owner?.role_type ? ` - ${formatRole(owner.role_type)}` : ""}
                          </span>
                        </button>
                      );
                    })}
                </div>
              )}

              {hasSearchedLibrary && selectedResult && (
                <DocumentCard
                  document={selectedResult}
                  owner={profileById.get(selectedResult.owner_id)}
                  isWorking={isWorking}
                  isSelected={false}
                  showOwnerMetadata={false}
                  onOpen={() => openDocument(selectedResult)}
                >
                  <ReportMenu
                    targetType="library_document"
                    targetId={selectedResult.id}
                    reportedUserId={selectedResult.owner_id}
                    label="resource"
                    disabled={isWorking}
                  />
                </DocumentCard>
              )}
            </div>
          </DocumentSection>
        </>
      )}
    </section>
  );
}

function DocumentSection({ title, children, count }: { title: string; children: React.ReactNode; count?: number }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex items-center gap-2"><LibraryIcon kind={title === "My documents" ? "file" : "book"} /><h2 className="text-lg font-semibold text-slate-900 sm:text-xl">{title}</h2>{count !== undefined && <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-blue-700">{count}</span>}</div>
      <div className="grid gap-3">{children}</div>
    </section>
  );
}

function DocumentCard({
  document,
  owner,
  isWorking,
  isSelected,
  showOwnerMetadata = true,
  onOpen,
  children,
}: {
  document: LibraryDocument;
  owner?: Profile;
  isWorking: boolean;
  isSelected: boolean;
  showOwnerMetadata?: boolean;
  onOpen: () => void;
  children?: React.ReactNode;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();

  return (
    <article
      className={`flex min-w-0 flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${
        isSelected ? "ring-2 ring-blue-200" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <LibraryIcon kind={document.resource_type === "external_link" ? "link" : "file"} />
          <h3 className="min-w-0 flex-1 text-sm font-semibold leading-snug sm:text-base [overflow-wrap:anywhere]">
            {document.title}
          </h3>
          {showOwnerMetadata && (
            <button
              aria-controls={detailsId}
              aria-expanded={detailsOpen}
              aria-label={detailsOpen ? "Hide resource details" : "Show resource details"}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              onClick={() => setDetailsOpen((open) => !open)}
              title={detailsOpen ? "Hide file details" : "Show file details"}
              type="button"
            >
              {detailsOpen ? "Less" : "More"}
              <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                {detailsOpen ? <path d="m6 15 6-6 6 6" strokeLinecap="round" strokeLinejoin="round" /> : <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />}
              </svg>
            </button>
          )}
        </div>
        {showOwnerMetadata && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 sm:py-1 sm:text-xs">
              {document.resource_type === "external_link"
                ? "Online link"
                : "File"}
            </span>
  
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium sm:py-1 sm:text-xs ${document.is_published ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>
              {document.is_published ? "Published" : "Unpublished"}
            </span>
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 sm:py-1 sm:text-xs">
              {document.visibility === "public" ? "Public" : "Connections"}
            </span>
            {owner?.role_type && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 sm:py-1 sm:text-xs">
                {formatRole(owner.role_type)}
              </span>
            )}
          </div>
        )}

        <p className="mt-2 text-xs leading-snug text-gray-600 sm:text-sm">
          {owner?.display_name ?? "Unknown profile"}
          {owner?.field ? ` - ${owner.field}` : ""}
        </p>

        {document.description && (
          <p className="mt-2 max-w-2xl text-sm leading-snug text-gray-700">
            {document.description}
          </p>
        )}

        {showOwnerMetadata && (
          <div
            id={detailsId}
            hidden={!detailsOpen}
            className="mt-2 space-y-1 text-xs leading-relaxed text-gray-600 [overflow-wrap:anywhere]"
          >
            {document.resource_type === "external_link" ? (
              <>
                <p>Type: Online resource</p>
                {document.source_publisher && <p>Publisher: {document.source_publisher}</p>}
                {document.source_title && <p>Source title: {document.source_title}</p>}
                <p>
                  Access recorded: {document.source_accessed_on
                    ? formatDate(document.source_accessed_on)
                    : formatDate(document.created_at)}
                </p>
              </>
            ) : (
              <>
                <p>File name: {document.file_name ?? "Uploaded file"}</p>
                <p>
                  Size: {document.file_size_bytes !== null
                    ? formatBytes(document.file_size_bytes)
                    : "Unknown size"}
                </p>
                <p>Added: {formatDate(document.created_at)}</p>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          aria-label="Open resource"
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-black bg-black text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-50"
          disabled={isWorking}
          onClick={onOpen}
          title="Open"
          type="button"
        >
          <svg aria-hidden="true" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
            <path d="M12 7c-3-2-6-3-10-2v14c4-1 7-.5 10 2" />
            <path d="M12 7c3-2 6-3 10-2v14c-4-1-7-.5-10 2" />
            <path d="M12 7v14" />
          </svg>
        </button>
        {children}
      </div>
    </article>
  );
}

function LibraryIcon({ kind }: { kind: "file" | "book" | "link" | "search" | "add" }) {
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {kind === "file" ? <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5"/></>
      : kind === "book" ? <><path d="M12 7c-3-2-6-3-10-2v14c4-1 7-.5 10 2M12 7c3-2 6-3 10-2v14c-4-1-7-.5-10 2M12 7v14"/></>
      : kind === "link" ? <><path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/></>
      : kind === "search" ? <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>
      : <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/></>}
  </svg></span>;
}
function EmptyState({ text }: { text: string }) {
  return <div className="flex items-center gap-3 rounded-xl bg-gradient-to-r from-sky-50 via-blue-50 to-slate-50 p-3 text-sm text-slate-600"><LibraryIcon kind="book" /><p className="min-w-0 leading-snug">{text}</p></div>;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRole(role: string) {
  return role
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("/");
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}
