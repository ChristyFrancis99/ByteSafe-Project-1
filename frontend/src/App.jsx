import { Link, Route, Routes } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Settings from './pages/Settings.jsx';
import Admin from './pages/Admin.jsx';
import Waiting from './pages/Waiting.jsx';
import Share from './pages/Share.jsx';
import { ErrorPage, NotFound } from './pages/ErrorPage.jsx';
import { useLocation } from 'react-router-dom';

function RootPage() {
  const location = useLocation();
  return new URLSearchParams(location.search).has('key') ? <Share/> : <Home/>;
}

export default function App() {
  return <Routes>
    <Route path="/" element={<RootPage/>}/>
    <Route path="/login" element={<Login/>}/>
    <Route path="/signup" element={<Signup/>}/>
    <Route path="/dashboard" element={<Dashboard/>}/>
    <Route path="/dashboard/settings" element={<Settings/>}/>
    <Route path="/waiting" element={<Waiting/>}/>
    <Route path="/admin/*" element={<Admin/>}/>
    <Route path="/error" element={<ErrorPage/>}/>
    <Route path="*" element={<NotFound/>}/>
  </Routes>;
}
