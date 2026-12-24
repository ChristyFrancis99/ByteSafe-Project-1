import { Route, Routes } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Share from './pages/Share.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Settings from './pages/Settings.jsx';
import Waiting from './pages/Waiting.jsx';
import Admin from './pages/Admin.jsx';
import { NotFound } from './pages/ErrorPage.jsx';

export default function App() {
  return <Routes>
    <Route path="/" element={<Home/>}/>
    <Route path="/login" element={<Login/>}/>
    <Route path="/signup" element={<Signup/>}/>
    <Route path="/register" element={<Signup/>}/>
    <Route path="/dashboard" element={<Dashboard/>}/>
    <Route path="/dashboard/settings" element={<Settings/>}/>
    <Route path="/waiting" element={<Waiting/>}/>
    <Route path="/admin/*" element={<Admin/>}/>
    <Route path="/download" element={<Share/>}/>
    <Route path="/download/:fileId" element={<Share/>}/>
    <Route path="*" element={<NotFound/>}/>
  </Routes>;
}
