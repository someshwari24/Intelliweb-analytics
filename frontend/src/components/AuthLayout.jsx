import { useState } from 'react';
import './AuthLayout.css';

export function PasswordField({name, label, value, onChange, signup=false}) {
  const [visible, setVisible] = useState(false);
  return <div className="iw-field"><label htmlFor={name}>{label}</label><div className="iw-password"><input id={name} name={name} type={visible?'text':'password'} value={value} onChange={onChange} autoComplete={signup?'new-password':'current-password'} placeholder={signup?'At least 8 characters':'Enter your password'} minLength={signup?8:undefined} maxLength={signup?128:undefined} required/><button type="button" onClick={()=>setVisible(!visible)} aria-label={visible?'Hide password':'Show password'} aria-pressed={visible}>{visible?'Hide':'Show'}</button></div></div>;
}
export default function AuthLayout({signup=false,children}) {
  const [dark,setDark]=useState(()=>localStorage.getItem('intelliweb-theme')==='dark');
  function toggle(){const next=!dark;setDark(next);localStorage.setItem('intelliweb-theme',next?'dark':'light');document.documentElement.dataset.bsTheme=next?'dark':'light';}
  return <main className={`iw-auth ${dark?'iw-dark':''}`}>
    <aside className="iw-brand-panel">
      <div className="iw-logo"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#2563eb"/><path d="M6 17h5l3-8 5 15 3-7h4" fill="none" stroke="white" strokeWidth="2" strokeLinejoin="round"/></svg><span>IntelliWeb <small>Analytics</small></span></div>
      <div className="iw-story"><span className="iw-kicker">WEBSITE INTELLIGENCE</span><h1>Understand your traffic.<br/>Stay ahead.</h1><p>Track website performance, forecast visitor trends and identify unusual activity in one workspace.</p>
      <div className="iw-preview"><div className="iw-preview-head"><strong>Traffic overview</strong><span>Sample data · 7 days</span></div><div className="iw-preview-number">12,548 <small>visits</small></div><svg viewBox="0 0 360 140" role="img" aria-label="Illustrative upward traffic trend"><g stroke="#ffffff" opacity=".12"><path d="M0 20H360 M0 55H360 M0 90H360 M0 125H360"/></g><path d="M0 110 L60 83 L120 94 L180 50 L240 66 L300 24 L360 35 V125 H0Z" fill="#60a5fa" opacity=".14"/><path d="M0 110 L60 83 L120 94 L180 50 L240 66 L300 24 L360 35" stroke="#7db5ff" strokeWidth="3" fill="none" strokeLinejoin="round"/></svg><div className="iw-days">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><span key={d}>{d}</span>)}</div></div>
      <div className="iw-features"><span>Traffic analytics</span><span>Forecasting</span><span>Anomaly alerts</span></div></div>
      <footer>IntelliWeb Analytics · Website monitoring platform</footer>
    </aside>
    <section className="iw-form-panel"><div className="iw-top"><button type="button" className="iw-theme" onClick={toggle} aria-label="Switch color theme" aria-pressed={dark}>{dark?'☀ Light mode':'☾ Dark mode'}</button></div><div className="iw-form-inner"><div className="iw-mobile-brand">IntelliWeb Analytics</div><span className="iw-kicker">YOUR WORKSPACE</span><h2>{signup?'Create your account':'Welcome back'}</h2><p className="iw-subtitle">{signup?'Start monitoring your websites with IntelliWeb.':'Sign in to your analytics workspace.'}</p><button type="button" className="iw-google" disabled title="Google OAuth is not configured"> <span aria-hidden="true">G</span> Continue with Google</button><small className="iw-google-note">Google sign-in requires OAuth configuration.</small><div className="iw-google-divider">or continue with email</div>{children}</div><div className="iw-bottom">IntelliWeb Analytics</div></section>
  </main>;
}
