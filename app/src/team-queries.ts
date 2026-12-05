import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useAuth } from "./auth";
import { MY_COMPANIES_KEY, writeRoleCache } from "./company-role-cache";
import { keepKeptCompaniesFor } from "./kept-reads";
import { setShownCompany, shownCompanyFor } from "./lib/company-header";
import { pinReviewLine } from "./review-pin";
import { isCompanyListMissing, useTeamApi, type MyCompanies, type TeamApi } from "./team-api";

export { MY_COMPANIES_KEY };
export const TEAM_KEY = "team";
export const MY_INVITES_KEY = "my-invites";
/** FLOW-1367: how long an answer with no company counts as fresh. */
const NO_COMPANY_FRESH_MS = 5_000;

/**
 * Who the team reads answer for: the session's user, or an in-memory team's sample user (a story
 * or a dev fixture, which has no session). A sample never moves the real company header.
 */
export function useTeamUser(): { userId: string | null; signedIn: boolean; sample: boolean } {
  const { status, session } = useAuth();
  const api = useTeamApi();
  if (api.sampleUser != null) return { userId: api.sampleUser, signedIn: true, sample: true };
  return { userId: session?.user.id ?? null, signedIn: status === "authed", sample: false };
}

/**
 * FLOW-1364: the read's key and options, shared by the hook below and home-early-reads.ts (a cold Home starts it at boot, with the
 * session's user, so the role checks find it). The hook adds `enabled`.
 */
export function myCompaniesQueryOptions(client: QueryClient, api: TeamApi, userId: string | null, sample: boolean, retry: false | number = false) {
  return {
    queryKey: [MY_COMPANIES_KEY, userId],
    // A screen that waits on this read for its company (Loans) retries once, as its old read did.
    retry,
    // FLOW-804: read once a minute at most, not on every screen that asks for the role. A switch,
    // an accepted invite and sign-out start every read over; the server checks each write anyway.
    // An answer with no company yet goes stale almost at once: an invite accepted in another tab makes this user
    // a viewer, and "no company" must not keep showing them an owner's controls. FLOW-1367: not at once (0), but after a few seconds, so a
    // boot answer that lands before the screen mounts is the one that mount uses, not a second request for the same data.
    staleTime: (cached: { state: { data?: MyCompanies } }) => (cached.state.data?.role == null ? NO_COMPANY_FRESH_MS : 60_000),
    // FLOW-1352: no signal. Every role check shares this read, and a query that used its signal is cancelled when its last observer leaves, so
    // a tab change sent it again. A sign-out clears the cache instead, and a late answer then finds its query gone and saves nothing.
    queryFn: async (): Promise<MyCompanies> => {
      if (userId == null) throw new Error("no user");
      const sent = shownCompanyFor(userId);
      const data = await api.listMyCompanies();
      if (client.getQueryCache().find({ queryKey: [MY_COMPANIES_KEY, userId], exact: true }) == null) throw new Error("signed out");
      if (!sample && shownCompanyFor(userId) === sent) {
        if (data.active_id !== sent) {
          setShownCompany(userId, data.active_id);
          // The server showed another company (this user left the one sent): no screen keeps its rows.
          if (sent != null) {
            pinReviewLine(null);
            void client.resetQueries({ predicate: (cached) => cached.queryKey[0] !== MY_COMPANIES_KEY });
          }
        }
        writeRoleCache(userId, data.active_id ?? "", data.role ?? "owner");
        // FLOW-862: the device keeps no reads of a company this user no longer belongs to. FLOW-874: an answer with no
        // payload names none, so it drops nothing.
        if (!isCompanyListMissing(data)) void keepKeptCompaniesFor(client, userId, data.companies.map((company) => company.id));
      }
      return data;
    },
  };
}

/**
 * `list_my_companies` for the signed-in user. The answer names the company this request opened
 * (the `x-flow-company` header when the user still belongs to it, else the last one opened), and
 * the app shows that one from then on. A switch made while this read was out wins over its answer.
 */
export function useMyCompaniesQuery(active = true, retry: false | number = false) {
  const { userId, signedIn, sample } = useTeamUser();
  const client = useQueryClient();
  const api = useTeamApi();
  const previousUser = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const previous = previousUser.current;
    if (previous !== undefined && previous !== userId && previous != null) {
      client.removeQueries({ queryKey: [MY_COMPANIES_KEY, previous] });
    }
    previousUser.current = userId;
  }, [client, userId]);
  const canRead = api.ready();
  const query = useQuery({
    ...myCompaniesQueryOptions(client, api, userId, sample, retry),
    enabled: active && signedIn && userId != null && canRead,
  });
  return { ...query, canRead, userId, signedIn };
}

/** The pending invites addressed to the signed-in user's Google email. */
export function useMyInvitesQuery(active = true) {
  const { userId, signedIn } = useTeamUser();
  const api = useTeamApi();
  return useQuery({
    queryKey: [MY_INVITES_KEY, userId],
    enabled: active && signedIn && userId != null && api.ready(),
    queryFn: ({ signal }) => api.myInvites(signal),
  });
}

/** The shown company's team: the owner first, then members, then (for the owner) pending invites. */
export function useTeamQuery(active = true) {
  const { userId, signedIn } = useTeamUser();
  const api = useTeamApi();
  return useQuery({
    queryKey: [TEAM_KEY, userId],
    enabled: active && signedIn && userId != null && api.ready(),
    queryFn: () => api.listTeam(),
  });
}

/**
 * Shows another company: the header names it from the next request, the server saves it as the
 * one last opened (unless `opened` says accept_invite already did), and every read starts over,
 * so no screen keeps the last company's figures. A refused switch keeps the company shown before.
 */
export function useOpenCompany(): (companyId: string, options?: { opened?: boolean }) => Promise<void> {
  const client = useQueryClient();
  const { userId, sample } = useTeamUser();
  const api = useTeamApi();
  return async (companyId, options) => {
    if (userId == null) throw new Error("no user");
    // Decision 0223: a disconnect still waiting on its ביטול is this company's; it goes out before the header names another.
    // Loaded on demand: Home does not carry the connection pages' code. If it cannot load (offline before
    // it is cached, a stale chunk after a deploy), it never ran, so nothing is waiting and the switch goes on.
    try {
      const { flushDisconnects } = await import("./connection-undo");
      await flushDisconnects();
    } catch {
      // Nothing to send.
    }
    const before = shownCompanyFor(userId);
    if (!sample) setShownCompany(userId, companyId);
    if (options?.opened !== true) {
      try {
        await api.switchCompany(companyId);
      } catch (error) {
        if (!sample) setShownCompany(userId, before);
        throw error;
      }
    }
    // The review pin names a line of the last company's books.
    pinReviewLine(null);
    void client.resetQueries();
  };
}

/**
 * "+ חברה חדשה": the header is dropped, so the next reads follow the server's last opened
 * company, which create_company moves to the new one. The list is read again on the way back.
 */
export function useLeaveShownCompany(): () => void {
  const { userId, sample } = useTeamUser();
  return () => {
    if (userId != null && !sample) setShownCompany(userId, null);
  };
}
