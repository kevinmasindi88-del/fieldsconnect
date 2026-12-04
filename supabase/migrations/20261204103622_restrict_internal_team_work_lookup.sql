-- Internal lookup is used only by authorised administrative functions.
revoke execute on function public.fc_team_member_has_open_work(uuid) from public, anon, authenticated;
