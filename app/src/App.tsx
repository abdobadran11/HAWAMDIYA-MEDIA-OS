import { RecoveryRedirect, TeamInvite, TeamLogin } from '@/pages/TeamAuth';
import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { UpdateBanner } from '@/ui/UpdateBanner';
import { DataNotice } from '@/ui/DataNotice';
import { AppProvider, useApp } from '@/app/context';
import { useWorkUnit } from '@/app/units';
import { AppLayout, Guard, PublicLayout } from '@/app/layouts';
import { AcceptInvite, Login, NotFound } from '@/pages/Auth';
import { About, Privacy, ContentDetail, DirectoryPublic, Documents, Events, Gallery, News, OrgPublic, PodcastEpisodePublic, PodcastPublic, StatsPublic, Videos } from '@/pages/public/pages';
import { Home } from '@/pages/public/Home';
import { UnitPublic } from '@/pages/public/Unit';
import Approvals from '@/pages/app/Approvals';
import Notifications from '@/pages/app/Notifications';
import Decisions from '@/pages/app/Decisions';
import SearchPage from '@/pages/app/Search';
import Profile from '@/pages/app/Profile';
import Site from '@/pages/app/Site';
import Updates from '@/pages/app/Updates';
import Demo from '@/pages/app/Demo';
const Developer = lazy(() => import('@/pages/app/Developer'));
const Legal = lazy(() => import('@/pages/app/Legal'));
const Support = lazy(() => import('@/pages/app/Support'));
const Backup = lazy(() => import('@/pages/app/Backup'));
const TeamBackup = lazy(() => import('@/pages/app/TeamBackup'));
const Help = lazy(() => import('@/pages/app/Help'));
const Status = lazy(() => import('@/pages/app/Status'));
const Design = lazy(() => import('@/pages/app/Design'));

// Heavy modules (calendar, charts, long forms) are split out of the first load.
const CalendarPublic = lazy(() => import('@/pages/public/CalendarPublic'));
const Dashboard = lazy(() => import('@/pages/app/Dashboard'));
const Tasks = lazy(() => import('@/pages/app/Tasks'));
const Plans = lazy(() => import('@/pages/app/Plans'));
const Podcast = lazy(() => import('@/pages/app/Podcast'));
const CalendarPage = lazy(() => import('@/pages/app/Calendar'));
const Messages = lazy(() => import('@/pages/app/Messages'));
const Cms = lazy(() => import('@/pages/app/Cms'));
const Finance = lazy(() => import('@/pages/app/Finance'));
const Gear = lazy(() => import('@/pages/app/Gear'));
const ArchivePage = lazy(() => import('@/pages/app/Archive'));
const Kb = lazy(() => import('@/pages/app/Kb'));
const Team = lazy(() => import('@/pages/app/Team'));
const Reports = lazy(() => import('@/pages/app/Reports'));
const Admin = lazy(() => import('@/pages/app/Admin'));

const UnitDashboard = lazy(() => import('@/pages/app/UnitDashboard'));
const Control = lazy(() => import('@/pages/app/Control'));
const Members = lazy(() => import('@/pages/app/Members').then((m) => ({ default: m.Members })));
const TeamProfile = lazy(() => import('@/pages/app/Members').then((m) => ({ default: m.TeamProfile })));
// the shared version keeps people on the server; Preview keeps its synthetic screens
const AdminPage = () => { const { team } = useApp(); return team ? <Members team={team} /> : <Admin />; };
const ProfilePage = () => { const { team } = useApp(); return team ? <Suspense fallback={null}><TeamProfile team={team} /></Suspense> : <Profile />; };
const BackupPage = () => { const { team } = useApp(); return team ? <TeamBackup team={team} /> : <Backup />; };
const InvitePage = () => { const { team } = useApp(); return team ? <TeamInvite team={team} /> : <AcceptInvite />; };
const Landing = () => { const { team, can } = useApp(); const { central } = useWorkUnit(); return team ? <Navigate to={central && can('developer.view') ? '/app/control' : '/app/unit'} replace /> : <Dashboard />; };
const SignupPage = () => { const { team } = useApp(); return team ? <TeamLogin team={team} initial="signup" /> : <Navigate to="/login" replace />; };
const Loading = () => <div className="p-8 text-center text-muted" role="status">جارٍ التحميل…</div>;
const G = ({ perm, children }: { perm?: Parameters<typeof Guard>[0]['perm']; children: React.ReactNode }) => <Guard perm={perm}><Suspense fallback={<Loading />}>{children}</Suspense></Guard>;

export default function App({ instance }: { instance?: React.ComponentProps<typeof AppProvider>['instance'] }) {
  return (
    <AppProvider instance={instance}>
      <HashRouter useTransitions={false}>
        <RecoveryRedirect />
        <UpdateBanner />
        <DataNotice />
        <ErrorBoundary>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<Home />} />
            <Route path="about" element={<About />} />
            <Route path="privacy" element={<Privacy />} />
            <Route path="unit/:id" element={<UnitPublic />} />
            <Route path="news" element={<News />} />
            <Route path="news/:id" element={<ContentDetail />} />
            <Route path="events" element={<Events />} />
            <Route path="events/:id" element={<ContentDetail />} />
            <Route path="gallery" element={<Gallery />} />
            <Route path="videos" element={<Videos />} />
            <Route path="documents" element={<Documents />} />
            <Route path="podcast" element={<PodcastPublic />} />
            <Route path="podcast/:id" element={<PodcastEpisodePublic />} />
            <Route path="org" element={<OrgPublic />} />
            <Route path="directory" element={<DirectoryPublic />} />
            <Route path="calendar" element={<CalendarPublic />} />
            <Route path="stats" element={<StatsPublic />} />
            <Route path="login" element={<Login />} />
            <Route path="signup" element={<SignupPage />} />
            <Route path="invite/:id" element={<InvitePage />} />
          </Route>
          <Route path="app" element={<AppLayout />}>
            <Route index element={<G><Landing /></G>} />
            <Route path="unit" element={<G perm="content.read_drafts"><UnitDashboard /></G>} />
            <Route path="control" element={<G perm="developer.view"><Control /></G>} />
            <Route path="search" element={<SearchPage />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="demo" element={<Demo />} />
          <Route path="updates" element={<Updates />} />
            <Route path="legal" element={<G perm="legal.view"><Legal /></G>} />
            <Route path="support" element={<G perm="support.view"><Support /></G>} />
            <Route path="backup" element={<G perm="backup.view"><BackupPage /></G>} />
            <Route path="help" element={<G perm="support.view"><Help /></G>} />
            <Route path="status" element={<G perm="support.view"><Status /></G>} />
            <Route path="design" element={<G perm="design.view"><Design /></G>} />
            <Route path="developer" element={<G perm="developer.view"><Developer /></G>} />
          <Route path="site" element={<G perm={['site.manage', 'content.approve']}><Site /></G>} />
            <Route path="approvals" element={<G perm={['approvals.view_own', 'approvals.view_all']}><Approvals /></G>} />
            <Route path="decisions" element={<G perm="decisions.view"><Decisions /></G>} />
            <Route path="plans" element={<G perm="plans.view"><Plans /></G>} />
            <Route path="tasks" element={<G perm="tasks.view_own"><Tasks /></G>} />
            <Route path="podcast" element={<G perm="podcast.view"><Podcast /></G>} />
            <Route path="calendar" element={<G perm="calendar.view"><CalendarPage /></G>} />
            <Route path="messages" element={<G perm="messages.view"><Messages /></G>} />
            <Route path="cms" element={<G perm="content.read_drafts"><Cms /></G>} />
            <Route path="finance" element={<G perm={['finance.view', 'finance.view_own']}><Finance /></G>} />
            <Route path="gear" element={<G perm="gear.view"><Gear /></G>} />
            <Route path="archive" element={<G perm="archive.view"><ArchivePage /></G>} />
            <Route path="kb" element={<G perm="kb.read_internal"><Kb /></G>} />
            <Route path="team" element={<G perm={['team.view', 'training.view']}><Team /></G>} />
            <Route path="reports" element={<G perm="reports.view"><Reports /></G>} />
            <Route path="admin" element={<G perm={['accounts.review', 'audit.view']}><AdminPage /></G>} />
          </Route>
          <Route path="home" element={<Navigate to="/" replace />} />
          <Route path="*" element={<PublicLayout />}><Route path="*" element={<NotFound />} /></Route>
        </Routes>
        </ErrorBoundary>
      </HashRouter>
    </AppProvider>
  );
}
