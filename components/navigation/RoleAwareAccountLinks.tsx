"use client";

import Link from "next/link";
import { InstallFieldsConnect } from "@/components/navigation/InstallFieldsConnect";
import { useEffect, useId, useState } from "react";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/browser";

type PlatformRole =
  | "user"
  | "moderator"
  | "senior_moderator"
  | "admin";

type RoleAwareAccountLinksProps = {
  pathname: string;
};

function closeAccountDropdown(
  event: React.MouseEvent<HTMLAnchorElement>
) {
  event.currentTarget
    .closest("details")
    ?.removeAttribute("open");
}

function accountLinkClass(isActive: boolean) {
  return [
    "block rounded-lg px-3 py-2 text-sm",
    isActive
      ? "bg-gray-100 font-medium text-gray-950"
      : "text-gray-700 hover:bg-gray-50",
  ].join(" ");
}

export function RoleAwareAccountLinks({
  pathname,
}: RoleAwareAccountLinksProps) {
  const [platformRole, setPlatformRole] =
    useState<PlatformRole>("user");

  const [currentUserId, setCurrentUserId] =
    useState<string | null>(null);

  const [isFcTeamMember, setIsFcTeamMember] =
    useState(false);

  const [hasDadAccess, setHasDadAccess] =
    useState(false);

  const [hasMarketAccess, setHasMarketAccess] = useState(false);
  const [hasJuniorAccess, setHasJuniorAccess] = useState(false);
  const [hasJuniorInvite, setHasJuniorInvite] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const realtimeInstanceId = useId();

  useEffect(() => {
    let isMounted = true;

    async function loadRoleAccess() {
      if (!isSupabaseConfigured()) {
        if (isMounted) setIsLoading(false);
        return;
      }

      try {
        const supabase = getSupabaseBrowserClient();

        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (!sessionData.session?.user) {
          return;
        }

        if (isMounted) {
          setCurrentUserId(
            sessionData.session.user.id
          );
        }

        const [roleResult, teamResult, dadResult, marketResult, juniorResult, juniorInvite] =
          await Promise.all([
            supabase.rpc("current_platform_role"),
            supabase.rpc("is_fc_team_member"),
            supabase.rpc("has_dad_access"),
            supabase.from("market_preview_members").select("profile_id").eq("profile_id", sessionData.session.user.id).maybeSingle(),
            supabase.from("junior_fc_mod_members").select("user_id").eq("user_id", sessionData.session.user.id).maybeSingle(),
            supabase.from("junior_fc_mod_invites").select("status,expires_at").eq("learner_id",sessionData.session.user.id).maybeSingle(),
          ]);

        if (roleResult.error) throw roleResult.error;
        if (teamResult.error) throw teamResult.error;

        if (dadResult.error) {
          console.warn(
            "Unable to load DAD access:",
            dadResult.error
          );
        }

        if (!isMounted) return;

        setHasMarketAccess(!marketResult.error && Boolean(marketResult.data));
        setHasJuniorAccess(!juniorResult.error && Boolean(juniorResult.data));
        setHasJuniorInvite(!juniorInvite.error && juniorInvite.data?.status === "pending" && new Date(juniorInvite.data.expires_at).getTime() > Date.now());

        setPlatformRole(
          (roleResult.data ?? "user") as PlatformRole
        );

        setIsFcTeamMember(Boolean(teamResult.data));

        setHasDadAccess(
          !dadResult.error && Boolean(dadResult.data)
        );
      } catch (error) {
        console.error(
          "Unable to load account workspace access:",
          error
        );
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void loadRoleAccess();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (
      !currentUserId ||
      !isSupabaseConfigured()
    ) {
      return;
    }

    const supabase = getSupabaseBrowserClient();

    const channel = supabase
      .channel(
        `account-fc-team-access-${currentUserId}-${realtimeInstanceId}`
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "fc_team_members",
          filter: `user_id=eq.${currentUserId}`,
        },
        (payload) => {
          const updatedMembership = payload.new as {
            revoked_at?: string | null;
          };

          const membershipIsActive =
            !updatedMembership.revoked_at;

          setIsFcTeamMember(membershipIsActive);

          if (!membershipIsActive) {
            window.location.replace("/");
          }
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
      !isSupabaseConfigured()
    ) {
      return;
    }

    const supabase = getSupabaseBrowserClient();

    const channel = supabase
      .channel(
        `account-fc-team-notifications-${currentUserId}-${realtimeInstanceId}`
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${currentUserId}`,
        },
        (payload) => {
          const notification = payload.new as {
            notification_type?: string;
          };

          const membershipEnded = [
            "fc_team_removed",
            "fc_team_leave_approved",
          ].includes(
            notification.notification_type ?? ""
          );

          if (!membershipEnded) {
            return;
          }

          setIsFcTeamMember(false);

          window.location.replace("/");
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId]);
  const canAccessModeration = [
    "moderator",
    "senior_moderator",
    "admin",
  ].includes(platformRole);

  const canAccessFeedbackReview =
    platformRole === "admin" || isFcTeamMember;

  const canAccessFcTeam =
    platformRole === "senior_moderator" ||
    platformRole === "admin" ||
    isFcTeamMember;

  if (isLoading) {
    return null;
  }

  return (
    <>
      <InstallFieldsConnect />

      {(hasJuniorAccess || hasJuniorInvite) && (
        <Link className={accountLinkClass(pathname === "/junior-fc-mod")} href="/junior-fc-mod" onClick={closeAccountDropdown}>{hasJuniorAccess ? "Junior FC Mod" : "Recruitment invitation"}</Link>
      )}

      {hasMarketAccess && (
        <Link className={accountLinkClass(pathname.startsWith("/market"))} href="/market" onClick={closeAccountDropdown}>Kiosk</Link>
      )}

      {hasDadAccess && (
        <Link
          className={accountLinkClass(
            pathname.startsWith("/dad")
          )}
          href="/dad"
          onClick={closeAccountDropdown}
        >
          Data Analytics Dashboard
        </Link>
      )}

      <Link
        className={accountLinkClass(
          pathname === "/feedback"
        )}
        href="/feedback"
        onClick={closeAccountDropdown}
      >
        Feedback
      </Link>

      {platformRole === "admin" && (
        <Link
          className={accountLinkClass(
            pathname === "/admin-access" ||
            pathname.startsWith("/feedback/manage") ||
            pathname.startsWith("/feedback/team") ||
            pathname.startsWith("/moderation")
          )}
          href="/admin-access"
          onClick={closeAccountDropdown}
        >
          Admin access
        </Link>
      )}
      {platformRole !== "admin" && canAccessFeedbackReview && (
        <Link className={accountLinkClass(pathname.startsWith("/feedback/manage"))} href="/feedback/manage" onClick={closeAccountDropdown}>Feedback Review</Link>
      )}
      {platformRole !== "admin" && canAccessFcTeam && (
        <Link className={accountLinkClass(pathname.startsWith("/feedback/team"))} href="/feedback/team" onClick={closeAccountDropdown}>FC Team</Link>
      )}
      {platformRole !== "admin" && canAccessModeration && (
        <Link className={accountLinkClass(pathname.startsWith("/moderation"))} href="/moderation/dashboard" onClick={closeAccountDropdown}>Moderation</Link>
      )}
    </>
  );
}