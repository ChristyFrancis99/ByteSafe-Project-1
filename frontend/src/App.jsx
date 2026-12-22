import { Route, Routes } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Share from './pages/Share.jsx';
import { NotFound } from './pages/ErrorPage.jsx';

export default function App() {
  return <Routes>
    <Route path="/" element={<Home/>}/>
    <Route path="/download" element={<Share/>}/>
    <Route path="/download/:fileId" element={<Share/>}/>
    <Route path="*" element={<NotFound/>}/>
  </Routes>;
}
