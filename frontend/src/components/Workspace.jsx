import {useState} from 'react';
import {NavLink,Link} from 'react-router-dom';
export function ThemeToggle(){const [dark,setDark]=useState(()=>document.documentElement.dataset.bsTheme==='dark');return <button className="iw-theme" type="button" onClick={()=>{const next=!dark;setDark(next);document.documentElement.dataset.bsTheme=next?'dark':'light';localStorage.setItem('intelliweb-theme',next?'dark':'light');}}>{dark?'☀ Light':'☾ Dark'}</button>}
const links=[
    ['/dashboard', 'Overview', '▦'],
    ['/websites', 'Websites', '◎'],
    ['/analytics', 'Analytics', '▥'],
    ['/prediction', 'Prediction', '↗'],
    ['/anomalies', 'Anomalies', '∿'],
    ['/alerts', 'Alerts', '◇'],
    ['/csv-analytics', 'CSV Analytics', '▤'],
    ['/alert-settings', 'Settings', '⚙']
];
export default function Workspace({children}){const [collapsed,setCollapsed]=useState(false);return <div className={'iw-workspace '+(collapsed?'iw-collapsed':'')}><aside className="iw-sidebar"><Link className="iw-side-brand" to="/dashboard">▰ <span>IntelliWeb</span></Link><button className="iw-side-toggle" onClick={()=>setCollapsed(!collapsed)} aria-label="Toggle navigation" aria-expanded={!collapsed}>☰</button><nav aria-label="Workspace">{links.map(([url,name,icon])=><NavLink key={url} to={url} title={name}><span aria-hidden="true">{icon}</span><span className="iw-nav-label">{name}</span></NavLink>)}</nav><small>Analytics workspace</small></aside><main className="iw-content"><div className="iw-toolbar"><span>IntelliWeb / Workspace</span><ThemeToggle/></div>{children}</main></div>}
export function Landing(){return <main className="iw-landing"><header><Link to="/">▰ IntelliWeb Analytics</Link><div><ThemeToggle/> <Link to="/login">Sign in</Link></div></header><section><small>WEBSITE ANALYTICS & MONITORING</small><h1>Understand your traffic.<br/>Plan what comes next.</h1><p>Track visitor activity, forecast traffic and identify unusual patterns from one workspace.</p><Link className="btn btn-primary" to="/signup">Get started →</Link><Link className="btn btn-outline-primary ms-2" to="/login">Sign in</Link></section><div className="iw-feature-grid">{[['Traffic analytics','Understand page views and visitor activity.'],['Traffic forecasting','Explore future traffic estimates with machine learning.'],['Anomaly monitoring','Review unusual traffic and automated alerts.']].map(([title,desc])=><article key={title}><h2>{title}</h2><p>{desc}</p></article>)}</div></main>}
