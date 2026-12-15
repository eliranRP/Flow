import { useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType, type LazyExoticComponent } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { afterSignInMessage, afterSignInPath, peekSignInReturn, rememberSignInReturn, signInPathFor } from "./safe-return";
import { useAuth } from "./auth";
import { SessionProviders } from "./session-providers";
import { ColdOpenSkeleton, FullScreenFallback } from "./cold-open";
import { TabBar } from "./ui/tab-bar";
import { AuthCallbackView } from "./ui/auth-callback-view";
import { ThemeColor } from "./components/ThemeColor";
import { getSupabase } from "./lib/supabase";
import { loadReadSchemas } from "./load-read-schemas";
import { useHomePreview, usePreviewMode } from "./preview";
import { readSheetBackground } from "./sheet-background";
import { LedgerFocusRefresh } from "./books-focus";
import { ListHoldRoot } from "./list-hold";
import { TxnAnnouncer } from "./txn-nav";
import { BooksProvider } from "./use-books";
import { detectInstallMode, isStandalone, listenForInstallPrompt } from "./ui/install-prompt";
import { DropRestoredSheet, ScrollMemory, useGoBack } from "./ui/back";
import { EdgeSwipeBack } from "./ui/edge-back";
import { PullRefresh } from "./ui/pull-refresh";
import { HomeScreen } from "./screens/HomeScreen";
import { SetupLanding, SetupResume } from "./setup/entry";
import { INVITES_PATH, landingWithInvites } from "./invite-landing";
import { useKeyboardInset } from "./ui/keyboard-inset";
import { preloadScreens, preloadSheet, screenLoaders } from "./screen-loaders";
import { whenReadsSettle } from "./reads-settled";
import { ScreenSuspense } from "./screen-suspense";
import { PrefetchProjects } from "./prefetch";
import { SignInScreen } from "./screens/SignInScreen";
import { AddForm, AddRoute } from "./routes/add";
import { LoanRoutes } from "./routes/loans";
import { ProjectRoutes } from "./routes/projects";
import { SearchRoute } from "./routes/search";
import { SetupRoutes } from "./routes/setup";
import { SettingsRoutes } from "./routes/settings";
import { TransfersRoute, UnpaidInvoiceRoute, UnpaidRoute, UtilityRefundsRoute } from "./routes/unpaid";

// The status bar's cover loads after the first paint: nothing scrolls under the clock before then.
const StatusCover = lazy(() => import("./ui/status-cover").then((m) => ({ default: m.StatusCover })));
const CompanyProfitScreen = lazy(() => screenLoaders.companyProfit().then((m) => ({ default: m.CompanyProfitScreen })));
const ReportsScreen = lazy(() => screenLoaders.reports().then((m) => ({ default: m.ReportsScreen })));
const MemberReportScreen = lazy(() => screenLoaders.reportMember().then((m) => ({ default: m.MemberReportScreen })));
const PnlReportScreen = lazy(() => screenLoaders.reportPnl().then((m) => ({ default: m.PnlReportScreen })));
const BalanceReportScreen = lazy(() => screenLoaders.reportBalance().then((m) => ({ default: m.BalanceReportScreen })));
const ReportLinesScreen = lazy(() => screenLoaders.reportLines().then((m) => ({ default: m.ReportLinesScreen })));
const ReportAccountScreen = lazy(() => screenLoaders.reportAccount().then((m) => ({ default: m.ReportAccountScreen })));
const ReviewScreen = lazy(() => screenLoaders.review().then((m) => ({ default: m.ReviewScreen })));
const ChangeForm = lazy(() => screenLoaders.changeForm().then((m) => ({ default: m.ChangeForm })));
const FiledTodayScreen = lazy(() => screenLoaders.filedToday().then((m) => ({ default: m.FiledTodayScreen })));
const TransactionScreen = lazy(() => screenLoaders.transaction().then((m) => ({ default: m.TransactionScreen })));
const CashLinesScreen = lazy(() => screenLoaders.cashLines().then((m) => ({ default: m.CashLinesScreen })));
const ForecastScreen = lazy(() => screenLoaders.forecast().then((m) => ({ default: m.ForecastScreen })));
const CompanyNextMonthScreen = lazy(() => screenLoaders.companyNextMonth().then((m) => ({ default: m.CompanyNextMonthScreen })));
const RecurringScreen = lazy(() => screenLoaders.recurring().then((m) => ({ default: m.RecurringScreen })));
const RecurringChangesScreen = lazy(() => screenLoaders.recurringChanges().then((m) => ({ default: m.RecurringChangesScreen })));
const AmountChangesScreen = lazy(() => screenLoaders.amountChanges().then((m) => ({ default: m.AmountChangesScreen })));
const RecurringChargeScreen = lazy(() => screenLoaders.recurringCharge().then((m) => ({ default: m.RecurringChargeScreen })));
const LineSplitScreen = lazy(() => screenLoaders.lineSplit().then((m) => ({ default: m.LineSplitScreen })));
const JournalComposerScreen = lazy(() => screenLoaders.journalComposer().then((m) => ({ default: m.JournalComposerScreen })));
const HelpScreen = lazy(() => screenLoaders.help().then((m) => ({ default: m.HelpScreen })));
const LegalScreen = lazy(() => screenLoaders.legal().then((m) => ({ default: m.LegalScreen })));
const InstallScreen = lazy(() => screenLoaders.install().then((m) => ({ default: m.InstallScreen })));
const InvitesScreen = lazy(() => screenLoaders.invites().then((m) => ({ default: m.InvitesScreen })));

/**
 * Dev and e2e fixtures. Every use sits behind import.meta.env.DEV, so a production build drops
 * them; the pure mark lets the bundler drop the lazy() calls too.
 */
const DevTransactionGate = /* @__PURE__ */ lazy(() => import("./dev/routes/transaction").then((m) => ({ default: m.DevTransactionGate })));
const DevRoutes = /* @__PURE__ */ lazy(() => import("./dev/routes/render").then((m) => ({ default: m.DevRoutes })));
const devFixtures = () => import("./dev/routes/render");

// The dev server serves each module on request, so a screen loaded on its tap would wait for a
// chain of requests there. In dev every screen and fixture is fetched at start, as before FLOW-804.
if (import.meta.env.DEV) {
  // The e2e sweeps wait for this mark, so a screen or sheet never mounts between their look and their tap.
  void Promise.all([preloadScreens(Infinity), devFixtures().then((m) => m.preloadDevFixtures())])
    .catch(() => undefined)
    .then(() => {
      document.documentElement.dataset.screensLoaded = "1";
    });
}

export function App() {
  useKeyboardInset();
  const queryClient = useQueryClient();
  useEffect(() => {
    listenForInstallPrompt();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Tab") document.documentElement.dataset.keyboard = "true";
    }
    function onPointer() {
      delete document.documentElement.dataset.keyboard;
      // FLOW-425: a tap on a sheet opener starts the sheet code before its click opens the sheet.
      void preloadSheet();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, []);
  useEffect(() => {
    // The dev server already fetched every screen at start (below the imports).
    if (import.meta.env.DEV) return;
    // After the page has loaded and its first reads have settled (capped), then on idle, so the
    // other screens never compete with Home's own reads and first paint.
    let idle = 0;
    let cancelSettle: () => void = () => undefined;
    function preload() {
      idle = typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(() => void preloadScreens(), { timeout: 3000 })
        : window.setTimeout(() => void preloadScreens(), 1000);
    }
    function schedule() {
      cancelSettle = whenReadsSettle(queryClient, preload);
    }
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    return () => {
      window.removeEventListener("load", schedule);
      cancelSettle();
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, [queryClient]);
  return (
    <SessionProviders>
      <BooksProvider>
        <ThemeColor />
        <LedgerFocusRefresh />
        <ListHoldRoot />
        <ScrollMemory />
        <DropRestoredSheet />
        <EdgeSwipeBack />
        {/* FLOW-1039, FLOW-1042: one pull to refresh for every routed screen (the page scrolls the
            window); the screen comes down with the finger, and the bars it pins stay put. */}
        <PullRefresh>
          <div className="mx-auto min-h-dvh w-full max-w-content bg-bg text-text">
            <AppRoutes />
          </div>
        </PullRefresh>
      </BooksProvider>
    </SessionProviders>
  );
}

function AppRoutes() {
  const location = useLocation();
  const background = readSheetBackground(location.state);
  return (
    <>
      <SetupLanding />
      <ScreenSuspense>
        <Routes location={background ?? location}>
            <Route path="/sign-in" element={<SignInScreen />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/preview" element={<Navigate to="/?preview=1" replace />} />
            <Route path="/terms" element={<LegalScreen kind="terms" />} />
            <Route path="/privacy" element={<LegalScreen kind="privacy" />} />
            <Route path="/cookies" element={<LegalScreen kind="cookies" />} />
            <Route path="/accessibility" element={<LegalScreen kind="accessibility" />} />
            <Route path="/help" element={<HelpScreen />} />
            {import.meta.env.DEV ? (
              <>
                <Route path="/e2e/*" element={<DevRoutes />} />
                <Route path="/reviewer/*" element={<ReviewerPreviewRoute />} />
              </>
            ) : import.meta.env.VITE_REVIEWER_BUILD === "1" ? (
              <Route path="/reviewer/*" element={<ReviewerPreviewRoute />} />
            ) : null}
            <Route element={<RequireAuth />}>
              <Route element={<FullScreen />}>
                {SetupRoutes()}
                <Route path="invites" element={<InvitesScreen />} />
                {SearchRoute()}
                <Route path="transactions/:transactionId/split-category" element={<LineSplitScreen />} />
                <Route path="transactions/:transactionId/journal" element={<JournalComposerScreen />} />
                <Route path="install" element={<InstallRoute />} />
              </Route>
              <Route element={<Shell />}>
                <Route element={<HomeWithSheet />}>
                  <Route index element={null} />
                  {AddRoute()}
                </Route>
                {/* FLOW-413: Home is the month's cash; its rows open the profit view, a month, and a month's lines. */}
                <Route path="profit" element={<CompanyProfitScreen />} />
                <Route path="reports" element={<ReportsScreen />} />
                <Route path="reports/pnl" element={<PnlReportScreen />} />
                <Route path="reports/balance" element={<BalanceReportScreen />} />
                <Route path="reports/member" element={<MemberReportScreen />} />
                <Route path="reports/lines" element={<ReportLinesScreen />} />
                <Route path="reports/account" element={<ReportAccountScreen />} />
                <Route path="cash/:month/:side/:currency" element={<CashLinesScreen />} />
                {ProjectRoutes()}
                <Route element={<ReviewWithSheet />}>
                  <Route path="review" element={null} />
                  <Route path="review/all" element={null} />
                  <Route path="review/change" element={<ChangeForm />} />
                </Route>
                <Route path="review/filed" element={<FiledTodayScreen />} />
                {UnpaidRoute()}
                {TransfersRoute()}
                {UtilityRefundsRoute()}
                <Route path="missing-bills" element={<RecurringRedirect />} />
                <Route path="recurring" element={<RecurringScreen />} />
                <Route path="recurring/changes" element={<RecurringChangesScreen />} />
                <Route path="recurring/amounts" element={<AmountChangesScreen />} />
                <Route path="recurring/:direction/:partyId" element={<RecurringChargeScreen />} />
                {UnpaidInvoiceRoute()}
                <Route path="transactions/:transactionId" element={<TransactionRoute />} />
                {/* MonthForecastEdit: a row's page opens over the list, which stays mounted under it. */}
                {/* FLOW-1000: the company's צפי for next month, from the card on Home and on Projects. */}
                <Route path="forecast/next" element={<CompanyNextMonthScreen />} />
                <Route path="forecast" element={<ForecastScreen />}>
                  <Route path="item/:itemKey" element={null} />
                </Route>
                {SettingsRoutes()}
                {LoanRoutes()}
              </Route>
            </Route>
        </Routes>
      </ScreenSuspense>
        {background ? (
          <ScreenSuspense>
            <Routes>
              <Route path="add" element={<AddForm />} />
              <Route path="review/change" element={<ChangeForm />} />
            </Routes>
          </ScreenSuspense>
        ) : null}
      </>
    );
}

function RequireAuth() {
  const preview = usePreviewMode();
  const { status } = useAuth();
  const location = useLocation();
  if (preview) return <Outlet />;
  // FLOW-1140: the route's own loading frame, in its own outlet, not Home's.
  if (status === "loading") return <ColdOpenSkeleton />;
  if (status !== "authed") return <Navigate to={signInPathFor(`${location.pathname}${location.search}`)} replace />;
  return <Outlet />;
}

function HomeWithSheet() {
  return (
    <>
      <HomeScreen />
      <ScreenSuspense>
        <Outlet />
      </ScreenSuspense>
    </>
  );
}

function ReviewWithSheet() {
  // FLOW-1020: the list's first page is read on the tap, beside Review's code, not after it. use-review loads
  // on its own here, so Home's entry does not carry it.
  const client = useQueryClient();
  const preview = useHomePreview();
  const [params] = useSearchParams();
  const project = params.get("project");
  useEffect(() => {
    if (preview !== "off") return;
    void import("./use-review").then(({ prefetchReviewList }) => prefetchReviewList(client, preview, project)).catch(() => undefined);
  }, [client, preview, project]);
  return (
    <>
      {/* No boundary of its own: while Review's code loads, the screen that opened it stays up. */}
      <ReviewScreen />
      <ScreenSuspense>
        <Outlet />
      </ScreenSuspense>
    </>
  );
}

function InstallRoute() {
  const location = useLocation();
  const goBack = useGoBack();
  const search = location.search;
  if (isStandalone()) return <Navigate to={`/settings${search}`} replace />;
  return (
    <InstallScreen
      mode={detectInstallMode()}
      onDismiss={() => {
        goBack(`/settings${search}`);
      }}
    />
  );
}

/** A local split so each mode can be saved without writing a ledger row. */
function ReviewerPreviewRoute() {
  const preview = useRef<LazyExoticComponent<ComponentType> | null>(null);
  if (preview.current == null) {
    preview.current = lazy(() => import("./reviewer-preview").then((mod) => ({ default: mod.ReviewerPreview })));
  }
  const Preview = preview.current;
  return (
    <ScreenSuspense>
      <Preview />
    </ScreenSuspense>
  );
}

function TransactionRoute() {
  const { transactionId = "" } = useParams();
  // A new card per id: prev and next keep this route mounted, and the card holds per-row state.
  return (
    <TxnAnnouncer>
      {import.meta.env.DEV ? <DevTransactionGate key={transactionId} /> : <TransactionScreen key={transactionId} />}
    </TxnAnnouncer>
  );
}

function Shell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Suspense fallback={null}>
        <StatusCover />
      </Suspense>
      <SetupResume />
      <PrefetchProjects />
      <div className="below-tabbar flex min-h-0 min-w-0 flex-1 flex-col">
        {/* A screen that is still loading keeps the tab bar on screen. */}
        <ScreenSuspense>
          <Outlet />
        </ScreenSuspense>
      </div>
      <TabBar />
    </div>
  );
}

function FullScreen() {
  return (
    <div className="safe-bottom min-h-dvh">
      {/* FLOW-1140: opened from a tab, this boundary is new, so it shows the screen's bar and blocks
          (after 300ms) while the code loads; a boundary already on screen keeps the screen up. */}
      <ScreenSuspense fallback={<FullScreenFallback />}>
        <Outlet />
      </ScreenSuspense>
    </div>
  );
}

function AuthCallback() {
  const navigate = useNavigate();
  const [message, setMessage] = useState("מתחברים…");
  const cancelled = useRef(false);

  useEffect(() => {
    const client = getSupabase();
    if (!client) {
      console.error("Auth callback has no Supabase client.");
      void navigate("/sign-in?error=config", { replace: true });
      return;
    }
    cancelled.current = false;
    const stopped = (): boolean => cancelled.current;
    const stored = peekSignInReturn();
    const back = stored ? `&return=${encodeURIComponent(stored)}` : "";
    client.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (stopped()) return;
        if (error || !data.session) {
          const params = new URLSearchParams(window.location.search);
          const code = params.get("error") ?? "server_error";
          console.error("Auth callback session error", code);
          void navigate(`/sign-in?error=${encodeURIComponent(code)}${back}`, { replace: true });
          return;
        }
        const home = await client.rpc("get_home");
        if (stopped()) return;
        if (home.error) {
          console.error("Auth callback get_home failed", home.error.message);
          void navigate(`/sign-in?error=server_error${back}`, { replace: true });
          return;
        }
        const schemas = await loadReadSchemas();
        if (stopped()) return;
        const summary = schemas.homeSummarySchema.parse(home.data);
        // FLOW-601: no company yet and open invites: the invites first (mockup invite-3).
        const landing = await landingWithInvites(client, Boolean(summary.company_id), afterSignInPath(Boolean(summary.company_id), stored));
        if (stopped()) return;
        rememberSignInReturn(null);
        setMessage(landing === INVITES_PATH ? "נכנסתם. יש לכם הזמנות." : afterSignInMessage(Boolean(summary.company_id), stored));
        void navigate(landing, { replace: true });
      })
      .catch((error: unknown) => {
        console.error("Auth callback failed", error);
        if (stopped()) return;
        void navigate(`/sign-in?error=server_error${back}`, { replace: true });
      });
    return () => {
      cancelled.current = true;
    };
  }, [navigate]);

  return <AuthCallbackView message={message} />;
}

/** FLOW-447: the old missing-bills address (Home's rows link to it) opens קבועים, keeping its query and hash. */
function RecurringRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/recurring", search, hash }} replace />;
}
