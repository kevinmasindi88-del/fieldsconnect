"use client";

import { usePrivateMediaUrl } from "@/lib/media/private-media";
const AVATAR_BUCKET = "profile-avatars";

type ProfileAvatarProps = {
  avatarPath?: string | null;
  displayName?: string | null;
  size?: number;
};

export function ProfileAvatar({ avatarPath, displayName, size = 36 }: ProfileAvatarProps) {
  const imageUrl = usePrivateMediaUrl(AVATAR_BUCKET, avatarPath);

  const initials = getInitials(displayName);

  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border bg-gray-100 text-xs font-semibold text-gray-600"
      style={{ height: size, width: size }}
      aria-label={displayName ? `${displayName} profile picture` : "Profile picture"}
    >
      {imageUrl ? (
        <img alt="" className="h-full w-full object-cover" src={imageUrl} />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}

function getInitials(displayName?: string | null) {
  if (!displayName?.trim()) return "?";

  return displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}
