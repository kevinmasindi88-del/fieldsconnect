"use client";

import { AutoResizeTextarea } from "@/components/ui/AutoResizeTextarea";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ProfileSectionIcon } from "@/components/profile/ProfileSectionIcon";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";
import {
  getActionErrorMessage,
  getMessageAlertClass,
} from "@/lib/action-errors";

type RoleType = "student" | "professional" | "institution";
type ProfileVisibility = "public" | "connections" | "private";
type MentorshipFrequency =
  | "weekly"
  | "fortnightly"
  | "monthly"
  | "flexible";

type MentorshipDuration =
  | "3_months"
  | "6_months"
  | "1_year"
  | "ongoing";

type MentorshipPaymentMode = "free" | "paid";

type MentorshipPricingState = Record<
  MentorshipDuration,
  {
    paymentMode: MentorshipPaymentMode;
    price: string;
  }
>;

type MentorPaymentAccountSummary = {
  status: "active" | "disabled" | "pending_verification";
  can_receive_payments: boolean;
};

type PaystackBankOption = {
  name: string;
  code: string;
};

type MentorPaymentSettingsResponse = {
  ok?: boolean;
  state?: string;
  banks?: PaystackBankOption[];
  payout_account?: MentorPaymentAccountSummary | null;
  error?: string;
};

const mentorPaymentErrorMessages: Record<
  string,
  string
> = {
  invalid_bank_details:
    "Check the bank, account holder name and account number, then try again.",
  mentor_profile_required:
    "Save your mentor profile before setting up a payout account.",
  mentor_profile_lookup_failed:
    "FieldsConnect could not verify your mentor profile. Please try again.",
  payment_policy_unavailable:
    "Mentorship payments are temporarily unavailable. Please try again later.",
  payment_account_lookup_failed:
    "FieldsConnect could not load your payout configuration. Please try again.",
  payout_account_configuration_failed:
    "Our payment provider could not accept those bank details. Check the selected bank and account number, then try again.",
  payment_account_save_failed:
    "Your payout account could not be activated in FieldsConnect. Please try again later.",
};

type MentorSettingsState = {
  mentorshipSummary: string;
  mentoringFields: string;
  mentoringLevels: RoleType[];
  maximumActiveMentees: number;
  preferredFrequency: MentorshipFrequency;
  accepts3Month: boolean;
  accepts6Month: boolean;
  accepts1Year: boolean;
  acceptsOngoing: boolean;
  isAcceptingRequests: boolean;
};

type ProfileFormState = {
  displayName: string;
  roleType: RoleType | "";
  field: string;
  bio: string;
  profileVisibility: ProfileVisibility;
  mentorAvailable: boolean;
};

const initialState: ProfileFormState = {
  displayName: "",
  roleType: "",
  field: "",
  bio: "",
  profileVisibility: "public",
  mentorAvailable: false,
};

const initialMentorSettings: MentorSettingsState = {
  mentorshipSummary: "",
  mentoringFields: "",
  mentoringLevels: [],
  maximumActiveMentees: 3,
  preferredFrequency: "flexible",
  accepts3Month: true,
  accepts6Month: true,
  accepts1Year: true,
  acceptsOngoing: false,
  isAcceptingRequests: true,
};

const initialMentorshipPricing: MentorshipPricingState = {
  "3_months": {
    paymentMode: "free",
    price: "",
  },
  "6_months": {
    paymentMode: "free",
    price: "",
  },
  "1_year": {
    paymentMode: "free",
    price: "",
  },
  ongoing: {
    paymentMode: "free",
    price: "",
  },
};

// Paid mentorship is live. The existing eligibility RPC remains compatible with deployed clients.

const AVATAR_BUCKET = "profile-avatars";
const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024;
const AVATAR_OUTPUT_SIZE = 512;
// A little extra image coverage lets people reposition both horizontally and vertically
// without ever leaving empty space inside the circular crop.
const AVATAR_MIN_ZOOM = 1.2;
const ALLOWED_AVATAR_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];

type AvatarImageSource = HTMLImageElement | ImageBitmap;

function getAvatarImageDimensions(
  image: AvatarImageSource
) {
  if (image instanceof HTMLImageElement) {
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
  }

  return {
    width: image.width,
    height: image.height,
  };
}

function drawCroppedAvatar(
  context: CanvasRenderingContext2D,
  image: AvatarImageSource,
  outputSize: number,
  cropX: number,
  cropY: number,
  zoom: number
) {
  const dimensions =
    getAvatarImageDimensions(image);

  const baseScale = Math.max(
    outputSize / dimensions.width,
    outputSize / dimensions.height
  );

  const scale = baseScale * zoom;
  const renderedWidth = dimensions.width * scale;
  const renderedHeight = dimensions.height * scale;

  const maxHorizontalOffset = Math.max(
    0,
    (renderedWidth - outputSize) / 2
  );

  const maxVerticalOffset = Math.max(
    0,
    (renderedHeight - outputSize) / 2
  );

  const horizontalOffset =
    ((cropX - 50) / 50) * maxHorizontalOffset;

  const verticalOffset =
    ((cropY - 50) / 50) * maxVerticalOffset;

  context.clearRect(0, 0, outputSize, outputSize);

  context.drawImage(
    image,
    (outputSize - renderedWidth) / 2 - horizontalOffset,
    (outputSize - renderedHeight) / 2 - verticalOffset,
    renderedWidth,
    renderedHeight
  );
}

async function loadAvatarImage(
  file: File
): Promise<AvatarImageSource> {
  let bytes: ArrayBuffer;

  try {
    bytes = await file.arrayBuffer();
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : String(error);

    throw new Error(
      `Unable to read profile picture bytes: ${message}`
    );
  }

  if (bytes.byteLength < 4) {
    throw new Error(
      "The selected profile picture is empty or incomplete."
    );
  }

  const signature = new Uint8Array(
    bytes,
    0,
    Math.min(4, bytes.byteLength)
  );

  const isJpeg =
    signature[0] === 0xff &&
    signature[1] === 0xd8 &&
    signature[2] === 0xff;

  const normalizedType =
    isJpeg
      ? "image/jpeg"
      : file.type || "application/octet-stream";

  const normalizedBlob = new Blob(
    [bytes],
    {
      type: normalizedType,
    }
  );

  if (
    typeof window !== "undefined" &&
    "createImageBitmap" in window
  ) {
    try {
      return await createImageBitmap(
        normalizedBlob
      );
    } catch {
      // Fall through to the DOM image decoder.
    }
  }

  const objectUrl =
    URL.createObjectURL(normalizedBlob);

  try {
    return await new Promise<HTMLImageElement>(
      (resolve, reject) => {
        const image = new Image();

        image.onload = () => resolve(image);

        image.onerror = () =>
          reject(
            new Error(
              `Unable to decode profile picture. File: ${file.name}, type: ${normalizedType}, size: ${bytes.byteLength} bytes.`
            )
          );

        image.src = objectUrl;
      }
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
async function createProcessedAvatarFile(
  file: File,
  cropX: number,
  cropY: number,
  zoom: number
) {
  const image = await loadAvatarImage(file);

  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_OUTPUT_SIZE;
  canvas.height = AVATAR_OUTPUT_SIZE;

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error(
      "Your browser could not prepare the profile picture."
    );
  }

  drawCroppedAvatar(
    context,
    image,
    AVATAR_OUTPUT_SIZE,
    cropX,
    cropY,
    zoom
  );

  let quality = 0.9;
  let blob: Blob | null = null;

  while (quality >= 0.5) {
    blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        resolve,
        "image/webp",
        quality
      );
    });

    if (
      blob &&
      blob.size <= MAX_AVATAR_SIZE_BYTES
    ) {
      break;
    }

    quality -= 0.1;
  }

  if (!blob) {
    throw new Error(
      "The profile picture could not be processed."
    );
  }

  if (blob.size > MAX_AVATAR_SIZE_BYTES) {
    throw new Error(
      "The processed profile picture is still larger than 2 MB."
    );
  }

  const processedFile = new File(
    [blob],
    "profile-avatar.webp",
    {
      type: "image/webp",
      lastModified: Date.now(),
    }
  );

  if (
    typeof ImageBitmap !== "undefined" &&
    image instanceof ImageBitmap
  ) {
    image.close();
  }

  return processedFile;
}

export function ProfileForm({ paymentsOnly = false }: { paymentsOnly?: boolean } = {}) {
  const [form, setForm] = useState<ProfileFormState>(initialState);
  const [mentorSettings, setMentorSettings] =
    useState<MentorSettingsState>(initialMentorSettings);
  const [mentorshipPricing, setMentorshipPricing] =
    useState<MentorshipPricingState>(
      initialMentorshipPricing
    );
  const [
    mentorPaymentAccount,
    setMentorPaymentAccount,
  ] = useState<MentorPaymentAccountSummary | null>(
    null
  );
  const [payoutBanks, setPayoutBanks] =
    useState<PaystackBankOption[]>([]);
  const [payoutBankCode, setPayoutBankCode] =
    useState("");
  const [payoutAccountName, setPayoutAccountName] =
    useState("");
  const [payoutAccountNumber, setPayoutAccountNumber] =
    useState("");
  const [
    isPayoutAccountNumberVisible,
    setIsPayoutAccountNumberVisible,
  ] = useState(false);
  const [isLoadingPayoutBanks, setIsLoadingPayoutBanks] =
    useState(false);
  const [isSavingPayoutAccount, setIsSavingPayoutAccount] =
    useState(false);
  const [payoutMessage, setPayoutMessage] =
    useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [paidPilotEnabled, setPaidPilotEnabled] = useState(false);
  const PUBLIC_PAID_MENTORSHIPS_ENABLED = paidPilotEnabled;
  const PAYMENT_SETUP_UI_ENABLED = paidPilotEnabled;
  const PAID_MENTORSHIP_OFFERS_ENABLED = paidPilotEnabled;
  const [avatarPath, setAvatarPath] = useState<string | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [selectedAvatarFile, setSelectedAvatarFile] =
    useState<File | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarCropX, setAvatarCropX] =
    useState(50);
  const [avatarCropY, setAvatarCropY] =
    useState(50);
  const [avatarZoom, setAvatarZoom] =
    useState(AVATAR_MIN_ZOOM);
  // Keep the latest crop synchronously available across high-frequency pointer events.
  const avatarTransformRef = useRef({
    cropX: 50,
    cropY: 50,
    zoom: AVATAR_MIN_ZOOM,
  });
  const avatarCanvasRef =
    useRef<HTMLCanvasElement | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarImageRef = useRef<AvatarImageSource | null>(null);
  const [avatarImageDimensions, setAvatarImageDimensions] =
    useState<{ width: number; height: number } | null>(null);
  const avatarPointersRef = useRef(
    new Map<number, { x: number; y: number }>()
  );
  const avatarPinchDistanceRef = useRef<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isAvatarWorking, setIsAvatarWorking] = useState(false);

  useEffect(() => {
    async function loadProfile() {
      setMessage(null);

      if (!isSupabaseConfigured()) {
        setMessage("Supabase is not configured yet. Profile saving will work once environment variables are set.");
        setIsLoading(false);
        return;
      }

      try {
        const supabase = getSupabaseBrowserClient();
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        const userId = sessionData.session?.user.id;

        if (!userId) {
          setMessage("Please log in before managing your profile.");
          setIsLoading(false);
          return;
        }

        setCurrentUserId(userId);
        const { data: paidPilot } = await supabase.rpc("can_use_paid_mentorship_pilot");
        setPaidPilotEnabled(paidPilot === true);

        const [
          { data: profileData, error: profileError },
          { data: mentorData, error: mentorError },
          {
            data: paymentAccountData,
            error: paymentAccountError,
          },
          {
            data: paymentOfferData,
            error: paymentOfferError,
          },
          {
            data: paymentDraftData,
            error: paymentDraftError,
          },
        ] = await Promise.all([
          supabase
            .from("profiles")
            .select(
              "display_name, role_type, field, bio, profile_visibility, mentor_available, avatar_url"
            )
            .eq("id", userId)
            .maybeSingle(),
          supabase
            .from("mentor_profiles")
            .select(
              "mentorship_summary, mentoring_fields, mentoring_levels, maximum_active_mentees, preferred_frequency, accepts_3_month, accepts_6_month, accepts_1_year, accepts_ongoing, is_accepting_requests"
            )
            .eq("mentor_id", userId)
            .maybeSingle(),
          supabase
            .from("mentor_payment_accounts")
            .select(
              "status, can_receive_payments"
            )
            .eq("mentor_id", userId)
            .eq("provider_mode", "live")
            .maybeSingle(),
          supabase
            .from("mentorship_payment_offers")
            .select(
              "duration, payment_mode, price_amount_minor, currency, is_active"
            )
            .eq("mentor_id", userId),
          supabase
            .from("mentorship_payment_offer_drafts")
            .select("duration, payment_mode, price_amount_minor, currency")
            .eq("mentor_id", userId),
        ]);

        if (profileError) throw profileError;
        if (mentorError) throw mentorError;
        if (paymentAccountError) throw paymentAccountError;
        if (paymentOfferError) throw paymentOfferError;
        if (paymentDraftError) throw paymentDraftError;

        setMentorPaymentAccount(
          paymentAccountData
            ? paymentAccountData as MentorPaymentAccountSummary
            : null
        );

        setMentorshipPricing(() => {
          const next: MentorshipPricingState = {
            "3_months": {
              paymentMode: "free",
              price: "",
            },
            "6_months": {
              paymentMode: "free",
              price: "",
            },
            "1_year": {
              paymentMode: "free",
              price: "",
            },
            ongoing: {
              paymentMode: "free",
              price: "",
            },
          };

          // Persisted drafts take priority in the setup UI, without modifying
          // existing active offers or their associated mentorship contracts.
          const visiblePricing = paidPilot === true
            ? (paymentOfferData ?? [])
            : [...(paymentOfferData ?? []), ...(paymentDraftData ?? [])];
          for (const offer of visiblePricing) {
            const duration =
              offer.duration as MentorshipDuration;

            if (!(duration in next)) continue;

            next[duration] = {
              paymentMode:
                offer.payment_mode as MentorshipPaymentMode,
              price:
                offer.payment_mode === "paid"
                  ? String(
                      Number(offer.price_amount_minor) / 100
                    )
                  : "",
            };
          }

          return next;
        });

        if (profileData) {
          setForm({
            displayName: profileData.display_name ?? "",
            roleType: profileData.role_type ?? "",
            field: profileData.field ?? "",
            bio: profileData.bio ?? "",
            profileVisibility:
              profileData.profile_visibility ?? "public",
            mentorAvailable: Boolean(profileData.mentor_available),
          });

          setAvatarPath(profileData.avatar_url ?? null);

          if (profileData.avatar_url) {
            await refreshAvatarPreview(profileData.avatar_url);
          }
        }

        if (mentorData) {
          const loadedFrequency: MentorshipFrequency =
            mentorData.preferred_frequency === "weekly" ||
            mentorData.preferred_frequency === "fortnightly" ||
            mentorData.preferred_frequency === "monthly"
              ? mentorData.preferred_frequency
              : "flexible";

          const loadedLevels = Array.isArray(
            mentorData.mentoring_levels
          )
            ? mentorData.mentoring_levels.filter(
                (level): level is RoleType =>
                  level === "student" ||
                  level === "professional" ||
                  level === "institution"
              )
            : [];

          setMentorSettings({
            mentorshipSummary:
              mentorData.mentorship_summary ?? "",
            mentoringFields: Array.isArray(
              mentorData.mentoring_fields
            )
              ? mentorData.mentoring_fields.join(", ")
              : "",
            mentoringLevels: loadedLevels,
            maximumActiveMentees:
              mentorData.maximum_active_mentees ?? 3,
            preferredFrequency: loadedFrequency,
            accepts3Month:
              Boolean(mentorData.accepts_3_month),
            accepts6Month:
              Boolean(mentorData.accepts_6_month),
            accepts1Year:
              Boolean(mentorData.accepts_1_year),
            acceptsOngoing:
              Boolean(mentorData.accepts_ongoing),
            isAcceptingRequests:
              Boolean(mentorData.is_accepting_requests),
          });
        }
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Unable to load profile.");
      } finally {
        setIsLoading(false);
      }
    }

    void loadProfile();
  }, []);

  function updateField<K extends keyof ProfileFormState>(
    key: K,
    value: ProfileFormState[K]
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function getMentorPaymentFunctionErrorMessage(
    error: unknown,
    fallback: string
  ) {
    if (
      typeof error === "object" &&
      error !== null &&
      "context" in error
    ) {
      const context = (
        error as { context?: unknown }
      ).context;

      if (context instanceof Response) {
        try {
          const payload =
            await context.clone().json() as {
              error?: unknown;
            };

          if (
            typeof payload.error === "string" &&
            payload.error
          ) {
            return (
              mentorPaymentErrorMessages[
                payload.error
              ] ??
              fallback
            );
          }
        } catch {
          // Fall through to the normal action error.
        }
      }
    }

    return getActionErrorMessage(
      error,
      fallback
    );
  }

  function updateMentorshipPricing(
    duration: MentorshipDuration,
    field: "paymentMode" | "price",
    value: string
  ) {
    setMentorshipPricing((current) => ({
      ...current,
      [duration]: {
        ...current[duration],
        [field]: value,
      },
    }));
  }

  function parseMentorshipPriceMinor(
    duration: MentorshipDuration
  ) {
    const pricing = mentorshipPricing[duration];

    if (pricing.paymentMode === "free") {
      return 0;
    }

    const normalized = pricing.price.trim();

    if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
      throw new Error(
        "Paid mentorship prices must be valid Rand amounts with no more than two decimal places."
      );
    }

    const amountMinor = Math.round(
      Number(normalized) * 100
    );

    if (
      !Number.isSafeInteger(amountMinor) ||
      amountMinor <= 0
    ) {
      throw new Error(
        "Paid mentorship prices must be greater than R0."
      );
    }

    return amountMinor;
  }

  async function loadPayoutBanks(refresh = false) {
    if (
      !PUBLIC_PAID_MENTORSHIPS_ENABLED ||
      !isSupabaseConfigured() ||
      isLoadingPayoutBanks ||
      (!refresh && payoutBanks.length > 0)
    ) {
      return;
    }

    setIsLoadingPayoutBanks(true);
    setPayoutMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } =
        await supabase.functions.invoke(
          "mentor-payment-settings",
          {
            body: {
              action: "list_banks",
            },
          }
        );

      if (error) throw error;

      const result =
        (data ?? {}) as MentorPaymentSettingsResponse;

      if (
        result.ok !== true ||
        !Array.isArray(result.banks)
      ) {
        throw new Error(
          result.error ??
            "Unable to load supported banks."
        );
      }

      setPayoutBanks(result.banks);
      if (result.payout_account !== undefined) setMentorPaymentAccount(result.payout_account);
    } catch (error) {
      setPayoutMessage(
        await getMentorPaymentFunctionErrorMessage(
          error,
          "Unable to load payout banks."
        )
      );
    } finally {
      setIsLoadingPayoutBanks(false);
    }
  }

  async function savePayoutAccount() {
    if (!PUBLIC_PAID_MENTORSHIPS_ENABLED || !isSupabaseConfigured()) return;

    const bankCode = payoutBankCode.trim();
    const accountName = payoutAccountName.trim();
    const accountNumber = payoutAccountNumber.trim();

    if (!bankCode) {
      setPayoutMessage("Select your bank.");
      return;
    }

    if (accountName.length < 2) {
      setPayoutMessage(
        "Enter the account holder name."
      );
      return;
    }

    if (!/^\d{6,20}$/.test(accountNumber)) {
      setPayoutMessage(
        "Enter a valid bank account number using digits only."
      );
      return;
    }

    setIsSavingPayoutAccount(true);
    setPayoutMessage(null);

    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } =
        await supabase.functions.invoke(
          "mentor-payment-settings",
          {
            body: {
              action: "configure_account",
              bankCode,
              accountName,
              accountNumber,
            },
          }
        );

      if (error) throw error;

      const result =
        (data ?? {}) as MentorPaymentSettingsResponse;

      if (result.ok !== true) {
        throw new Error(
          result.error ??
            "Unable to save payout account."
        );
      }

      const ready = result.state === "ready";
      setMentorPaymentAccount({
        status: ready ? "active" : "pending_verification",
        can_receive_payments: ready,
      });
      setPayoutAccountNumber("");
      setIsPayoutAccountNumberVisible(false);
      setPayoutMessage(
        ready ? "Payout account is ready to receive mentorship payments." : "Payout account is not ready. Check your bank details and try again."
      );
    } catch (error) {
      setPayoutMessage(
        await getMentorPaymentFunctionErrorMessage(
          error,
          "Unable to save payout account."
        )
      );
    } finally {
      setIsSavingPayoutAccount(false);
    }
  }

  useEffect(() => {
    if (
      paymentsOnly &&
      PUBLIC_PAID_MENTORSHIPS_ENABLED &&
      form.mentorAvailable &&
      currentUserId &&
      payoutBanks.length === 0
    ) {
      void loadPayoutBanks();
    }
  }, [
    form.mentorAvailable,
    currentUserId,
    payoutBanks.length,
    PUBLIC_PAID_MENTORSHIPS_ENABLED,
    paymentsOnly,
  ]);

  function updateMentorSetting<K extends keyof MentorSettingsState>(
    key: K,
    value: MentorSettingsState[K]
  ) {
    setMentorSettings((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function toggleMentoringLevel(level: RoleType) {
    setMentorSettings((current) => ({
      ...current,
      mentoringLevels: current.mentoringLevels.includes(level)
        ? current.mentoringLevels.filter(
            (currentLevel) => currentLevel !== level
          )
        : [...current.mentoringLevels, level],
    }));
  }

  function parseMentoringFields(value: string) {
    return Array.from(
      new Set(
        value
          .split(",")
          .map((field) => field.trim())
          .filter(Boolean)
      )
    );
  }

  async function refreshAvatarPreview(path: string | null) {
    if (!path || !isSupabaseConfigured()) {
      setAvatarPreviewUrl(null);
      return;
    }

    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase.storage.from(AVATAR_BUCKET).createSignedUrl(path, 3600);

    if (error) {
      setAvatarPreviewUrl(null);
      return;
    }

    setAvatarPreviewUrl(data?.signedUrl ?? null);
  }

  // Keep a decoded image while a photo is selected, rather than decoding on every drag.
  useEffect(() => {
    let cancelled = false;
    avatarImageRef.current = null;
    setAvatarImageDimensions(null);

    if (selectedAvatarFile) {
      void loadAvatarImage(selectedAvatarFile)
        .then((image) => {
          if (cancelled) {
            if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) {
              image.close();
            }
            return;
          }
          avatarImageRef.current = image;
          setAvatarImageDimensions(getAvatarImageDimensions(image));
        })
        .catch(() => {
          if (!cancelled) {
            setAvatarError("Unable to read this photo. Please choose a valid JPG, PNG, WebP, or GIF image.");
          }
        });
    }

    return () => {
      cancelled = true;
      const image = avatarImageRef.current;
      avatarImageRef.current = null;
      if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) {
        image.close();
      }
    };
  }, [selectedAvatarFile]);

  useEffect(() => {
    const image = avatarImageRef.current;
    const canvas = avatarCanvasRef.current;
    if (!selectedAvatarFile || !avatarImageDimensions || !image || !canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    drawCroppedAvatar(
      context,
      image,
      canvas.width,
      avatarCropX,
      avatarCropY,
      avatarZoom
    );
  }, [selectedAvatarFile, avatarImageDimensions, avatarCropX, avatarCropY, avatarZoom]);

  function updateAvatarCropTransform(next: {
    cropX: number;
    cropY: number;
    zoom: number;
  }) {
    avatarTransformRef.current = next;
    setAvatarCropX(next.cropX);
    setAvatarCropY(next.cropY);
    setAvatarZoom(next.zoom);
  }

  function resetAvatarCropTransform() {
    updateAvatarCropTransform({
      cropX: 50,
      cropY: 50,
      zoom: AVATAR_MIN_ZOOM,
    });
  }

  function getAvatarPanLimits(
    dimensions: { width: number; height: number },
    canvas: HTMLCanvasElement,
    zoom: number
  ) {
    const scale = Math.max(
      canvas.width / dimensions.width,
      canvas.height / dimensions.height
    ) * zoom;

    return {
      maxX: Math.max(0, (dimensions.width * scale - canvas.width) / 2),
      maxY: Math.max(0, (dimensions.height * scale - canvas.height) / 2),
    };
  }

  function clampAvatarCrop(value: number) {
    return Math.max(0, Math.min(100, value));
  }

  function moveAvatarCropByPixels(
    deltaX: number,
    deltaY: number,
    canvas: HTMLCanvasElement
  ) {
    const dimensions = avatarImageDimensions;
    const bounds = canvas.getBoundingClientRect();
    if (!dimensions || !bounds.width || !bounds.height) return;

    const current = avatarTransformRef.current;
    const { maxX, maxY } = getAvatarPanLimits(dimensions, canvas, current.zoom);

    // Drag the image in the same direction as the finger, on both axes.
    const nextX = maxX > 0
      ? clampAvatarCrop(current.cropX - (deltaX * canvas.width / bounds.width) * 50 / maxX)
      : 50;
    const nextY = maxY > 0
      ? clampAvatarCrop(current.cropY - (deltaY * canvas.height / bounds.height) * 50 / maxY)
      : 50;

    updateAvatarCropTransform({ ...current, cropX: nextX, cropY: nextY });
  }

  function avatarPointerDistance() {
    const points = Array.from(avatarPointersRef.current.values());
    if (points.length !== 2) return null;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }

  function avatarPointerMidpoint() {
    const points = Array.from(avatarPointersRef.current.values());
    if (points.length !== 2) return null;
    return {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2,
    };
  }

  function handleAvatarPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!avatarImageDimensions || isAvatarWorking) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const pointers = avatarPointersRef.current;
    if (pointers.size >= 2 || pointers.has(event.pointerId)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      avatarPinchDistanceRef.current = avatarPointerDistance();
    }
  }

  function handleAvatarPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const pointers = avatarPointersRef.current;
    const previous = pointers.get(event.pointerId);
    if (!previous) return;

    const previousMidpoint = pointers.size === 2 ? avatarPointerMidpoint() : null;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 2) {
      const distance = avatarPointerDistance();
      const midpoint = avatarPointerMidpoint();
      const previousDistance = avatarPinchDistanceRef.current;
      const dimensions = avatarImageDimensions;
      const canvas = event.currentTarget;
      const bounds = canvas.getBoundingClientRect();

      if (
        distance !== null && previousDistance !== null &&
        previousDistance > 0 && midpoint && previousMidpoint &&
        dimensions && bounds.width > 0 && bounds.height > 0
      ) {
        const current = avatarTransformRef.current;
        const nextZoom = Math.max(
          AVATAR_MIN_ZOOM,
          Math.min(2.5, current.zoom * distance / previousDistance)
        );
        // Use the *applied* zoom ratio so the focal point stays steady at limits.
        const ratio = nextZoom / current.zoom;
        const before = getAvatarPanLimits(dimensions, canvas, current.zoom);
        const after = getAvatarPanLimits(dimensions, canvas, nextZoom);

        // Image offsets grow with zoom. Correct for the previous finger midpoint
        // and the midpoint's own movement, anchoring the touched image detail.
        const focusX = (previousMidpoint.x - bounds.left) * canvas.width / bounds.width - canvas.width / 2;
        const focusY = (previousMidpoint.y - bounds.top) * canvas.height / bounds.height - canvas.height / 2;
        const movementX = (midpoint.x - previousMidpoint.x) * canvas.width / bounds.width;
        const movementY = (midpoint.y - previousMidpoint.y) * canvas.height / bounds.height;
        const oldOffsetX = ((current.cropX - 50) / 50) * before.maxX;
        const oldOffsetY = ((current.cropY - 50) / 50) * before.maxY;
        const nextOffsetX = oldOffsetX * ratio + (ratio - 1) * focusX - movementX;
        const nextOffsetY = oldOffsetY * ratio + (ratio - 1) * focusY - movementY;

        updateAvatarCropTransform({
          cropX: after.maxX > 0 ? clampAvatarCrop(50 + nextOffsetX * 50 / after.maxX) : 50,
          cropY: after.maxY > 0 ? clampAvatarCrop(50 + nextOffsetY * 50 / after.maxY) : 50,
          zoom: nextZoom,
        });
      }

      avatarPinchDistanceRef.current = distance;
      return;
    }

    // Drag normally with one finger, mouse, or stylus.
    moveAvatarCropByPixels(
      event.clientX - previous.x,
      event.clientY - previous.y,
      event.currentTarget
    );
  }

  function handleAvatarPointerEnd(event: React.PointerEvent<HTMLCanvasElement>) {
    avatarPointersRef.current.delete(event.pointerId);
    avatarPinchDistanceRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleAvatarPointerCaptureLost(event: React.PointerEvent<HTMLCanvasElement>) {
    avatarPointersRef.current.delete(event.pointerId);
    avatarPinchDistanceRef.current = null;
  }

  function handleAvatarArrowKey(event: React.KeyboardEvent<HTMLCanvasElement>) {
    const movement: Record<string, [number, number]> = {
      ArrowLeft: [-12, 0],
      ArrowRight: [12, 0],
      ArrowUp: [0, -12],
      ArrowDown: [0, 12],
    };
    if (!avatarImageDimensions || isAvatarWorking) return;
    if (event.key === "+" || event.key === "=" || event.key === "-") {
      event.preventDefault();
      const current = avatarTransformRef.current;
      updateAvatarCropTransform({
        ...current,
        zoom: Math.max(AVATAR_MIN_ZOOM, Math.min(2.5, current.zoom + (event.key === "-" ? -0.1 : 0.1))),
      });
      return;
    }
    const delta = movement[event.key];
    if (!delta) return;
    event.preventDefault();
    moveAvatarCropByPixels(delta[0], delta[1], event.currentTarget);
  }

  async function handleAvatarSelection(
    file: File | null
  ) {
    setMessage(null);
    setAvatarError(null);

    if (!file) {
      setSelectedAvatarFile(null);
      avatarPointersRef.current.clear();
      avatarPinchDistanceRef.current = null;
      setAvatarImageDimensions(null);
      resetAvatarCropTransform();
      return;
    }

    const validationError =
      validateAvatarFile(file);

    if (validationError) {
      setSelectedAvatarFile(null);
      setAvatarError(validationError);
      return;
    }

    try {
      // Read the picker-backed file immediately while the
      // browser still has access to its underlying bytes.
      const bytes = await file.arrayBuffer();

      const safeFile = new File(
        [bytes],
        file.name || "profile-picture",
        {
          type: file.type || "application/octet-stream",
          lastModified: file.lastModified || Date.now(),
        }
      );

      avatarPointersRef.current.clear();
      avatarPinchDistanceRef.current = null;
      setAvatarImageDimensions(null);
      setSelectedAvatarFile(safeFile);
      resetAvatarCropTransform();
    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message
          : String(error);

      setSelectedAvatarFile(null);

      setAvatarError(
        `Unable to read this photo. Please try another image. (${detail})`
      );
    }
  }

  function validateAvatarFile(file: File) {
    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      return "Format not supported. Please upload a JPG, PNG, WebP, or GIF image.";
    }


    return null;
  }

  async function uploadAvatar() {
    if (!currentUserId || !selectedAvatarFile || !isSupabaseConfigured()) return;

    const validationError =
      validateAvatarFile(
        selectedAvatarFile
      );

    if (validationError) {
      setAvatarError(validationError);
      return;
    }

    setIsAvatarWorking(true);
    setMessage(null);
    setAvatarError(null);

    const supabase =
      getSupabaseBrowserClient();
    const oldAvatarPath = avatarPath;

    try {
      const processedAvatarFile =
        await createProcessedAvatarFile(
          selectedAvatarFile,
          avatarCropX,
          avatarCropY,
          avatarZoom
        );

      const newAvatarPath =
        `${currentUserId}/${crypto.randomUUID()}-profile-avatar.webp`;

      const { error: uploadError } =
        await supabase.storage
          .from(AVATAR_BUCKET)
          .upload(
            newAvatarPath,
            processedAvatarFile,
            {
              cacheControl: "3600",
              upsert: false,
              contentType: "image/webp",
            }
          );

      if (uploadError) throw uploadError;

      const { error: profileError } = await supabase
        .from("profiles")
        .update({ avatar_url: newAvatarPath })
        .eq("id", currentUserId);

      if (profileError) {
        await supabase.storage.from(AVATAR_BUCKET).remove([newAvatarPath]);
        throw profileError;
      }

      window.dispatchEvent(new Event("fc:profile-updated"));

      if (oldAvatarPath && oldAvatarPath !== newAvatarPath) {
        const { error: oldDeleteError } = await supabase.storage.from(AVATAR_BUCKET).remove([oldAvatarPath]);
        if (oldDeleteError) throw oldDeleteError;
      }

      setAvatarPath(newAvatarPath);
      setSelectedAvatarFile(null);
      resetAvatarCropTransform();
      await refreshAvatarPreview(newAvatarPath);
      setMessage(oldAvatarPath ? "Profile picture replaced. Old picture was deleted." : "Profile picture uploaded.");
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      if (detail.includes("larger than 2 MB")) {
        setAvatarError("Size too big. Please upload a photo that is 2 MB or less.");
      } else if (
        detail.includes("could not be processed") ||
        detail.includes("Unable to decode profile picture") ||
        detail.includes("Unable to read profile picture bytes") ||
        detail.includes("empty or incomplete")
      ) {
        setAvatarError("Unable to process this photo. Please try another JPG, PNG, WebP, or GIF image.");
      } else {
        setAvatarError(getActionErrorMessage(error, "upload profile picture"));
      }
    } finally {
      setIsAvatarWorking(false);
    }
  }

  async function deleteAvatar() {
    if (!currentUserId || !avatarPath || !isSupabaseConfigured()) return;

    const shouldDelete = window.confirm("Delete your current profile picture?");

    if (!shouldDelete) return;

    setIsAvatarWorking(true);
    setMessage(null);

    const supabase = getSupabaseBrowserClient();
    const pathToDelete = avatarPath;

    try {
      const { error: profileError } = await supabase
        .from("profiles")
        .update({ avatar_url: null })
        .eq("id", currentUserId);

      if (profileError) throw profileError;

      window.dispatchEvent(new Event("fc:profile-updated"));

      const { error: storageError } = await supabase.storage.from(AVATAR_BUCKET).remove([pathToDelete]);

      if (storageError) throw storageError;

      setAvatarPath(null);
      setAvatarPreviewUrl(null);
      setSelectedAvatarFile(null);
      setAvatarError(null);
      setMessage("Profile picture deleted.");
    } catch (error) {
      setMessage(getActionErrorMessage(error, "delete profile picture"));
    } finally {
      setIsAvatarWorking(false);
    }
  }

  async function handlePaymentPricingSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    if (!paymentsOnly || !PAYMENT_SETUP_UI_ENABLED || !form.mentorAvailable || !isSupabaseConfigured()) return;
      const payoutReady =
        mentorPaymentAccount?.status === "active" &&
        mentorPaymentAccount.can_receive_payments;

      const paidDurations = [
        ["3_months", mentorSettings.accepts3Month],
        ["6_months", mentorSettings.accepts6Month],
        ["1_year", mentorSettings.accepts1Year],
      ] as const;

      for (const [duration, accepted] of paidDurations) {
        if (
          PAYMENT_SETUP_UI_ENABLED &&
          accepted &&
          mentorshipPricing[duration].paymentMode ===
            "paid"
        ) {
          if (PUBLIC_PAID_MENTORSHIPS_ENABLED && !payoutReady) {
            setMessage(
              "Save your payout account before saving paid mentorship pricing."
            );
            return;
          }

          try {
            parseMentorshipPriceMinor(duration);
          } catch (error) {
            setMessage(
              error instanceof Error
                ? error.message
                : "Enter a valid mentorship price."
            );
            return;
          }
        }
      }


    setIsSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const {data: sessionData, error: sessionError} = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const userId = sessionData.session?.user.id;
      if (!userId || userId !== currentUserId) throw new Error("Please log in again.");
      const {data: savedMentor,error: mentorError} = await supabase.from("mentor_profiles")
        .select("accepts_3_month, accepts_6_month, accepts_1_year, accepts_ongoing")
        .eq("mentor_id",userId).single();
      if (mentorError) throw mentorError;
      if (!savedMentor || savedMentor.accepts_3_month !== mentorSettings.accepts3Month ||
          savedMentor.accepts_6_month !== mentorSettings.accepts6Month ||
          savedMentor.accepts_1_year !== mentorSettings.accepts1Year ||
          savedMentor.accepts_ongoing !== mentorSettings.acceptsOngoing) {
        setMessage("Your mentorship periods have changed. Refresh this page before saving prices.");
        return;
      }
          const offerRows = [
          {
            duration: "3_months" as const,
            accepted: mentorSettings.accepts3Month,
          },
          {
            duration: "6_months" as const,
            accepted: mentorSettings.accepts6Month,
          },
          {
            duration: "1_year" as const,
            accepted: mentorSettings.accepts1Year,
          },
          {
            duration: "ongoing" as const,
            accepted: mentorSettings.acceptsOngoing,
          },
        ].map(({ duration, accepted }) => {
          const paymentMode =
            duration === "ongoing" || !accepted
              ? "free"
              : mentorshipPricing[duration].paymentMode;

          return {
            mentor_id: userId,
            duration,
            payment_mode: paymentMode,
            price_amount_minor:
              paymentMode === "paid"
                ? parseMentorshipPriceMinor(duration)
                : 0,
            currency: "ZAR",
            is_active: accepted,
          };
        });

        const { error: offerError } =
          await supabase
            .from("mentorship_payment_offers")
            .upsert(offerRows, {
              onConflict: "mentor_id,duration",
            });

          if (offerError) throw offerError;
      setMessage("Mentorship pricing saved.");
    } catch (error) {
      setMessage(getActionErrorMessage(error, "save mentorship pricing"));
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (!form.displayName.trim()) {
      setMessage("Display name is required.");
      return;
    }

    if (!form.roleType) {
      setMessage("Choose your role before saving your profile.");
      return;
    }

    if (form.mentorAvailable) {
      const mentoringFields = parseMentoringFields(
        mentorSettings.mentoringFields
      );

      if (mentoringFields.length === 0) {
        setMessage(
          "Add at least one field in which you can provide mentorship."
        );
        return;
      }

      if (mentorSettings.mentoringLevels.length === 0) {
        setMessage(
          "Select at least one level of mentee you are willing to mentor."
        );
        return;
      }

      if (
        !Number.isInteger(
          mentorSettings.maximumActiveMentees
        ) ||
        mentorSettings.maximumActiveMentees < 1 ||
        mentorSettings.maximumActiveMentees > 50
      ) {
        setMessage(
          "Maximum active mentees must be a whole number between 1 and 50."
        );
        return;
      }

      if (
        !mentorSettings.accepts3Month &&
        !mentorSettings.accepts6Month &&
        !mentorSettings.accepts1Year &&
        !mentorSettings.acceptsOngoing
      ) {
        setMessage(
          "Select at least one mentorship period."
        );
        return;
      }
    }

    if (!isSupabaseConfigured()) {
      setMessage("Supabase is not configured yet. Profile saving will work once environment variables are set.");
      return;
    }

    setIsSaving(true);

    try {
      const supabase = getSupabaseBrowserClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const userId = sessionData.session?.user.id;

      if (!userId) {
        setMessage("Please log in before saving your profile.");
        return;
      }

      const { error: profileError } = await supabase
        .from("profiles")
        .upsert({
          id: userId,
          display_name: form.displayName.trim(),
          role_type: form.roleType,
          field: form.field.trim() || null,
          bio: form.bio.trim() || null,
          profile_visibility: form.profileVisibility,
          mentor_available: form.mentorAvailable,
          avatar_url: avatarPath,
        });

      if (profileError) throw profileError;

      window.dispatchEvent(new Event("fc:profile-updated"));

      if (form.mentorAvailable) {
        const { error: mentorError } = await supabase
          .from("mentor_profiles")
          .upsert({
            mentor_id: userId,
            mentorship_summary:
              mentorSettings.mentorshipSummary.trim() || null,
            mentoring_fields: parseMentoringFields(
              mentorSettings.mentoringFields
            ),
            mentoring_levels:
              mentorSettings.mentoringLevels,
            maximum_active_mentees:
              mentorSettings.maximumActiveMentees,
            preferred_frequency:
              mentorSettings.preferredFrequency,
            accepts_3_month:
              mentorSettings.accepts3Month,
            accepts_6_month:
              mentorSettings.accepts6Month,
            accepts_1_year:
              mentorSettings.accepts1Year,
            accepts_ongoing:
              mentorSettings.acceptsOngoing,
            is_accepting_requests:
              mentorSettings.isAcceptingRequests,
          });

        if (mentorError) throw mentorError;

        // Keep production offers untouched during pre-launch preparation.
        // Mentor-entered pricing is stored privately until payment activation.
        if (!PAID_MENTORSHIP_OFFERS_ENABLED && PAYMENT_SETUP_UI_ENABLED) {
          const draftRows = ([
            ["3_months", mentorSettings.accepts3Month],
            ["6_months", mentorSettings.accepts6Month],
            ["1_year", mentorSettings.accepts1Year],
            ["ongoing", mentorSettings.acceptsOngoing],
          ] as const).map(([duration, accepted]) => {
            const paymentMode = accepted && duration !== "ongoing"
              ? mentorshipPricing[duration].paymentMode
              : "free";
            return {
              mentor_id: userId,
              duration,
              payment_mode: paymentMode,
              price_amount_minor: paymentMode === "paid"
                ? parseMentorshipPriceMinor(duration)
                : 0,
              currency: "ZAR",
            };
          });
          const { error: draftError } = await supabase
            .from("mentorship_payment_offer_drafts")
            .upsert(draftRows, { onConflict: "mentor_id,duration" });
          if (draftError) throw draftError;
        } else if (PAID_MENTORSHIP_OFFERS_ENABLED) {
          // Profile changes only synchronize enabled programme periods; prices
          // are edited exclusively on the dedicated payments page.
          const { data: existingOffers, error: existingOffersError } = await supabase
            .from("mentorship_payment_offers")
            .select("duration, is_active")
            .eq("mentor_id", userId);
          if (existingOffersError) throw existingOffersError;
          const periodRows = ([
            ["3_months", mentorSettings.accepts3Month],
            ["6_months", mentorSettings.accepts6Month],
            ["1_year", mentorSettings.accepts1Year],
            ["ongoing", mentorSettings.acceptsOngoing],
          ] as const);
          const newOffers = periodRows
            .filter(([duration]) => !existingOffers?.some(offer => offer.duration === duration))
            .map(([duration, accepted]) => ({mentor_id:userId, duration, payment_mode:"free", price_amount_minor:0, currency:"ZAR", is_active:accepted}));
          if (newOffers.length) {
            const {error} = await supabase.from("mentorship_payment_offers").upsert(newOffers,{onConflict:"mentor_id,duration",ignoreDuplicates:true});
            if (error) throw error;
          }
          for (const [duration, accepted] of periodRows) {
            const previous = existingOffers?.find(offer => offer.duration === duration);
            if (previous && previous.is_active !== accepted) {
              const {error} = await supabase.from("mentorship_payment_offers")
                .update(accepted ? {is_active:true} : {is_active:false, payment_mode:"free", price_amount_minor:0})
                .eq("mentor_id",userId).eq("duration",duration);
              if (error) throw error;
            }
          }
        }
      } else {
        const { error: mentorDisableError } = await supabase
          .from("mentor_profiles")
          .update({
            is_accepting_requests: false,
          })
          .eq("mentor_id", userId);

        if (mentorDisableError) throw mentorDisableError;

        const { error: offerDisableError } =
          await supabase
            .from("mentorship_payment_offers")
            .update({ is_active: false })
            .eq("mentor_id", userId);

        if (offerDisableError) {
          throw offerDisableError;
        }
      }

      setMessage(
        form.mentorAvailable
          ? PUBLIC_PAID_MENTORSHIPS_ENABLED
            ? "Profile and mentor settings saved."
            : "Profile and mentor settings saved."
          : "Profile saved."
      );
      // Final onboarding only after the whole mentor/profile save succeeds.
      window.dispatchEvent(new Event("fc:profile-saved"));
    } catch (error) {
      setMessage(getActionErrorMessage(error, "save profile"));
    } finally {
      setIsSaving(false);
    }
  }

  if (paymentsOnly) {
    return (
      <form onSubmit={handlePaymentPricingSubmit} className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-3 sm:gap-4">
        <Link href="/profile" className="w-fit text-sm font-medium text-gray-600 hover:underline">← Back to profile</Link>
        {isLoading ? <p className="text-sm text-gray-600">Loading mentorship payments...</p> :
          PAYMENT_SETUP_UI_ENABLED && form.mentorAvailable ? (
            <>
                <section className="flex w-full min-w-0 flex-col gap-3 sm:gap-4">
                  <div>
                    <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                      <ProfileSectionIcon kind="payment" />Mentorship payments
                    </h3>
                    <p className="mt-1 text-sm text-gray-600">
                      Choose free or paid programme pricing.
                    </p>
                  </div>

                  <div className="w-full min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold">
                        Payout account
                      </h4>
                      <span className="rounded-full border px-3 py-1 text-xs font-medium">
                        {mentorPaymentAccount?.status ===
                          "active" &&
                        mentorPaymentAccount.can_receive_payments
                          ? PUBLIC_PAID_MENTORSHIPS_ENABLED
                            ? "Payout account configured"
                            : "Payout account on record"
                          : mentorPaymentAccount?.status ===
                              "pending_verification"
                            ? "Not configured"
                            : "Not configured"}
                      </span>
                    </div>

                    <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-gray-600">
                      Your banking details are encrypted in transit and securely processed by our payment provider. FieldsConnect does not store banking details.
                    </p>

                    {PUBLIC_PAID_MENTORSHIPS_ENABLED ? (
                    <div className="mt-4 grid min-w-0 grid-cols-1 gap-3">
                      <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                        Bank
                        <select
                          className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                          disabled={isLoadingPayoutBanks}
                          value={payoutBankCode}
                          onChange={(event) =>
                            setPayoutBankCode(
                              event.target.value
                            )
                          }
                        >
                          <option value="">
                            {isLoadingPayoutBanks
                              ? "Loading banks..."
                              : "Select bank"}
                          </option>
                          {payoutBanks.map((bank) => (
                            <option
                              key={bank.code}
                              value={bank.code}
                            >
                              {bank.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                        Account holder name
                        <input
                          className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                          autoComplete="name"
                          maxLength={120}
                          value={payoutAccountName}
                          onChange={(event) =>
                            setPayoutAccountName(
                              event.target.value
                            )
                          }
                          placeholder="Name registered with your bank"
                        />
                      </label>

                      <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                        Bank account number
                        <div className="relative min-w-0">
                          <input
                            className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 pr-12"
                            autoComplete="off"
                            inputMode="numeric"
                            maxLength={20}
                            type={
                              isPayoutAccountNumberVisible
                                ? "text"
                                : "password"
                            }
                            value={payoutAccountNumber}
                            onChange={(event) =>
                              setPayoutAccountNumber(
                                event.target.value.replace(
                                  /\D/g,
                                  ""
                                )
                              )
                            }
                            placeholder="Enter account number"
                          />
                          <button
                            aria-label={
                              isPayoutAccountNumberVisible
                                ? "Hide bank account number"
                                : "Show bank account number"
                            }
                            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-gray-600 hover:text-black"
                            onClick={() =>
                              setIsPayoutAccountNumberVisible(
                                (current) => !current
                              )
                            }
                            title={
                              isPayoutAccountNumberVisible
                                ? "Hide account number"
                                : "Show account number"
                            }
                            type="button"
                          >
                            {isPayoutAccountNumberVisible ? (
                              <svg
                                aria-hidden="true"
                                className="h-5 w-5"
                                fill="none"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  d="M3 3l18 18M10.6 10.7a2 2 0 002.7 2.7M9.9 4.3A10.7 10.7 0 0112 4c5.5 0 9.2 5.1 9.2 5.1a13.8 13.8 0 01-3.3 3.8M6.2 6.2C4 7.7 2.8 9.1 2.8 9.1S6.5 14.2 12 14.2c1 0 1.9-.2 2.7-.5"
                                  stroke="currentColor"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth="1.7"
                                />
                              </svg>
                            ) : (
                              <svg
                                aria-hidden="true"
                                className="h-5 w-5"
                                fill="none"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  d="M2.8 12S6.5 6.9 12 6.9 21.2 12 21.2 12 17.5 17.1 12 17.1 2.8 12 2.8 12z"
                                  stroke="currentColor"
                                  strokeLinejoin="round"
                                  strokeWidth="1.7"
                                />
                                <circle
                                  cx="12"
                                  cy="12"
                                  r="2.3"
                                  stroke="currentColor"
                                  strokeWidth="1.7"
                                />
                              </svg>
                            )}
                          </button>
                        </div>
                        <span className="text-xs font-normal text-gray-500">
                          Use the eye icon to verify the number before saving.
                        </span>
                      </label>

                      <button
                        className="w-fit rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                        disabled={isSavingPayoutAccount}
                        onClick={() =>
                          void savePayoutAccount()
                        }
                        type="button"
                      >
                        {isSavingPayoutAccount
                          ? "Saving payout account..."
                          : mentorPaymentAccount?.status ===
                                "active" &&
                              mentorPaymentAccount.can_receive_payments
                            ? "Update payout account"
                            : "Save payout account"}
                      </button>

                      {payoutMessage && (
                        <p className="text-sm text-gray-700">
                          {payoutMessage}
                        </p>
                      )}
                    </div>
                    ) : (
                      <p className="mt-3 text-sm leading-6 text-gray-600">
                        Bank account linking and changes will open after FieldsConnect verifies
                        its Paystack business activation, settlement details and production
                        credentials. Existing payout records are retained. Do not enter bank
                        account numbers in mentorship feedback or profile text.
                      </p>
                    )}
                  </div>

                  <div className="w-full min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
                    <h4 className="text-sm font-semibold">
                      Mentorship pricing
                    </h4>

                    <div className="mt-4 grid min-w-0 grid-cols-1 gap-3">
                      {(
                        [
                          [
                            "3_months",
                            "3 months",
                            mentorSettings.accepts3Month,
                          ],
                          [
                            "6_months",
                            "6 months",
                            mentorSettings.accepts6Month,
                          ],
                          [
                            "1_year",
                            "1 year",
                            mentorSettings.accepts1Year,
                          ],
                          [
                            "ongoing",
                            "Full-time / ongoing",
                            mentorSettings.acceptsOngoing,
                          ],
                        ] as const
                      )
                        .filter(
                          ([, , accepted]) => accepted
                        )
                        .map(
                          ([
                            duration,
                            label,
                          ]) => {
                            const isOngoing =
                              duration === "ongoing";
                            const pricing =
                              mentorshipPricing[
                                duration
                              ];

                            return (
                              <div
                                key={duration}
                                className="grid w-full min-w-0 grid-cols-1 gap-3 rounded-lg border p-3 lg:grid-cols-[minmax(0,1fr)_140px_180px] lg:items-end"
                              >
                                <div>
                                  <p className="text-sm font-medium">
                                    {label}
                                  </p>
                                  <p className="mt-1 text-xs text-gray-500">
                                    {isOngoing
                                      ? "Free only"
                                      : pricing.paymentMode ===
                                          "paid"
                                        ? "Paid mentorship"
                                        : "Free mentorship"}
                                  </p>
                                </div>

                                <label className="flex min-w-0 flex-col gap-2 text-xs font-medium">
                                  Type
                                  <select
                                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm"
                                    disabled={isOngoing}
                                    value={
                                      isOngoing
                                        ? "free"
                                        : pricing.paymentMode
                                    }
                                    onChange={(
                                      event
                                    ) =>
                                      updateMentorshipPricing(
                                        duration,
                                        "paymentMode",
                                        event.target.value
                                      )
                                    }
                                  >
                                    <option value="free">
                                      Free
                                    </option>
                                    <option value="paid">
                                      Paid
                                    </option>
                                  </select>
                                </label>

                                <label className="flex min-w-0 flex-col gap-2 text-xs font-medium">
                                  Programme price
                                  <div className="flex w-full min-w-0 items-center rounded-lg border bg-white px-3">
                                    <span className="text-sm text-gray-500">
                                      R
                                    </span>
                                    <input
                                      className="min-w-0 flex-1 px-2 py-2 text-sm outline-none disabled:bg-gray-50"
                                      disabled={
                                        isOngoing ||
                                        pricing.paymentMode !==
                                          "paid"
                                      }
                                      inputMode="decimal"
                                      min="0.01"
                                      step="0.01"
                                      type="number"
                                      value={pricing.price}
                                      onChange={(
                                        event
                                      ) =>
                                        updateMentorshipPricing(
                                          duration,
                                          "price",
                                          event.target.value
                                        )
                                      }
                                      placeholder="0.00"
                                    />
                                  </div>
                                </label>
                              </div>
                            );
                          }
                        )}
                    </div>

                    {PUBLIC_PAID_MENTORSHIPS_ENABLED &&
                      !(mentorPaymentAccount?.status === "active" &&
                        mentorPaymentAccount.can_receive_payments) && (
                        <p className="mt-3 text-xs text-gray-500">
                          Save your payout account before saving paid pricing.
                        </p>
                      )}
                  </div>

                </section>
              <button type="submit" className="w-fit rounded-xl bg-black hover:bg-neutral-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={isSaving || isSavingPayoutAccount}>{isSaving ? "Saving..." : "Save pricing"}</button>
            </>
          ) : (
            <p className="text-sm text-gray-600">Mentorship payments are not available for this profile. Save your mentor settings first.</p>
          )}
        {message && <p className={getMessageAlertClass(message)}>{message}</p>}
      </form>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:gap-4 sm:p-6"
    >
      {isLoading ? (
        <p className="text-sm text-gray-600">Loading profile...</p>
      ) : (
        <>
          <section className="flex min-w-0 flex-col gap-3 rounded-2xl border border-blue-100 bg-gradient-to-br from-sky-50 via-white to-blue-50 p-3 sm:gap-4 sm:p-4">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <ProfileSectionIcon kind="person" />Profile picture
            </h2>

            <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex shrink-0 flex-col items-center gap-2 sm:items-start">
                <div className={`flex items-center justify-center overflow-hidden rounded-full border-4 border-white bg-blue-50 text-sm text-blue-700 ring-2 ring-blue-100 ${selectedAvatarFile ? "h-56 w-56" : "h-32 w-32"}`}>
                  {selectedAvatarFile ? (
                    <canvas
                      ref={avatarCanvasRef}
                      aria-label="Profile picture crop. Drag to reposition in any direction, pinch to zoom at the finger midpoint, or use arrow and plus/minus keys."
                      role="img"
                      tabIndex={0}
                      className="h-full w-full cursor-grab touch-none select-none outline-offset-4 active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
                      height={256}
                      width={256}
                      onPointerDown={handleAvatarPointerDown}
                      onPointerMove={handleAvatarPointerMove}
                      onPointerUp={handleAvatarPointerEnd}
                      onPointerCancel={handleAvatarPointerEnd}
                      onLostPointerCapture={handleAvatarPointerCaptureLost}
                      onKeyDown={handleAvatarArrowKey}
                    />
                  ) : avatarPreviewUrl ? (
                    <img
                      alt="Profile preview"
                      className="h-full w-full object-cover"
                      src={avatarPreviewUrl}
                    />
                  ) : (
                    <span>No photo</span>
                  )}
                </div>
                {selectedAvatarFile && (
                  <p className="text-center text-xs text-gray-600 sm:text-left">
                    Drag in any direction · Pinch to zoom at your fingers
                  </p>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="flex w-full min-w-0 items-center justify-center">
                  <input
                    ref={avatarFileInputRef}
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    aria-label="Choose profile picture file"
                    className="sr-only"
                    tabIndex={-1}
                    type="file"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0] ?? null;
                      // Allow selecting the same photo again after a failed attempt.
                      event.currentTarget.value = "";
                      void handleAvatarSelection(file);
                    }}
                  />
                  <div className="relative inline-flex items-center">
                    <button
                      type="button"
                      className="rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-gray-900"
                      disabled={isAvatarWorking}
                      onClick={() => avatarFileInputRef.current?.click()}
                    >
                      Choose file
                    </button>
                    {(selectedAvatarFile || avatarError) && (
                      <button
                        type="button"
                        aria-label="Cancel photo selection"
                        title="Cancel and restore original picture"
                        className="absolute left-full ml-2 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200 bg-white text-gray-700 disabled:opacity-50"
                        disabled={isAvatarWorking}
                        onClick={() => {
                          if (avatarFileInputRef.current) avatarFileInputRef.current.value = "";
                          void handleAvatarSelection(null);
                        }}
                      >
                        <span aria-hidden="true" className="text-xl leading-none">×</span>
                      </button>
                    )}
                  </div>
                </div>

                {selectedAvatarFile && (
                  <div className="hidden min-w-0 gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3 sm:grid">
                    <label className="grid min-w-0 gap-1 text-sm font-medium">
                      Zoom
                      <input
                        aria-label="Profile picture zoom"
                        className="w-full"
                        max={2.5}
                        min={AVATAR_MIN_ZOOM}
                        onChange={(event) => {
                          const current = avatarTransformRef.current;
                          updateAvatarCropTransform({
                            ...current,
                            zoom: Number(event.target.value),
                          });
                        }}
                        step={0.05}
                        type="range"
                        value={avatarZoom}
                      />
                    </label>
                  </div>
                )}

                <div className={`grid min-w-0 gap-2 ${avatarPath ? "grid-cols-2" : "grid-cols-1"}`}>
                  <button
                    className="w-full min-w-0 rounded-xl bg-black hover:bg-neutral-800 px-2 py-2 text-sm font-medium text-white disabled:opacity-50"
                    disabled={
                      !selectedAvatarFile ||
                      isAvatarWorking
                    }
                    onClick={uploadAvatar}
                    type="button"
                  >
                    {isAvatarWorking
                      ? "Processing..."
                      : avatarPath
                        ? "Replace picture"
                        : "Upload picture"}
                  </button>

                  {avatarPath && (
                    <button
                      className="w-full min-w-0 rounded-lg border border-red-300 px-2 py-2 text-sm font-medium text-red-700 disabled:opacity-50"
                      disabled={isAvatarWorking}
                      onClick={deleteAvatar}
                      type="button"
                    >
                      Delete picture
                    </button>
                  )}
                </div>

                {avatarError && (
                  <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">
                    {avatarError}
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><ProfileSectionIcon kind="details" />Profile details</h2>
          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
            Display name
            <input
              className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              value={form.displayName}
              onChange={(event) => updateField("displayName", event.target.value)}
              required
            />
          </label>

          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
            Role type
            <select
              className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              value={form.roleType}
              onChange={(event) => updateField("roleType", event.target.value as RoleType)}
            >
              <option value="">Select your role</option>
              <option value="student">Student</option>
              <option value="professional">Professional</option>
              <option value="institution">Institution</option>
            </select>
          </label>

          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
            Field
            <input
              className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              value={form.field}
              onChange={(event) => updateField("field", event.target.value)}
              placeholder="Example: Pharmacy, Engineering, Finance"
            />
          </label>

          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
            Bio
            <AutoResizeTextarea
              className="min-h-28 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              value={form.bio}
              onChange={(event) => updateField("bio", event.target.value)}
              placeholder="Briefly introduce yourself."
            />
          </label>

          </section>
          <section className="flex min-w-0 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><ProfileSectionIcon kind="privacy" />Privacy</h2>
            <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
              Profile visibility
              <select
                className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                value={form.profileVisibility}
                aria-describedby={
                  form.profileVisibility === "private"
                    ? "private-profile-visibility-help"
                    : form.profileVisibility === "public"
                      ? "public-profile-visibility-help"
                      : undefined
                }
                onChange={(event) => updateField("profileVisibility", event.target.value as ProfileVisibility)}
              >
                <option value="public">Public</option>
                <option value="connections">Connections only</option>
                <option value="private">Private</option>
              </select>
            </label>
            {form.profileVisibility === "public" && (
              <p
                id="public-profile-visibility-help"
                role="status"
                className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs leading-5 text-gray-700"
              >
                Other members can view your public profile and published skills, as well as library files.
              </p>
            )}
            {form.profileVisibility === "private" && (
              <p
                id="private-profile-visibility-help"
                role="status"
                className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs leading-5 text-gray-700"
              >
                Your profile will appear under search results but your profile details, skills and library files cannot be viewed.
              </p>
            )}
          </section>

          <section className="flex w-full min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:gap-4 sm:p-4">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                <ProfileSectionIcon kind="mentor" />Mentorship
              </h2>
            </div>

            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={form.mentorAvailable}
                onChange={() =>
                  updateField(
                    "mentorAvailable",
                    !form.mentorAvailable
                  )
                }
              />

              <span>
                <span className="font-medium">
                  I am available as a mentor
                </span>

              </span>
            </label>

            {form.mentorAvailable && (
              <div className="flex w-full min-w-0 flex-col gap-4 border-t pt-4">
                <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                  Mentorship summary
                  <AutoResizeTextarea
                    className="min-h-24 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    maxLength={1000}
                    value={mentorSettings.mentorshipSummary}
                    onChange={(event) =>
                      updateMentorSetting(
                        "mentorshipSummary",
                        event.target.value
                      )
                    }
                    placeholder="Describe your experience, approach and the support you can provide."
                  />
                  <span className="text-xs font-normal text-gray-500">
                    Optional. Maximum 1,000 characters.
                  </span>
                </label>

                <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                  Mentoring fields
                  <input
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    value={mentorSettings.mentoringFields}
                    onChange={(event) =>
                      updateMentorSetting(
                        "mentoringFields",
                        event.target.value
                      )
                    }
                    placeholder="Pharmacy, Manufacturing, Leadership"
                  />
                  <span className="text-xs font-normal text-gray-500">
                    Separate multiple fields with commas.
                  </span>
                </label>

                <fieldset className="flex w-full min-w-0 flex-col gap-2">
                  <legend className="text-sm font-medium">
                    Mentee levels
                  </legend>

                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
                    {(
                      [
                        ["student", "Students"],
                        ["professional", "Professionals"],
                        ["institution", "Institutions"],
                      ] as const
                    ).map(([level, label]) => (
                      <label
                        key={level}
                        className={`flex min-w-0 items-center gap-2 rounded-lg border px-2 py-2 text-sm sm:px-3 ${level === "institution" ? "col-span-2 sm:col-span-1" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={mentorSettings.mentoringLevels.includes(
                            level
                          )}
                          onChange={() =>
                            toggleMentoringLevel(level)
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                  Preferred contact frequency
                  <select
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    value={mentorSettings.preferredFrequency}
                    onChange={(event) =>
                      updateMentorSetting(
                        "preferredFrequency",
                        event.target.value as MentorshipFrequency
                      )
                    }
                  >
                    <option value="weekly">Weekly</option>
                    <option value="fortnightly">
                      Every two weeks
                    </option>
                    <option value="monthly">Monthly</option>
                    <option value="flexible">Flexible</option>
                  </select>
                </label>

                <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                  Maximum active mentees
                  <input
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                    min={1}
                    max={50}
                    step={1}
                    type="number"
                    value={mentorSettings.maximumActiveMentees}
                    onChange={(event) =>
                      updateMentorSetting(
                        "maximumActiveMentees",
                        Number(event.target.value)
                      )
                    }
                  />
                  <span className="text-xs font-normal text-gray-500">
                    Choose a whole number between 1 and 50.
                  </span>
                </label>

                <fieldset className="flex w-full min-w-0 flex-col gap-2">
                  <legend className="text-sm font-medium">
                    Mentorship periods accepted
                  </legend>

                  <div className="grid min-w-0 grid-cols-2 gap-2">
                    <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm">
                      <input
                        type="checkbox"
                        checked={mentorSettings.accepts3Month}
                        onChange={() =>
                          updateMentorSetting(
                            "accepts3Month",
                            !mentorSettings.accepts3Month
                          )
                        }
                      />
                      3 months
                    </label>

                    <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm">
                      <input
                        type="checkbox"
                        checked={mentorSettings.accepts6Month}
                        onChange={() =>
                          updateMentorSetting(
                            "accepts6Month",
                            !mentorSettings.accepts6Month
                          )
                        }
                      />
                      6 months
                    </label>

                    <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm">
                      <input
                        type="checkbox"
                        checked={mentorSettings.accepts1Year}
                        onChange={() =>
                          updateMentorSetting(
                            "accepts1Year",
                            !mentorSettings.accepts1Year
                          )
                        }
                      />
                      1 year
                    </label>

                    <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 text-sm">
                      <input
                        type="checkbox"
                        checked={mentorSettings.acceptsOngoing}
                        onChange={() =>
                          updateMentorSetting(
                            "acceptsOngoing",
                            !mentorSettings.acceptsOngoing
                          )
                        }
                      />
                      Full-time / ongoing
                    </label>
                  </div>
                </fieldset>

                {PAYMENT_SETUP_UI_ENABLED ? (
                  <Link href="/profile/mentorship-payments" className="flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3 font-semibold hover:bg-blue-100 sm:p-4">
                    <span className="flex min-w-0 items-center gap-2 text-blue-700"><ProfileSectionIcon kind="payment" />Mentorship payments</span>
                    <svg aria-hidden="true" className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
                  </Link>
                ) : (
                <section className="w-full min-w-0 rounded-xl border border-blue-100 bg-blue-50 p-3 sm:p-4" aria-label="Mentorship payments launch status">
                  <h3 className="font-semibold">Paid mentorship option coming soon</h3>
                </section>
                )}

                <label className="flex items-center gap-3 rounded-lg border px-3 py-3 text-sm">
                  <input
                    type="checkbox"
                    checked={mentorSettings.isAcceptingRequests}
                    onChange={() =>
                      updateMentorSetting(
                        "isAcceptingRequests",
                        !mentorSettings.isAcceptingRequests
                      )
                    }
                  />
                  <span className="font-medium">
                    Accept new mentorship requests
                  </span>
                </label>
              </div>
            )}
          </section>

          <button
            className="min-h-11 w-full rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-neutral-800 disabled:opacity-50 sm:w-fit"
            type="submit"
            disabled={isSaving}
          >
            {isSaving ? "Saving..." : "Save profile"}
          </button>
        </>
      )}

      {message && <p className={getMessageAlertClass(message)}>{message}</p>}
    </form>
  );
}
