import {lazy,Suspense,useEffect,useState} from 'react'
import {BrowserRouter,Navigate,Outlet,Route,Routes,Link} from 'react-router-dom'
import {AuthProvider,useAuth} from './context/AuthContext'
import {AppLayout,PageLoading} from './components/Layout'
import {checkAdminAccess} from './services/admin'
import {isSupabaseConfigured} from './lib/supabase'
import {Alert} from './components/UI'
import {ArrowRight,ExternalLink,ShieldAlert} from 'lucide-react'
const AuthPage=lazy(()=>import('./pages/AuthPageFlow').then(module=>({default:module.AuthPage})))
const Dashboard=lazy(()=>import('./pages/Dashboard'))
const Leaderboard=lazy(()=>import('./pages/Leaderboard'))
const CreateRoom=lazy(()=>import('./pages/Rooms').then(module=>({default:module.CreateRoom})))
const JoinRoom=lazy(()=>import('./pages/Rooms').then(module=>({default:module.JoinRoom})))
const Profile=lazy(()=>import('./pages/Profile'))
const Auctions=lazy(()=>import('./pages/Auctions'))
const Players=lazy(()=>import('./pages/Players'))
const Teams=lazy(()=>import('./pages/Teams'))
const HelpSupport=lazy(()=>import('./pages/HelpSupport'))
const Trades=lazy(()=>import('./pages/Trades'))
const PlayingXI=lazy(()=>import('./pages/PlayingXI'))
const PublicSubmittedXI=lazy(()=>import('./pages/PublicSubmittedXI'))
const TeamAnalysis=lazy(()=>import('./pages/TeamAnalysis'))
const AuctionSetup=lazy(()=>import('./pages/AuctionSetup'))
const LiveAuction=lazy(()=>import('./pages/LiveAuction'))
const RoomLobbyRoute=lazy(()=>import('./pages/RoomLobbyRoute'))
const RoomInviteJoin=lazy(()=>import('./pages/RoomInviteJoin'))
const AdminDashboard=lazy(()=>import('./pages/AdminDashboard'))
function Protected(){const{user,loading}=useAuth();if(loading)return <PageLoading/>;return user?<Outlet/>:<Navigate to="/login" replace/>}
function AdminProtected(){const{user,loading}=useAuth();const[access,setAccess]=useState<{userId:string;allowed:boolean}|null>(null);useEffect(()=>{if(!user){setAccess(null);return}let active=true;setAccess(null);void checkAdminAccess().then(allowed=>{if(active)setAccess({userId:user.id,allowed})}).catch(error=>{console.error('Unable to verify admin access:',error);if(active)setAccess({userId:user.id,allowed:false})});return()=>{active=false}},[user]);if(loading||(user&&access?.userId!==user.id))return <PageLoading label="Verifying administrator access..."/>;return user&&access?.allowed?<Outlet/>:<Navigate to="/login" replace/>}
function PublicOnly(){const{user,loading}=useAuth();if(loading)return <PageLoading/>;if(!user)return <Outlet/>;let invite='';try{invite=window.sessionStorage.getItem('bidarena-room-invite')||''}catch{invite=''}if(invite){window.sessionStorage.removeItem('bidarena-room-invite');return <Navigate to={`/rooms/invite/${encodeURIComponent(invite)}`} replace/>}return <Navigate to="/dashboard" replace/>}
function ConfigScreen(){return <main className="config-page"><Link className="brand" to="/"><img className="brand-image" src="/images/bidarena-logo.png" alt="BidArena logo" /></Link><section className="config-card"><span className="config-icon"><ShieldAlert size={22}/></span><span className="eyebrow">ONE QUICK SETUP</span><h1>Connect your <span>arena.</span></h1><p>BidArena is ready, but it needs your Supabase project credentials before authentication and saved data can be enabled.</p><Alert tone="info"><strong>No demo accounts or sample data are used.</strong> Connect Supabase to create accounts and rooms for real.</Alert><div className="config-steps"><strong>To get started</strong><ol><li>Create a Supabase project.</li><li>Copy <code>.env.example</code> to <code>.env.local</code>.</li><li>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.</li><li>Run the migration in <code>supabase/migrations</code>.</li><li>Restart the development server.</li></ol></div><a className="button button-secondary" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Open Supabase dashboard <ExternalLink size={15}/></a></section></main>}
function Missing(){return <div className="not-found"><span className="eyebrow">404 - OUT OF BOUNDS</span><h1>This page is not in your fixture.</h1><p>Let's get you back to the arena.</p><Link className="button button-primary" to="/dashboard">Go to dashboard <ArrowRight size={16}/></Link></div>}
function Routed(){
  if(!isSupabaseConfigured)return <ConfigScreen/>
  return <AuthProvider><Suspense fallback={<PageLoading/>}><Routes>
    <Route path="/admin/login" element={<Navigate to="/login" replace/>}/>
    <Route element={<AdminProtected/>}>
      <Route path="/admin" element={<Navigate to="/admin/dashboard" replace/>}/>
      <Route path="/admin/:section" element={<AdminDashboard/>}/>
    </Route>
    <Route path="/update-password" element={<AuthPage mode="update"/>}/>
    <Route path="/login" element={<AuthPage mode="login"/>}/>
    <Route path="/signup" element={<AuthPage mode="signup"/>}/>
    <Route element={<PublicOnly/>}><Route path="/forgot-password" element={<AuthPage mode="forgot"/>}/></Route>
    <Route path="/rooms/invite/:code" element={<RoomInviteJoin/>}/>
    <Route element={<Protected/>}><Route element={<AppLayout/>}>
      <Route path="/" element={<Navigate to="/dashboard" replace/>}/>
      <Route path="/dashboard" element={<Dashboard/>}/>
      <Route path="/leaderboard" element={<Leaderboard/>}/>
      <Route path="/auctions" element={<Auctions/>}/>
      <Route path="/players" element={<Players/>}/>
      <Route path="/teams" element={<Teams/>}/>
      <Route path="/profile" element={<Profile/>}/>
      <Route path="/help" element={<HelpSupport/>}/>
      <Route path="/trades" element={<Trades/>}/>
      <Route path="/rooms/create" element={<CreateRoom/>}/>
      <Route path="/rooms/join" element={<JoinRoom/>}/>
      <Route path="/rooms/:id" element={<RoomLobbyRoute/>}/>
      <Route path="/rooms/:id/auction-setup" element={<AuctionSetup/>}/>
      <Route path="/rooms/:id/auction" element={<LiveAuction/>}/>
      <Route path="/rooms/:id/playing-xi/:teamId" element={<PublicSubmittedXI/>}/>
      <Route path="/rooms/:id/playing-xi" element={<PlayingXI/>}/>
      <Route path="/rooms/:id/analysis" element={<TeamAnalysis/>}/>
    </Route></Route>
    <Route path="*" element={<Missing/>}/>
  </Routes></Suspense></AuthProvider>
}
export default function App(){return <BrowserRouter><Routed/></BrowserRouter>}
